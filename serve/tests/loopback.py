"""Loopback servers for the city HTTP tests: a self-signed certificate for 127.0.0.1 made once with openssl, and a
server that answers each connection with a scripted behaviour (a trickle at any stage, a stall, a redirect with a
huge body). Everything stays on 127.0.0.1, which serve/tests/netguard.py allows."""
import os
import select
import shutil
import socket
import ssl
import subprocess
import threading
import time

import pytest

from serve.tests.netguard import subprocesses_allowed

DRIP_S = 0.05
HUGE = 64 * 1024 * 1024
OVERSIZE = 17 * 1024 * 1024
BLOCK = 64 * 1024
ROWS = b'[{"service_request_id": "1"}]'


@pytest.fixture(scope="session")
def tls_cert(tmp_path_factory):
    """(cert, key) for 127.0.0.1 and fake-city.test, made once a session. The openssl run is the only step allowed
    to start a process."""
    if shutil.which("openssl") is None:
        pytest.skip("needs the openssl binary to make a self-signed certificate")
    d = tmp_path_factory.mktemp("loopback-tls")
    cert, key = d / "c.pem", d / "k.pem"
    with subprocesses_allowed(["openssl"]):
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out",
                        str(cert), "-days", "2", "-subj", "/CN=127.0.0.1", "-addext",
                        "subjectAltName=IP:127.0.0.1,DNS:fake-city.test"], check=True, capture_output=True)
    return cert, key


def open_fds() -> int:
    return len(os.listdir("/dev/fd"))


def threads_named(*prefixes: str) -> list[str]:
    return sorted(t.name for t in threading.enumerate() if t.name.startswith(prefixes))


def threads_but_loopback() -> int:
    return sum(not t.name.startswith("loopback-") for t in threading.enumerate())


