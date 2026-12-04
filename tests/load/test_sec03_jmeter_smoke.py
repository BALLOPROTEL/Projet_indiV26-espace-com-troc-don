#!/usr/bin/env python3
"""Exercise the scanned JMeter image and actual LOT8 plan on a local fixture."""
import csv
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
import tempfile
import threading


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        status = 200 if self.path == "/api/listings" else 503
        body = b'{"fixture":true}'
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        pass


def docker(*args, **kwargs):
    return subprocess.run(["docker", *args], check=True, text=True, **kwargs)


def run_case(image, port, path, expected, successful, directory):
    cid = docker(
        "create", "--network", "host", "--user", "10001:10001",
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        image, "-n", "-t", "/opt/load/plan.jmx",
        "-Jhost=127.0.0.1", f"-Jport={port}", "-Jprotocol=http",
        f"-Jpath={path}", "-Jthreads=1", "-Jramp_seconds=1",
        "-Jduration_seconds=3", "-Jjmeter.save.saveservice.output_format=csv",
        "-Jjmeter.save.saveservice.print_field_names=true",
        "-l", "/results/results.jtl", "-j", "/results/jmeter.log",
        capture_output=True,
    ).stdout.strip()
    try:
        docker("start", "-a", cid, timeout=90)
        result = Path(directory) / f"{expected}.jtl"
        docker("cp", f"{cid}:/results/results.jtl", str(result))
        with result.open(newline="", encoding="utf-8") as handle:
            rows = list(csv.DictReader(handle))
        if not rows:
            raise RuntimeError("No JMeter samples")
        if any(row["responseCode"] != str(expected) or
               (row["success"].lower() == "true") != successful for row in rows):
            raise RuntimeError(f"Unexpected result for {expected}: {rows[:3]}")
        print(f"[OK] {expected}: {len(rows)} samples, assertion success={successful}")
    finally:
        subprocess.run(["docker", "rm", "-f", cid], check=False,
                       stdout=subprocess.DEVNULL)


def verify_dns_compatibility(image):
    # Exercise JMeter 5.6.3's compiled DNSCacheManager against dnsjava 3.x.
    # No external DNS access: the container has only its loopback network.
    script = """
import org.apache.jmeter.util.JMeterUtils
import org.apache.jmeter.protocol.http.control.DNSCacheManager
import org.xbill.DNS.ExtendedResolver
JMeterUtils.setJMeterHome('/opt/jmeter')
JMeterUtils.loadJMeterProperties('/opt/jmeter/bin/jmeter.properties')
JMeterUtils.initLocale()
def resolver = new ExtendedResolver(['127.0.0.1'] as String[])
resolver.setTimeout(1, 0)
assert resolver.getResolvers().length == 1
def manager = new DNSCacheManager()
manager.setCustomResolver(true)
manager.addServer('127.0.0.1')
def copy = manager.clone()
def addresses = copy.resolve('localhost')
assert addresses.length > 0
assert addresses.every { it.isLoopbackAddress() }
println('[OK] JMeter DNSCacheManager resolves localhost with patched dnsjava.')
"""
    docker("run", "--rm", "--network", "none", "--user", "10001:10001",
           "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
           "--entrypoint", "java", image, "-cp",
           "/opt/jmeter/lib/*:/opt/jmeter/lib/ext/*", "groovy.ui.GroovyMain",
           "-e", script, timeout=60)


def verify_tika_compatibility(image):
    # Retain the MIME-detection contract of the HTTP-only image. No optional
    # document parser modules are installed or required.
    script = """
import org.apache.tika.Tika
import org.apache.tika.parser.AutoDetectParser
import org.apache.tika.metadata.Metadata
import org.apache.tika.sax.BodyContentHandler
import org.apache.tika.parser.ParseContext
def tika = new Tika()
assert tika.detect('%PDF-1.4'.getBytes('UTF-8')) == 'application/pdf'
assert tika.detect('fixture'.getBytes('UTF-8'), 'fixture.txt') == 'text/plain'
assert new AutoDetectParser() != null
assert new Metadata() != null
assert new BodyContentHandler(1024) != null
assert new ParseContext() != null
println('[OK] Tika MIME detection and JMeter parser API constructors.')
"""
    docker("run", "--rm", "--network", "none", "--user", "10001:10001",
           "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
           "--entrypoint", "java", image, "-cp",
           "/opt/jmeter/lib/*:/opt/jmeter/lib/ext/*", "groovy.ui.GroovyMain",
           "-e", script, timeout=60)


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: test_sec03_jmeter_smoke.py IMAGE")
    verify_dns_compatibility(sys.argv[1])
    verify_tika_compatibility(sys.argv[1])
    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as directory:
                run_case(sys.argv[1], server.server_port, "/api/listings",
                         200, True, directory)
                run_case(sys.argv[1], server.server_port, "/fixture-unavailable",
                         503, False, directory)
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
