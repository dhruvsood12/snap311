"""A redirect target with a user part is refused by every redirect guard (serve/citydata.py, serve/cities/la.py,
serve/cities/sd.py), even on the guard's own host and port.

urlsplit().hostname drops the user part, so a guard that compares hostnames alone follows https://x@<own host>/.
Each guard now refuses a target with a username or a password, even an empty one, or an "@" anywhere in its netloc,
through one helper, serve.overrides.has_userinfo. SD's _download refuses such a URL before any request too."""
import logging
import urllib.error
import urllib.request

import pytest

from serve import citydata as C
from serve import overrides
from serve.cities import la, sd
from serve.tests.loopback import tls_cert
from serve.tests.test_overrides import TOKEN, point_la_at, point_sf_at, sd_url_for, server

WITH_USERINFO = ["https://x@{host}/next", "https://x:y@{host}/next", "https://@{host}/next", "https://:@{host}/next",
                 "https://{host}@{host}/next"]


@pytest.mark.parametrize("value,expected", [
    ("https://x@127.0.0.1:9/", True), ("https://x:y@h/", True), ("https://@h/", True), ("https://:@h/", True),
    ("https://a\\@h/", True), ("https://h/a@b", False), ("https://h/?q=a@b", False), ("https://h/", False),
    ("/relative/path", False)])
def test_has_userinfo(value, expected):
    assert overrides.has_userinfo(value) is expected
    assert overrides.has_userinfo(overrides.urllib.parse.urlsplit(value)) is expected


@pytest.mark.parametrize("target", WITH_USERINFO)
def test_sf_refuses_a_redirect_with_a_user_part_to_its_own_host(target, caplog):
    req = urllib.request.Request(f"{C.OFFICIAL_API}?%24limit=1")
    with caplog.at_level(logging.WARNING, logger="snap311"):
        new = C._SameHostRedirect().redirect_request(req, None, 302, "Found", {}, target.format(host="data.sf.gov"))
    assert new is None
    assert [r.getMessage() for r in caplog.records] == [
        "sf: refused a redirect from data.sf.gov to https://data.sf.gov"]
    assert C._SameHostRedirect().redirect_request(req, None, 302, "Found", {}, "https://data.sf.gov/next") is not None


@pytest.mark.parametrize("target", WITH_USERINFO)
def test_la_refuses_a_redirect_with_a_user_part_to_its_own_host(target, caplog):
    req = urllib.request.Request(f"{la.OFFICIAL_HOST}/2cy6-i7zn.json?%24limit=1")
    with caplog.at_level(logging.WARNING, logger="snap311"):
        new = la._SameHostRedirect().redirect_request(req, None, 302, "Found", {},
                                                      target.format(host="data.lacity.org"))
    assert new is None
    assert [r.getMessage() for r in caplog.records] == [
        "la: refused a redirect from data.lacity.org to https://data.lacity.org"]
    assert la._SameHostRedirect().redirect_request(req, None, 302, "Found", {},
                                                   "https://data.lacity.org/next") is not None


@pytest.mark.parametrize("target", WITH_USERINFO)
def test_sd_refuses_a_redirect_with_a_user_part_to_its_own_host(target):
    req = urllib.request.Request("https://seshat.datasd.org/open.csv")
    with pytest.raises(urllib.error.HTTPError) as refused:
        sd._SameHostRedirect().redirect_request(req, None, 302, "Found", {},
                                                target.format(host="seshat.datasd.org"))
    assert refused.value.code == 302
    assert sd._SameHostRedirect().redirect_request(req, None, 302, "Found", {},
                                                   "https://seshat.datasd.org/next") is not None


@pytest.mark.parametrize("city", ["sf", "la", "sd"])
def test_a_live_redirect_with_a_user_part_to_the_same_host_and_port_is_refused(city, monkeypatch, server, tmp_path):
    monkeypatch.setenv("SODA_APP_TOKEN", TOKEN)
    stub = server("redirect")
    stub.location = f"https://x@127.0.0.1:{stub.port}/next"
    if city == "sf":
        point_sf_at(monkeypatch, stub)
        with pytest.raises(urllib.error.HTTPError) as refused:
            C._soql({"$limit": 1}, 3)
    elif city == "la":
        point_la_at(monkeypatch, stub)
        with pytest.raises(urllib.error.HTTPError) as refused:
            la._soql("2cy6-i7zn", {"$limit": 1}, 3)
    else:
        with pytest.raises(urllib.error.HTTPError) as refused:
            sd._download(sd_url_for(monkeypatch, stub), tmp_path / "f.part", None, None)
    assert refused.value.code == 302
    stub.settle()
    assert len(stub.paths) == 1 and stub.hits == 1


@pytest.mark.parametrize("url", ["https://x@127.0.0.1:9/f.csv", "https://@127.0.0.1:9/f.csv",
                                 "https://a\\@127.0.0.1:9/f.csv"])
def test_sd_download_refuses_a_url_with_a_user_part_before_any_request(url, monkeypatch, tmp_path):
    opened = []
    monkeypatch.setattr(sd, "_open", lambda req, timeout: opened.append(req.full_url))
    with pytest.raises(ValueError, match="user part"):
        sd._download(url, tmp_path / "f.part", None, None)
    assert opened == [] and not (tmp_path / "f.part").exists()
