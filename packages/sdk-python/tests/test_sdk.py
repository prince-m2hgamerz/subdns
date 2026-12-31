import hashlib
import hmac
import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from subdns import (  # noqa: E402
    AuthenticationError,
    NotFoundError,
    SubDNS,
    ValidationError,
    verify_webhook_signature,
)

EXPECTED_KEY = "subdns_python_e2e_secret"


class MockHandler(BaseHTTPRequestHandler):
    retry_attempts = 0

    def log_message(self, format, *args):
        return

    def _read_body(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length == 0:
            return None
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def _send_json(self, status, payload, headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Authorization") != f"Bearer {EXPECTED_KEY}":
            return self._send_json(401, {"error": "Unauthorized"})
        if self.path == "/api/domains":
            return self._send_json(200, {"domains": ["m2hio.in"], "defaultDomain": "m2hio.in"})
        if self.path == "/api/subdomains":
            return self._send_json(200, {"subdomains": [{"id": "sub-py", "name": "py", "domain": "m2hio.in"}]})
        if self.path == "/api/subdomains/retry-once":
            MockHandler.retry_attempts += 1
            if MockHandler.retry_attempts == 1:
                return self._send_json(429, {"error": "Rate limit"}, {"Retry-After": "0"})
            return self._send_json(200, {"subdomain": {"id": "sub-py", "name": "py", "dnsRecords": []}})
        if self.path == "/api/subdomains/sub-py":
            return self._send_json(
                200,
                {
                    "subdomain": {
                        "id": "sub-py",
                        "name": "py",
                        "dnsRecords": [{"id": "rec-py", "type": "TXT", "content": "ok"}],
                    }
                },
            )
        if self.path == "/api/subdomains/missing":
            return self._send_json(404, {"error": "Not found"})
        if self.path.startswith("/api/ddns/update"):
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"good 198.51.100.42\n")
            return
        if self.path == "/api/user/plan":
            return self._send_json(200, {"plan": "SILVER"})
        return self._send_json(404, {"error": "Unknown GET path"})

    def do_POST(self):
        if self.headers.get("Authorization") != f"Bearer {EXPECTED_KEY}":
            return self._send_json(401, {"error": "Unauthorized"})
        body = self._read_body() or {}
        if self.path == "/api/subdomains":
            if not body.get("target"):
                return self._send_json(400, {"error": "Target required"})
            return self._send_json(201, {"subdomain": {"id": "sub-py", **body}})
        if self.path == "/api/dns":
            return self._send_json(201, {"record": {"id": "rec-py", **body}})
        if self.path == "/api/webhooks":
            return self._send_json(201, {"id": "wh-py", **body})
        return self._send_json(404, {"error": "Unknown POST path"})

    def do_PATCH(self):
        body = self._read_body() or {}
        if self.path == "/api/subdomains/sub-py":
            return self._send_json(200, {"subdomain": {"id": "sub-py", **body}})
        return self._send_json(404, {"error": "Not found"})

    def do_DELETE(self):
        return self._send_json(200, {"success": True})


class PythonSdkTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), MockHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        host, port = cls.server.server_address
        cls.base_url = f"http://{host}:{port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_end_to_end_flows(self):
        client = SubDNS(api_key=EXPECTED_KEY, base_url=f"{self.base_url}/api/")

        domains = client.domains.list()
        self.assertEqual(domains["defaultDomain"], "m2hio.in")

        sub = client.subdomains.create(
            name="py", domain="m2hio.in", record_type="CNAME", target="edge.example.com"
        )
        self.assertEqual(sub["id"], "sub-py")

        updated = client.subdomains.update("sub-py", proxied=True)
        self.assertTrue(updated["proxied"])

        rec = client.dns.create(subdomain_id="sub-py", record_type="TXT", name="_py", content="verified")
        self.assertEqual(rec["id"], "rec-py")
        self.assertEqual(len(client.dns.list("sub-py")), 1)

        ddns = client.ddns.update("py.m2hio.in", ip="198.51.100.42")
        self.assertEqual(ddns["code"], "good")
        self.assertEqual(ddns["ip"], "198.51.100.42")

        self.assertEqual(client.user.get_plan()["plan"], "SILVER")

        # Retries on 429
        recovered = client.subdomains.get("retry-once")
        self.assertEqual(recovered["id"], "sub-py")

        client.dns.delete("rec-py")
        client.subdomains.delete("sub-py")

    def test_errors_and_signature(self):
        bad_auth = SubDNS(api_key="wrong", base_url=self.base_url, max_retries=0)
        with self.assertRaises(AuthenticationError):
            bad_auth.domains.list()

        client = SubDNS(api_key=EXPECTED_KEY, base_url=self.base_url, max_retries=0)
        with self.assertRaises(NotFoundError):
            client.subdomains.get("missing")
        with self.assertRaises(ValidationError):
            client.subdomains.create(name="x", domain="m2hio.in", target="")

        raw = '{"event":"subdomain.created"}'
        secret = "whsec_py"
        sig = hmac.new(secret.encode(), raw.encode(), hashlib.sha256).hexdigest()
        self.assertTrue(verify_webhook_signature(raw, sig, secret))
        self.assertTrue(verify_webhook_signature(raw, f"sha256={sig}", secret))
        self.assertFalse(verify_webhook_signature(raw + "x", sig, secret))


if __name__ == "__main__":
    unittest.main(verbosity=2)