class Server:
    """Accepts on 127.0.0.1, over TLS when given a certificate, and answers each connection in its own thread:
    - ok: 200 with ROWS.
    - headers_drip: the status line and headers, one byte every DRIP_S, never finished.
    - body_drip: the headers at once, then a long body one byte every DRIP_S.
    - chunked_drip: chunked headers at once, then a chunk-size line one byte every DRIP_S.
    - silent: reads the request and never answers.
    - handshake_stall (TLS): never answers the ClientHello. handshake_drip (TLS): a TLS record one byte at a time.
    - redirect: a 302 to location (default /next), the connection then held open.
    - oversize: 200 with a body over MAX_STATS_RESPONSE_BYTES, sent as fast as the client takes it.
    - redirect_then_drip: a 302 to /next, which answers as body_drip.
    - redirect_huge: a 302 to /next with a HUGE body sent as fast as the client takes it, counted in
      redirect_body_sent; /next answers 200 with [].
    - proxy_ok (TLS): an HTTPS proxy. It records the CONNECT request, opens the tunnel, records the SNI name and
      answers as ok.
    heads holds each request's line and headers as received."""

    def __init__(self, behaviour: str, cert=None, location: str = "/next"):
        self.behaviour = behaviour
        self.location = location
        self.heads: list[bytes] = []
        self.ctx = self.client_ctx = None
        if cert is not None:
            self.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            self.ctx.load_cert_chain(*cert)
            self.ctx.sni_callback = self._on_sni
            self.client_ctx = ssl.create_default_context(cafile=str(cert[0]))
        self.scheme = "https" if cert is not None else "http"
        self.stop = threading.Event()
        self.srv = socket.create_server(("127.0.0.1", 0))
        self.srv.settimeout(DRIP_S)
        self.port = self.srv.getsockname()[1]
        self.hits = 0
        self.paths: list[str] = []
        self.redirect_body_sent = 0
        self.connect_request = b""
        self.sni = None
        self.handlers: list[threading.Thread] = []
        self.accepter = threading.Thread(target=self._accept, name="loopback-accept", daemon=True)
        self.accepter.start()

    def _on_sni(self, ssl_sock, name, ctx) -> None:
        self.sni = name

    @property
    def origin(self) -> str:
        return f"{self.scheme}://127.0.0.1:{self.port}"

    def busy(self) -> int:
        return sum(t.is_alive() for t in self.handlers)

    def settle(self, seconds: float = 3.0) -> None:
        end = time.monotonic() + seconds
        while self.busy() and time.monotonic() < end:
            time.sleep(0.01)

    def close(self) -> None:
        self.stop.set()
        self.accepter.join(5)
        self.srv.close()
        for t in self.handlers:
            t.join(5)
            assert not t.is_alive()

    def _accept(self) -> None:
        while not self.stop.is_set():
            try:
                conn, _ = self.srv.accept()
            except OSError:
                continue
            self.hits += 1
            t = threading.Thread(target=self._handle, args=(conn,), name="loopback-conn", daemon=True)
            self.handlers.append(t)
            t.start()

    def _until_closed(self, conn) -> None:
        while not self.stop.wait(DRIP_S):
            if select.select([conn], [], [], 0)[0] and not conn.recv(65536):
                return

    def _drip(self, conn, data: bytes) -> None:
        for b in data:
            if self.stop.wait(DRIP_S):
                return
            conn.sendall(bytes([b]))

    @staticmethod
    def _request(conn) -> bytes:
        got = b""
        while b"\r\n\r\n" not in got:
            chunk = conn.recv(65536)
            if not chunk:
                raise ConnectionError("the client went away before its request ended")
            got += chunk
        return got

    def _request_path(self, conn) -> str:
        head = self._request(conn)
        self.heads.append(head)
        return head.split(b" ", 2)[1].decode("latin-1")

    def _handle(self, raw) -> None:
        conn = raw
        try:
            raw.settimeout(10)
            if self.ctx is not None:
                if self.behaviour == "handshake_stall":
                    self._until_closed(raw)
                    return
                if self.behaviour == "handshake_drip":
                    self._drip(raw, b"\x16\x03\x03\x40\x00" + b"\x00" * 400)
                    return
                if self.behaviour == "proxy_ok":
                    self.connect_request = self._request(raw)
                    raw.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
                conn = self.ctx.wrap_socket(raw, server_side=True)
            path = self._request_path(conn)
            self.paths.append(path)
            behaviour = self.behaviour
            if behaviour == "redirect_then_drip":
                behaviour = "body_drip" if path.startswith("/next") else "redirect"
            if behaviour == "redirect_huge" and path.startswith("/next"):
                behaviour = "empty"
            if behaviour in ("ok", "proxy_ok"):
                conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n" % len(ROWS) + ROWS)
            elif behaviour == "empty":
                conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n[]")
            elif behaviour == "redirect":
                conn.sendall(b"HTTP/1.1 302 Found\r\nLocation: %s\r\nContent-Length: 0\r\n\r\n"
                             % self.location.encode("latin-1"))
                self._until_closed(conn)
            elif behaviour == "oversize":
                conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n" % OVERSIZE)
                block, sent = b" " * BLOCK, 0
                while sent < OVERSIZE and not self.stop.is_set():
                    conn.sendall(block)
                    sent += BLOCK
            elif behaviour == "headers_drip":
                self._drip(conn, b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nX-Pad: " + b"a" * 400)
            elif behaviour == "body_drip":
                conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 100000\r\n\r\n")
                self._drip(conn, b"[" + b" " * 2000)
            elif behaviour == "chunked_drip":
                conn.sendall(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n")
                self._drip(conn, b"5;" + b"e" * 400)
            elif behaviour == "silent":
                self._until_closed(conn)
            elif behaviour == "redirect_huge":
                conn.sendall(b"HTTP/1.1 302 Found\r\nLocation: /next\r\nContent-Length: %d\r\n\r\n" % HUGE)
                block = b"x" * BLOCK
                while self.redirect_body_sent < HUGE and not self.stop.is_set():
                    conn.sendall(block)
                    self.redirect_body_sent += BLOCK
        except (OSError, ValueError):
            pass
        finally:
            conn.close()
            raw.close()
