#!/usr/bin/env python3
"""Check resolved Compose configurations without printing environment values."""
import ipaddress
import json
from pathlib import Path
import re
import sys


DANGEROUS_CAPABILITIES = {
    "ALL", "SYS_ADMIN", "SYS_MODULE", "SYS_PTRACE", "NET_ADMIN",
    "SYS_RAWIO", "DAC_READ_SEARCH", "SYS_BOOT", "BPF", "PERFMON",
}
SENSITIVE_KEY = re.compile(
    r"(PASSWORD|PASSWD|(?:^|_)PASS(?:_|$)|SECRET|TOKEN|API_KEY|ACCESS_KEY|DATABASE_URL|RABBITMQ_URL)",
    re.IGNORECASE,
)


def is_loopback(address):
    try:
        return ipaddress.ip_address(address).is_loopback
    except ValueError:
        return False


def inspect_config(config):
    services = config.get("services")
    if not isinstance(services, dict) or not services:
        raise ValueError("Compose configuration contains no services")
    findings = []

    for name, service in sorted(services.items()):
        if not isinstance(service, dict):
            raise ValueError("Invalid service configuration")

        def report(rule, severity, detail):
            findings.append({
                "service": name, "rule": rule, "severity": severity, "detail": detail,
            })

        if service.get("privileged"):
            report("COMPOSE-001", "HIGH", "Privileged container")
        for field in ("network_mode", "pid", "ipc"):
            if service.get(field) == "host":
                report("COMPOSE-002", "HIGH", f"Host namespace: {field}")
        for cap in service.get("cap_add", []):
            if cap.upper().removeprefix("CAP_") in DANGEROUS_CAPABILITIES:
                report("COMPOSE-003", "HIGH", "Dangerous added capability")
        if service.get("devices") or service.get("device_cgroup_rules"):
            report("COMPOSE-004", "HIGH", "Host device access")
        for option in service.get("security_opt", []):
            if "unconfined" in option.lower() or option.lower().replace("=", ":") == "no-new-privileges:false":
                report("COMPOSE-005", "HIGH", "Security protection disabled")
        for mount in service.get("volumes", []):
            if not isinstance(mount, dict):
                raise ValueError("Expected normalized Compose volume")
            source = str(mount.get("source", "")).rstrip("/")
            target = str(mount.get("target", "")).rstrip("/")
            if any(path.endswith("/docker.sock") for path in (source, target)):
                report("COMPOSE-006", "HIGH", "Docker daemon socket mounted")
            elif mount.get("type") == "bind" and source in ("", "/etc", "/proc", "/sys", "/dev", "/var/run", "/run"):
                report("COMPOSE-007", "HIGH", "Sensitive host directory mounted")
        for port in service.get("ports", []):
            if not isinstance(port, dict):
                raise ValueError("Expected normalized Compose port")
            if not is_loopback(str(port.get("host_ip", ""))):
                report("COMPOSE-008", "HIGH", "Published port not bound to loopback")
        user = str(service.get("user", ""))
        if user.split(":", 1)[0] in ("root", "0"):
            report("COMPOSE-009", "HIGH", "Explicit root user")
        elif not user:
            report("COMPOSE-010", "MEDIUM", "User inherited from image; verify effective UID")
        if not service.get("read_only"):
            report("COMPOSE-011", "MEDIUM", "Writable root filesystem")
        options = [opt.lower().replace("=", ":") for opt in service.get("security_opt", [])]
        if not any(opt in ("no-new-privileges", "no-new-privileges:true") for opt in options):
            report("COMPOSE-012", "MEDIUM", "no-new-privileges not explicitly enabled")
        if "ALL" not in [cap.upper().removeprefix("CAP_") for cap in service.get("cap_drop", [])]:
            report("COMPOSE-013", "MEDIUM", "Default capabilities not all dropped")
        limits = service.get("deploy", {}).get("resources", {}).get("limits", {})
        if not service.get("mem_limit") and not limits.get("memory"):
            report("COMPOSE-014", "MEDIUM", "No explicit memory limit")
        if not service.get("cpus") and not limits.get("cpus"):
            report("COMPOSE-015", "MEDIUM", "No explicit CPU limit")
        environment = service.get("environment", {})
        if not isinstance(environment, dict):
            raise ValueError("Expected normalized Compose environment")
        for key, value in sorted(environment.items()):
            if value and SENSITIVE_KEY.search(key):
                report("COMPOSE-016", "MEDIUM", "Sensitive environment variable: " + key)

    return {"serviceCount": len(services), "findings": findings}


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: sec05_compose_policy.py INPUT.json REPORT.json")
    config = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    report = inspect_config(config)
    Path(sys.argv[2]).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Checked {report['serviceCount']} services; {len(report['findings'])} findings.")
    return int(any(f["severity"] in {"HIGH", "CRITICAL"} for f in report["findings"]))


if __name__ == "__main__":
    sys.exit(main())
