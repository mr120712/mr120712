"""A tiny local website with deliberate SEO problems, used by the tests and to generate sample output.

Run standalone:  python3 tests/fixture_server.py 8765   → http://127.0.0.1:8765/
"""

from __future__ import annotations

import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "site")

PAGES = {
    "/": "index.html",
    "/about": "about.html",
    "/noindex-page": "noindex.html",
    "/blog/sourdough-guide": "blog/sourdough-guide.html",
    "/products/sourdough-loaf": "products/sourdough-loaf.html",
    "/it/": "it/index.html",
    "/spa": "spa.html",
}
REDIRECTS = {"/old-page": (301, "/about"), "/it": (301, "/it/"), "/chain-a": (302, "/chain-b"), "/chain-b": (301, "/about")}
IMAGE_SIZES = {"/img/hero.jpg": 450 * 1024}


class Handler(BaseHTTPRequestHandler):
    server_version = "FixtureSite/1.0"

    def log_message(self, *args):  # keep test output quiet
        pass

    def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None, head: bool = False):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def _base(self) -> str:
        return f"http://{self.headers.get('Host')}"

    def _read(self, rel: str) -> bytes:
        with open(os.path.join(SITE, rel), encoding="utf-8") as fh:
            return fh.read().replace("{BASE}", self._base()).encode("utf-8")

    def handle_any(self, head: bool):
        path = urlsplit(self.path).path
        if path in REDIRECTS:
            code, loc = REDIRECTS[path]
            return self._send(code, b"", "text/html", {"Location": loc}, head)
        if path in PAGES:
            return self._send(200, self._read(PAGES[path]), "text/html; charset=utf-8", None, head)
        if path == "/robots.txt":
            return self._send(200, self._read("robots.txt"), "text/plain", None, head)
        if path == "/sitemap.xml":
            return self._send(200, self._read("sitemap.xml"), "application/xml", None, head)
        if path.startswith("/img/"):
            size = IMAGE_SIZES.get(path, 4096)
            return self._send(200, b"\xff\xd8" + b"0" * (size - 2), "image/jpeg", None, head)
        if path.endswith(".js"):
            return self._send(200, b"console.log(1)", "application/javascript", None, head)
        self._send(404, b"<html><head><title>Not found</title></head><body><h1>Page not found</h1></body></html>", "text/html; charset=utf-8", None, head)

    def do_GET(self):
        self.handle_any(False)

    def do_HEAD(self):
        self.handle_any(True)


def start(port: int = 0) -> tuple[ThreadingHTTPServer, str]:
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


if __name__ == "__main__":
    srv, base = start(int(sys.argv[1]) if len(sys.argv) > 1 else 8765)
    print(f"Fixture site running at {base}/  (Ctrl+C to stop)")
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        srv.shutdown()
