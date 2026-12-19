"""The TLS contexts that SF's and LA's HTTPS clients use verify the certificate and the host name, as SD's does
(test_sd_adapter.py). Each is checked three ways: a fresh context from the module's _ssl_context(), the module-level
_SSL that the opener was built from, and the context the opener's HTTPS handler holds, so swapping the builder (for
ssl._create_stdlib_context, say), the stored context, or the handler's context each fails a test."""
import ssl
import urllib.request

import pytest

from serve import citydata as sf
from serve.cities import la


def _https_contexts(opener):
    return [h._context for h in opener.handlers if isinstance(h, urllib.request.HTTPSHandler)]


def _verifies(ctx):
    return isinstance(ctx, ssl.SSLContext) and ctx.verify_mode == ssl.CERT_REQUIRED and ctx.check_hostname is True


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


def test_the_check_rejects_an_unverified_context():
    for ctx in (ssl._create_stdlib_context(), ssl._create_unverified_context()):
        assert not _verifies(ctx)
    assert _verifies(ssl.create_default_context())
