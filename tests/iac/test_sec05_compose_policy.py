import importlib.util
import json
from pathlib import Path
import unittest

POLICY_PATH = Path(__file__).resolve().parents[2] / "scripts" / "sec05_compose_policy.py"
SPEC = importlib.util.spec_from_file_location("compose_policy", POLICY_PATH)
POLICY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(POLICY)


class ComposePolicyTest(unittest.TestCase):
    def safe_service(self):
        return {
            "user": "1000:1000", "read_only": True, "cap_drop": ["ALL"],
            "security_opt": ["no-new-privileges:true"], "mem_limit": "128m", "cpus": "0.5",
            "ports": [{"host_ip": "127.0.0.1", "target": 8080, "published": "8080"}],
        }

    def check(self, service):
        return POLICY.inspect_config({"services": {"app": service}})

    def test_secure_configuration(self):
        self.assertEqual(self.check(self.safe_service())["findings"], [])

    def test_privilege_and_host_namespaces(self):
        service = self.safe_service()
        service.update(privileged=True, network_mode="host", pid="host", ipc="host",
                       cap_add=["CAP_SYS_ADMIN"], devices=["/dev/example"],
                       security_opt=["seccomp:unconfined"], user="0:0")
        rules = {f["rule"] for f in self.check(service)["findings"] if f["severity"] == "HIGH"}
        self.assertEqual(rules, {"COMPOSE-001", "COMPOSE-002", "COMPOSE-003",
                                 "COMPOSE-004", "COMPOSE-005", "COMPOSE-009"})

    def test_socket_and_host_mount(self):
        service = self.safe_service()
        service["volumes"] = [
            {"type": "bind", "source": "/run/docker.sock", "target": "/tmp/socket"},
            {"type": "bind", "source": "/", "target": "/host"},
        ]
        self.assertEqual({f["rule"] for f in self.check(service)["findings"]},
                         {"COMPOSE-006", "COMPOSE-007"})

    def test_public_and_ipv6_ports(self):
        service = self.safe_service()
        service["ports"] = [{"target": 80}, {"host_ip": "::", "target": 81},
                            {"host_ip": "::1", "target": 82}]
        self.assertEqual([f["rule"] for f in self.check(service)["findings"]],
                         ["COMPOSE-008", "COMPOSE-008"])

    def test_secret_values_not_reported(self):
        service = self.safe_service()
        marker = "fixture-value-never-in-report"
        service["environment"] = {"DATABASE_URL": marker}
        report = self.check(service)
        self.assertEqual(report["findings"][0]["rule"], "COMPOSE-016")
        self.assertNotIn(marker, json.dumps(report))

    def test_missing_and_invalid_input(self):
        with self.assertRaises(ValueError):
            POLICY.inspect_config({"services": {}})
        service = self.safe_service()
        service["ports"] = ["8080:80"]
        with self.assertRaises(ValueError):
            self.check(service)


if __name__ == "__main__":
    unittest.main()
