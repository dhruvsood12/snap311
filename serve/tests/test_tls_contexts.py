"""The TLS contexts that SF's and LA's HTTPS clients use verify the certificate and the host name, as SD's does
(test_sd_adapter.py). Each is checked four ways: a fresh context from the module's _ssl_context(), the module-level
_SSL that the opener was built from, the context the opener's HTTPS handler holds, and the context the request path
itself hands to wrap_socket (SF's _urlopen, LA's _urlopen through its https_open) against a loopback listener, with
wrap_socket stubbed to record the context and refuse the handshake. So swapping the builder (for
ssl._create_stdlib_context, say), the stored context or the handler's context, or changing a context while a request
opens (setattr on check_hostname, an unverified context built in https_open), each fails a test."""
import socket
import ssl
import time
import urllib.request

import pytest

from serve import citydata as sf
from serve.cities import la


def _https_contexts(opener):
    return [h._context for h in opener.handlers if isinstance(h, urllib.request.HTTPSHandler)]


CITIES = {"sf": (sf, lambda: sf._OPENER), "la": (la, lambda: la._OPENER)}


@pytest.mark.parametrize("city", sorted(CITIES))
def test_a_new_context_verifies_the_certificate_and_the_host_name(city):
    module, _ = CITIES[city]
    ctx = module._ssl_context()
    assert ctx.verify_mode == ssl.CERT_REQUIRED and ctx.check_hostname is True


@pytest.mark.parametrize("city", sorted(CITIES))
def test_the_stored_context_verifies_the_certificate_and_the_host_name(city):
    module, _ = CITIES[city]
    assert module._SSL.verify_mode == ssl.CERT_REQUIRED and module._SSL.check_hostname is True


@pytest.mark.parametrize("city", sorted(CITIES))
def test_the_opener_uses_a_context_that_verifies(city):
    _, opener = CITIES[city]
    contexts = _https_contexts(opener())
    assert len(contexts) == 1
    assert contexts[0].verify_mode == ssl.CERT_REQUIRED and contexts[0].check_hostname is True


@pytest.fixture
def handshakes(monkeypatch):
    seen = []

    def wrap_socket(self, sock, *args, **kwargs):
        seen.append((self.verify_mode, self.check_hostname))
        raise OSError("stub: no handshake")

    monkeypatch.setattr(ssl.SSLContext, "wrap_socket", wrap_socket)
    return seen


@pytest.fixture
def loopback_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(4)
        yield listener.getsockname()[1]


def test_sf_request_path_hands_a_verifying_context_to_the_handshake(handshakes, loopback_port):
    req = urllib.request.Request(f"https://127.0.0.1:{loopback_port}/resource/x.json")
    req.watchdog = sf._Watchdog(5)
    try:
        with pytest.raises(OSError):
            sf._urlopen(req, 5)
    finally:
        req.watchdog.close()
    assert handshakes == [(ssl.CERT_REQUIRED, True)]


def test_la_request_path_hands_a_verifying_context_to_the_handshake(handshakes, loopback_port):
    req = urllib.request.Request(f"https://127.0.0.1:{loopback_port}/resource/x.json")
    req.deadline = time.monotonic() + 5
    with pytest.raises(OSError):
        la._urlopen(req, 5)
    assert handshakes == [(ssl.CERT_REQUIRED, True)]
