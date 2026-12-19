"""_client_ip in serve/app.py trusts cf-connecting-ip only when TRUST_CF_CONNECTING_IP=1, and only when, stripped, it
is an IP address the ipaddress module accepts. Anything else (garbage, empty, a comma list, an overlong value) falls
back to the socket peer, keyed as peers are keyed (_client_key: an IPv6 peer on its /64), so a client behind the tunnel
can't get a fresh per-IP /report budget by sending a new header value each time."""
import types

import pytest

import serve.app as appmod

PEER_V4 = "198.51.100.7"
PEER_V6 = "2001:db8:aa:bb::5"


def request(peer, header=None):
    headers = {} if header is None else {"cf-connecting-ip": header}
    return types.SimpleNamespace(client=types.SimpleNamespace(host=peer), headers=headers)


def key(peer, header=None):
    return appmod._client_key(appmod._client_ip(request(peer, header)))


@pytest.fixture(autouse=True)
def trusted(monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")


@pytest.mark.parametrize("header,expected", [
    ("203.0.113.9", "203.0.113.9"), ("  203.0.113.9\t", "203.0.113.9"),
    ("2001:db8:1:2::77", "2001:db8:1:2::/64"), (" 2001:db8:1:2:aaaa:bbbb:cccc:dddd ", "2001:db8:1:2::/64"),
    ("::ffff:203.0.113.9", "203.0.113.9")])
@pytest.mark.parametrize("peer", [PEER_V4, PEER_V6])
def test_a_valid_header_is_the_client(peer, header, expected):
    assert key(peer, header) == expected


BAD = ["garbage", "", "   ", "203.0.113.9, 198.51.100.1", "203.0.113.9,198.51.100.1", "203.0.113.9 198.51.100.1",
       "1" * 5000, "203.0.113.9" + " x" * 3000, "fe80::1%" + "a" * 5000, "203.0.113.256", "unknown", "::g",
       "203.0.113.9:443", "[2001:db8::1]"]


@pytest.mark.parametrize("header", BAD, ids=lambda h: h[:24] or "empty")
def test_a_header_that_is_not_an_ip_address_falls_back_to_the_peer(header):
    assert key(PEER_V4, header) == PEER_V4
    assert key(PEER_V6, header) == "2001:db8:aa:bb::/64"


def test_without_the_setting_the_header_is_ignored(monkeypatch):
    monkeypatch.delenv("TRUST_CF_CONNECTING_IP")
    assert key(PEER_V4, "203.0.113.9") == PEER_V4


def test_rotating_garbage_headers_share_the_peers_report_budget(monkeypatch):
    for name in ("REPORT_LIMIT_GLOBAL", "REPORT_LIMIT_DAILY"):
        monkeypatch.setenv(name, str(10 ** 9))
    monkeypatch.setenv("REPORT_LIMIT_PER_IP", "2")
    appmod._report_hits.clear()
    try:
        allowed = [not appmod._rate_limited(request(PEER_V6, f"spoof-{i}, 10.0.0.{i}")) for i in range(5)]
        assert allowed == [True, True, False, False, False]
        assert [k for k in appmod._report_hits if k.startswith("ip:")] == ["ip:2001:db8:aa:bb::/64"]
    finally:
        appmod._report_hits.clear()
