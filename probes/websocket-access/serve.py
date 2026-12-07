#!/usr/bin/env python3
"""Local endpoints for the websocket-access probe, on ports 8790 and 8791 (stdlib only).

On each port:
- GET /health answers {"ok": true, "port": <port>} with CORS and Private Network Access headers. OPTIONS
  preflights get the same headers.
- A WebSocket upgrade on any path completes the handshake. A text frame "ping" gets "pong", any other text
  frame is echoed, pings get pongs, and a close frame is answered with the same code.

Every request and WebSocket event is logged with its port and Origin header, so the log shows which of the
probe's requests left Figma. It listens on 127.0.0.1 and, when the system has it, ::1, never on other
interfaces.

    python3 probes/websocket-access/serve.py [--ports 8790 8791]
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import json
import socket
import struct
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
WS_IO_TIMEOUT = 30  # seconds without a frame before the server drops a WebSocket


def log(port: int, text: str) -> None:
    stamp = dt.datetime.now().strftime("%H:%M:%S.%f")[:-3]
    print(f"{stamp} :{port} {text}", flush=True)


def recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("socket closed")
        buf += chunk
    return buf


def read_frame(sock: socket.socket) -> tuple[int, bytes]:
    b0, b1 = recv_exact(sock, 2)
    opcode = b0 & 0x0F
    masked = bool(b1 & 0x80)
    length = b1 & 0x7F
    if length == 126:
        (length,) = struct.unpack("!H", recv_exact(sock, 2))
    elif length == 127:
        (length,) = struct.unpack("!Q", recv_exact(sock, 8))
    mask = recv_exact(sock, 4) if masked else b""
    payload = recv_exact(sock, length) if length else b""
    if masked:
        payload = bytes(c ^ mask[i % 4] for i, c in enumerate(payload))
    return opcode, payload


def send_frame(sock: socket.socket, opcode: int, payload: bytes = b"") -> None:
    header = bytes([0x80 | opcode])
    n = len(payload)
    if n < 126:
        header += bytes([n])
    elif n < 65536:
        header += bytes([126]) + struct.pack("!H", n)
    else:
        header += bytes([127]) + struct.pack("!Q", n)
    sock.sendall(header + payload)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # a 101 response needs HTTP/1.1

    @property
    def port(self) -> int:
        return self.server.server_address[1]

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _log_request(self, kind: str) -> None:
        origin = self.headers.get("Origin")
        pna = self.headers.get("Access-Control-Request-Private-Network")
        extra = f" private-network-preflight={pna}" if pna else ""
        log(self.port, f"{kind} {self.command} {self.path} origin={origin}{extra}")

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._log_request("http")
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if self.headers.get("Upgrade", "").lower() == "websocket":
            self._websocket()
            return
        self._log_request("http")
        if self.path.split("?")[0] == "/health":
            body = json.dumps({"ok": True, "port": self.port}).encode()
            self.send_response(200)
            content_type = "application/json"
        else:
            body = b"not found"
            self.send_response(404)
            content_type = "text/plain"
        self._cors()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _websocket(self) -> None:
        self._log_request("ws-upgrade")
        key = self.headers.get("Sec-WebSocket-Key")
        if not key:
            self.send_response(400)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept)
        self.end_headers()
        self.wfile.flush()
        self.close_connection = True
        sock = self.connection
        sock.settimeout(WS_IO_TIMEOUT)
        log(self.port, "ws open")
        try:
            while True:
                opcode, payload = read_frame(sock)
                if opcode == 0x1:
                    text = payload.decode("utf-8", "replace")
                    reply = "pong" if text == "ping" else text
                    log(self.port, f"ws text {text!r} -> {reply!r}")
                    send_frame(sock, 0x1, reply.encode())
                elif opcode == 0x9:
                    send_frame(sock, 0xA, payload)
                elif opcode == 0x8:
                    code = struct.unpack("!H", payload[:2])[0] if len(payload) >= 2 else None
                    reason = payload[2:].decode("utf-8", "replace")
                    log(self.port, f"ws close from client code={code} reason={reason!r}")
                    send_frame(sock, 0x8, payload[:2])
                    return
        except (ConnectionError, OSError) as exc:
            log(self.port, f"ws ended without a close frame ({exc.__class__.__name__})")

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        pass


class V6Server(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def serve(port: int) -> list[ThreadingHTTPServer]:
    servers: list[ThreadingHTTPServer] = [ThreadingHTTPServer(("127.0.0.1", port), Handler)]
    try:
        servers.append(V6Server(("::1", port), Handler))
    except OSError:
        pass
    return servers


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ports", type=int, nargs="+", default=[8790, 8791])
    args = parser.parse_args()
    servers = [s for port in args.ports for s in serve(port)]
    for s in servers:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    hosts = sorted({f"{s.server_address[0]}" for s in servers})
    print(f"Serving /health and WebSocket on ports {args.ports} ({', '.join(hosts)})", flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
