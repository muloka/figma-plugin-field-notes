#!/usr/bin/env python3
"""Local log server for the hidden-iframe probe, on port 8792 (stdlib only).

- /hit?s=<scenario>&run=<id>&e=<event>&n=<n>&t=<client ms>[&via=...][&x=...] records an event and answers 204.
  GET, POST (navigator.sendBeacon) and OPTIONS (a CORS or Private Network Access preflight) are all recorded,
  so an event shows up even when the page goes away between the preflight and the request.
- /slow?ms=<ms>&s=...&run=...&n=... records serverSlowStart, waits, answers, and records serverSlowReplied
  (or serverSlowWriteFailed).
- /log answers every recorded event as JSON. /reset clears them.

Every answer has CORS and Private Network Access headers. It listens on 127.0.0.1 and, when the system has it,
::1, never on other interfaces. Each event is also printed.

    python3 probes/hidden-iframe/serve.py [--port 8792]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

EVENTS: list[dict] = []
LOCK = threading.Lock()
SLOW_MAX_MS = 10000


def now_ms() -> int:
    return int(time.time() * 1000)


def record(event: dict) -> None:
    event["server"] = now_ms()
    with LOCK:
        EVENTS.append(event)
    stamp = dt.datetime.now().strftime("%H:%M:%S.%f")[:-3]
    print(f"{stamp} {event}", flush=True)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _reply(self, status: int, body: bytes = b"", content_type: str = "text/plain") -> None:
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _query(self) -> tuple[str, dict]:
        parts = urlsplit(self.path)
        q = {k: v[0] for k, v in parse_qs(parts.query).items()}
        return parts.path, q

    def _event(self, q: dict, name: str | None = None) -> dict:
        t = q.get("t")
        return {
            "s": q.get("s"),
            "run": q.get("run"),
            "e": name or q.get("e"),
            "n": q.get("n"),
            "t": int(t) if t and t.isdigit() else None,
            "method": self.command,
            "via": q.get("via"),
            "x": q.get("x"),
            "origin": self.headers.get("Origin"),
        }

    def _handle(self) -> None:
        path, q = self._query()
        if self.command == "POST":
            length = int(self.headers.get("Content-Length") or 0)
            if length:
                self.rfile.read(length)
        if path == "/hit":
            record(self._event(q))
            self._reply(204)
        elif path == "/slow":
            if self.command == "OPTIONS":
                record(self._event(q, "serverSlowPreflight"))
                self._reply(204)
                return
            record(self._event(q, "serverSlowStart"))
            ms = int(q.get("ms", "1500")) if q.get("ms", "").isdigit() else 1500
            time.sleep(min(ms, SLOW_MAX_MS) / 1000)
            try:
                self._reply(200, b"slow ok")
                self.wfile.flush()
                record(self._event(q, "serverSlowReplied"))
            except OSError as exc:
                ev = self._event(q, "serverSlowWriteFailed")
                ev["x"] = exc.__class__.__name__
                record(ev)
        elif path == "/log" and self.command != "OPTIONS":
            with LOCK:
                body = json.dumps(EVENTS).encode()
            self._reply(200, body, "application/json")
        elif path == "/reset" and self.command != "OPTIONS":
            with LOCK:
                EVENTS.clear()
            print("log cleared", flush=True)
            self._reply(204)
        elif self.command == "OPTIONS":
            self._reply(204)
        else:
            self._reply(404, b"not found")

    def do_GET(self) -> None:  # noqa: N802
        self._handle()

    def do_POST(self) -> None:  # noqa: N802
        self._handle()

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._handle()

    def handle(self) -> None:
        try:
            super().handle()
        except (ConnectionResetError, BrokenPipeError) as exc:
            # A request the page dropped before or while sending it; it can't be tied to an event.
            stamp = dt.datetime.now().strftime("%H:%M:%S.%f")[:-3]
            print(f"{stamp} connection dropped by the client ({exc.__class__.__name__})", flush=True)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        pass


class V6Server(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8792)
    args = parser.parse_args()
    servers: list[ThreadingHTTPServer] = [ThreadingHTTPServer(("127.0.0.1", args.port), Handler)]
    try:
        servers.append(V6Server(("::1", args.port), Handler))
    except OSError:
        pass
    for s in servers:
        s.daemon_threads = True
        threading.Thread(target=s.serve_forever, daemon=True).start()
    hosts = ", ".join(sorted({str(s.server_address[0]) for s in servers}))
    print(f"Hidden-iframe probe log server on port {args.port} ({hosts})", flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
