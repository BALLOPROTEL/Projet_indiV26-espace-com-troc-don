"""Fail closed on missing coverage, scanner error, or high-risk alerts."""
import json
import re
import sys

TARGET = "http://sec06-web:3001"

def summarize(report, exit_code, scope="web"):
    if scope not in ("web", "api", "user"):
        raise ValueError("Invalid report scope")
    if exit_code not in (0, 1, 2):
        raise ValueError("Scanner execution failed")
    sites = report.get("site")
    if not isinstance(sites, list) or not sites:
        raise ValueError("Missing scanner site evidence")
    alerts = {}
    for site in sites:
        if site.get("@name") != TARGET:
            raise ValueError("Unexpected target in report")
        for alert in site["alerts"]:
            plugin = str(alert["pluginid"])
            risk = int(alert["riskcode"])
            variant = str(alert.get("alertRef", plugin))
            if not re.fullmatch(r"[0-9]+", plugin) or risk not in (0, 1, 2, 3):
                raise ValueError("Invalid rule ID or risk")
            if not re.fullmatch(re.escape(plugin) + r"(?:-[0-9]+)?", variant):
                raise ValueError("Invalid rule variant")
            instances = alert.get("instances", [])
            if not isinstance(instances, list):
                raise ValueError("Invalid instances")
            for instance in instances:
                uri = instance.get("uri", "")
                if not (uri == TARGET or uri.startswith(TARGET + "/")):
                    raise ValueError("Unexpected instance target")
                if scope == "user" and uri not in (TARGET + "/api/cart",
                                                   TARGET + "/api/listings/me",
                                                   TARGET + "/api/admin/catalog/summary"):
                    raise ValueError("Unexpected authenticated request path")
            key = (plugin, risk, variant)
            alerts[key] = alerts.get(key, 0) + len(instances)
    return {"scope": "authenticated-passive-user" if scope == "user" else "anonymous-passive-" + scope,
            "target": TARGET,
            "scanner_exit_code": exit_code,
            "alerts": [{"rule": k[0], "risk": k[1], "variant": k[2], "instances": v}
                       for k, v in sorted(alerts.items())],
            "passed": exit_code != 1 and not any(k[1] == 3 for k in alerts)}

def main(argv, source, destination):
    if len(argv) != 2 or argv[0] not in ("0", "1", "2") or argv[1] not in ("web", "api", "user"):
        raise ValueError("Invalid scanner status")
    result = summarize(json.load(source), int(argv[0]), argv[1])
    json.dump(result, destination, indent=2)
    destination.write("\n")
    print("ZAP baseline gate:", "PASS" if result["passed"] else "FAIL",
          file=sys.stderr)
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin, sys.stdout))
