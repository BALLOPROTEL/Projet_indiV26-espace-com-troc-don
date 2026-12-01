"""Fail closed on missing coverage, scanner error, or high-risk alerts."""
import json
import re
import sys
from pathlib import Path

TARGET = "http://sec06-web:3001"

def summarize(report, exit_code):
    if exit_code not in (0, 1, 2):
        raise ValueError("Scanner execution failed")
    sites = report.get("site")
    if not isinstance(sites, list) or not sites:
        raise ValueError("Missing scanner site evidence")
    alerts = {}
    seen = False
    for site in sites:
        if site.get("@name") != TARGET:
            raise ValueError("Unexpected target in report")
        seen = True
        for alert in site["alerts"]:
            plugin = str(alert["pluginid"])
            risk = int(alert["riskcode"])
            if not re.fullmatch(r"[0-9]+", plugin) or risk not in (0, 1, 2, 3):
                raise ValueError("Invalid rule ID or risk")
            instances = alert.get("instances", [])
            if not isinstance(instances, list):
                raise ValueError("Invalid instances")
            for instance in instances:
                uri = instance.get("uri", "")
                if not (uri == TARGET or uri.startswith(TARGET + "/")):
                    raise ValueError("Unexpected instance target")
            key = (plugin, risk)
            alerts[key] = alerts.get(key, 0) + len(instances)
    if not seen:
        raise ValueError("Target missing")
    return {"scope": "anonymous-passive-web", "target": TARGET,
            "scanner_exit_code": exit_code,
            "alerts": [{"rule": k[0], "risk": k[1], "instances": v}
                       for k, v in sorted(alerts.items())],
            "passed": exit_code != 1 and not any(k[1] == 3 for k in alerts)}

def self_test():
    sample = {"site": [{"@name": TARGET, "alerts": []}]}
    assert summarize(sample, 0)["passed"]
    assert not summarize(sample, 1)["passed"]
    sample["site"][0]["alerts"] = [{"pluginid": "10001", "riskcode": "3",
                                    "instances": [{"uri": TARGET + "/"}]}]
    assert not summarize(sample, 2)["passed"]
    for report, code in (({}, 0), (sample, 3), ({"site": [{"@name": "https://example.invalid", "alerts": []}]}, 0)):
        try:
            summarize(report, code)
        except ValueError:
            continue
        raise AssertionError("Invalid evidence accepted")
    print("SEC-06 report policy self-test PASS")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        source, destination, status = sys.argv[1:]
        result = summarize(json.loads(Path(source).read_text()), int(status))
        Path(destination).write_text(json.dumps(result, indent=2) + "\n")
        print("ZAP baseline gate:", "PASS" if result["passed"] else "FAIL")
        sys.exit(0 if result["passed"] else 1)
