#!/usr/bin/env python3
"""Local endpoint for the manifest-caching probe: http://localhost:8787/ping answers "pong".

It sends CORS and Private Network Access headers, answers preflights, and logs every request, so the log
shows whether a blocked fetch ever left Figma.
"""

from __future__ import annotations

import datetime as dt
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8787


class Handler(BaseHTTPRequestHandler):
    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _log(self) -> None:
        stamp = dt.datetime.now().strftime("%H:%M:%S")
        origin = self.headers.get("Origin")
        pna = self.headers.get("Access-Control-Request-Private-Network")
        print(f"{stamp} {self.command} {self.path} origin={origin} private-network-preflight={pna}", flush=True)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._log()
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        self._log()
        body = b"pong"
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        pass


if __name__ == "__main__":
    print(f"Serving http://localhost:{PORT}/ping", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
