"""Exercise sanitized report policy and stream-based CLI."""
import importlib.util
import io
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "sec06_report", Path(__file__).resolve().parents[2] / "scripts/sec06-report.py")
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


def report(*alerts, target=policy.TARGET):
    return {"site": [{"@name": target, "alerts": list(alerts)}]}


def alert(risk=2, rule="10001", uri=policy.TARGET + "/"):
    return {"pluginid": rule, "riskcode": str(risk),
            "instances": [{"uri": uri, "evidence": "not for publication"}]}


class ReportPolicyTest(unittest.TestCase):
    def test_clean_report(self):
        self.assertTrue(policy.summarize(report(), 0)["passed"])

    def test_warn_report(self):
        result = policy.summarize(report(alert(), alert(), alert(1)), 2)
        self.assertTrue(result["passed"])
        self.assertEqual(result["alerts"], [
            {"rule": "10001", "risk": 1, "variant": "10001", "instances": 1},
            {"rule": "10001", "risk": 2, "variant": "10001", "instances": 2}])
        self.assertNotIn("not for publication", json.dumps(result))

    def test_high_and_scanner_failure(self):
        self.assertFalse(policy.summarize(report(alert(3)), 2)["passed"])
        self.assertFalse(policy.summarize(report(), 1)["passed"])
        with self.assertRaises(ValueError):
            policy.summarize(report(), 3)

    def test_missing_sites(self):
        for value in ({}, {"site": []}, {"site": "invalid"}):
            with self.subTest(value=value), self.assertRaises(ValueError):
                policy.summarize(value, 0)

    def test_wrong_targets(self):
        for value in (report(target="https://example.invalid"),
                      report(alert(uri=policy.TARGET + ".evil.invalid/"))):
            with self.subTest(value=value), self.assertRaises(ValueError):
                policy.summarize(value, 0)

    def test_invalid_alert(self):
        malformed = alert()
        malformed["instances"] = "invalid"
        for value in (alert(4), alert(rule="invalid"), malformed):
            with self.subTest(value=value), self.assertRaises(ValueError):
                policy.summarize(report(value), 0)

    def test_variants_and_scope(self):
        first = alert(rule="10055")
        second = alert(rule="10055")
        first["alertRef"] = "10055-4"
        second["alertRef"] = "10055-13"
        result = policy.summarize(report(first, second), 2, "api")
        self.assertEqual(result["scope"], "anonymous-passive-api")
        self.assertEqual({a["variant"] for a in result["alerts"]}, {"10055-4", "10055-13"})
        second["alertRef"] = "unexpected"
        with self.assertRaises(ValueError):
            policy.summarize(report(second), 2)
        with self.assertRaises(ValueError):
            policy.summarize(report(), 0, "unknown")

    def test_authenticated_scope(self):
        value = report(alert(uri=policy.TARGET + "/api/cart"))
        result = policy.summarize(value, 0, "user")
        self.assertEqual(result["scope"], "authenticated-passive-user")
        with self.assertRaises(ValueError):
            policy.summarize(report(alert(uri=policy.TARGET + "/other")), 0, "user")

    def test_stream_cli(self):
        for status, expected in (("0", 0), ("1", 1), ("2", 0)):
            destination = io.StringIO()
            self.assertEqual(policy.main([status, "web"], io.StringIO(json.dumps(report())), destination), expected)
            self.assertEqual(json.loads(destination.getvalue())["scanner_exit_code"], int(status))
        for argv in ([], ["3", "web"], ["0", "extra"], ["0"]):
            with self.assertRaises(ValueError):
                policy.main(argv, io.StringIO("{}"), io.StringIO())
