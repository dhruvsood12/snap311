"""serve/overrides.py and the three city modules that use it.

- SNAP311_SF_API_URL, SNAP311_LA_API_URL and SNAP311_SD_FILE_URL take effect only as an https URL on a loopback IP
  literal, with one warning naming the city and "loopback test override active" and no path or query. Any other
  value, http and localhost included, is ignored with a warning that names the variable and not the value.
- A guarded child shows each module reads its variable through that gate at import.
- With an override, the SODA app token is never sent (a stub records the request head), a redirect off the
  override's host or port is refused, and the response size caps hold. LA's redirect guard pins the port, as SF's
  and SD's do.
- No code under serve/ outside serve/tests turns TLS verification off or adds a CA: the stubs here are trusted only
  in the test process, through the client context of serve/tests/loopback.py's certificate."""
import json
import logging
import re
import socket
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pytest

from serve import citydata as C
from serve import overrides
from serve.cities import la, sd
from serve.tests import api_harness
from serve.tests.loopback import Server, tls_cert
from serve.tests.netguard import guarded_child

ROOT = Path(__file__).resolve().parents[2]
REAL_LA_SOQL = la._soql
SF_REAL = "https://data.sf.gov/resource/vw6y-z8j6.json"
ACCEPTED = ["https://127.0.0.1:4443/resource/vw6y-z8j6.json?%24limit=1", "https://127.9.9.9/resource/x.json",
            "https://[::1]:9/resource/x.json", "https://[::ffff:127.0.0.1]:9/resource/x.json"]
IGNORED = ["http://127.0.0.1:9/resource/x.json", "https://localhost:9/x", "https://data.sf.gov.evil.example/x",
           "https://10.0.0.1/x", "https://0.0.0.0:9/x", "https://127.0.0.1@evil.example/x",
           "https://evil.example\\@127.0.0.1/x", "https://[::1%25lo]:9/x", "https://12\n7.0.0.1:9/x", "https://127.1/x",
           "https://[::ffff:10.0.0.1]/x", "ftp://127.0.0.1/x", "127.0.0.1:9", "https://127.0.0.1:bad/x"]
TOKEN = "dummy-token-never-real"


def warnings_of(caplog):
    return [r.getMessage() for r in caplog.records if r.name == "snap311" and r.levelno == logging.WARNING]


@pytest.mark.parametrize("value", ACCEPTED)
def test_an_https_override_on_a_loopback_address_takes_effect_and_says_so_once(value, monkeypatch, caplog):
    monkeypatch.setenv("SNAP311_SF_API_URL", value)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        assert overrides.url("SNAP311_SF_API_URL", SF_REAL, "sf") == value
    parts = urllib.parse.urlsplit(value)
    [line] = warnings_of(caplog)
    assert line == f"sf: loopback test override active (SNAP311_SF_API_URL, https://{parts.netloc})"
    assert parts.path not in line and "limit" not in line


@pytest.mark.parametrize("value", IGNORED)
def test_any_other_value_is_ignored_with_a_warning_that_names_the_variable_and_not_the_value(value, monkeypatch,
                                                                                            caplog):
    monkeypatch.setenv("SNAP311_LA_API_URL", value)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        assert overrides.url("SNAP311_LA_API_URL", la.OFFICIAL_HOST, "la") == la.OFFICIAL_HOST
    assert warnings_of(caplog) == ["SNAP311_LA_API_URL is ignored: an override must be an https URL on a loopback IP "
                                   "address; la uses its real host"]


def test_an_unset_or_empty_override_is_the_real_host_and_logs_nothing(monkeypatch, caplog):
    monkeypatch.delenv("SNAP311_SD_FILE_URL", raising=False)
    with caplog.at_level(logging.WARNING, logger="snap311"):
        assert overrides.url("SNAP311_SD_FILE_URL", "https://real.example/f.csv", "sd") == "https://real.example/f.csv"
        monkeypatch.setenv("SNAP311_SD_FILE_URL", "")
        assert overrides.url("SNAP311_SD_FILE_URL", "https://real.example/f.csv", "sd") == "https://real.example/f.csv"
    assert warnings_of(caplog) == []


IMPORTS = """
import json
from serve import citydata
from serve.cities import la, sd
print(json.dumps({"sf": [citydata.API, citydata._HOSTNAME, citydata._PORT], "la": [la.HOST, la._HOSTNAME, la._PORT],
                  "sd": sd._CFG.file_url}))
"""
CITY_VARS = {"sf": "SNAP311_SF_API_URL", "la": "SNAP311_LA_API_URL", "sd": "SNAP311_SD_FILE_URL"}


def run_imports(values, tmp_path):
    env = api_harness.Environment({k: v for k, v in api_harness.loopback_env().items()
                                   if k not in api_harness.OUTBOUND})
    env.update({CITY_VARS[city]: value for city, value in values.items()})
    r = subprocess.run(guarded_child(IMPORTS), env=env, capture_output=True, text=True, cwd=tmp_path, timeout=120)
    assert r.returncode == 0, r.stderr[-3000:]
    return json.loads(r.stdout.strip().splitlines()[-1]), r.stderr


def test_each_city_module_takes_an_https_loopback_override_at_import_and_logs_it(tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    values = {"sf": "https://127.0.0.1:4443/resource/vw6y-z8j6.json", "la": "https://[::1]:4444/resource",
              "sd": "https://127.0.0.2:4445/get_it_done/open.csv"}
    seen, err = run_imports(values, tmp_path)
    assert seen == {"sf": [values["sf"], "127.0.0.1", 4443], "la": [values["la"], "::1", 4444], "sd": values["sd"]}
    lines = [line for line in err.splitlines() if "loopback test override active" in line]
    assert lines == ["sf: loopback test override active (SNAP311_SF_API_URL, https://127.0.0.1:4443)",
                     "la: loopback test override active (SNAP311_LA_API_URL, https://[::1]:4444)",
                     "sd: loopback test override active (SNAP311_SD_FILE_URL, https://127.0.0.2:4445)"]


def test_each_city_module_ignores_an_http_override_and_keeps_its_real_host(tmp_path, allow_subprocess):
    allow_subprocess([sys.executable])
    values = {"sf": "http://127.0.0.1:4443/resource/vw6y-z8j6.json", "la": "http://127.0.0.1:4444/resource",
              "sd": "http://127.0.0.1:4445/open.csv"}
    seen, err = run_imports(values, tmp_path)
    pack = json.loads((ROOT / "contracts" / "jurisdictions" / "sd.json").read_text(encoding="utf-8"))
    assert seen == {"sf": [SF_REAL, "data.sf.gov", 443], "sd": pack["live_check"]["file"],
                    "la": ["https://data.lacity.org/resource", "data.lacity.org", 443]}
    assert [line for line in err.splitlines() if "is ignored" in line] == [
        f"{name} is ignored: an override must be an https URL on a loopback IP address; {city} uses its real host"
        for city, name in CITY_VARS.items()]
    assert "127.0.0.1" not in err and "override active" not in err


def point_sf_at(monkeypatch, server):
    """SF pointed at server as SNAP311_SF_API_URL would point it at import, trusting the server's certificate."""
    monkeypatch.setenv("SNAP311_SF_API_URL", f"{server.origin}/resource/vw6y-z8j6.json")
    api = overrides.url("SNAP311_SF_API_URL", C.OFFICIAL_API, "sf")
    assert api != C.OFFICIAL_API
    monkeypatch.setattr(C, "API", api)
    monkeypatch.setattr(C, "_HOSTNAME", urllib.parse.urlsplit(api).hostname)
    monkeypatch.setattr(C, "_PORT", urllib.parse.urlsplit(api).port or 443)
    monkeypatch.setattr(C, "_OPENER", C._build_opener(server.client_ctx))


def point_la_at(monkeypatch, server):
    """LA pointed at server as SNAP311_LA_API_URL would point it at import, trusting the server's certificate."""
    monkeypatch.setenv("SNAP311_LA_API_URL", f"{server.origin}/resource")
    host = overrides.url("SNAP311_LA_API_URL", la.OFFICIAL_HOST, "la")
    assert host != la.OFFICIAL_HOST
    monkeypatch.setattr(la, "_soql", REAL_LA_SOQL)
    monkeypatch.setattr(la, "HOST", host)
    monkeypatch.setattr(la, "_HOSTNAME", urllib.parse.urlsplit(host).hostname)
    monkeypatch.setattr(la, "_PORT", urllib.parse.urlsplit(host).port or 443)
    monkeypatch.setattr(la, "_OPENER", urllib.request.build_opener(la._DeadlineHTTPSHandler(context=server.client_ctx),
                                                                   la._SameHostRedirect()))


def sd_url_for(monkeypatch, server):
    """SD's file URL as SNAP311_SD_FILE_URL would set it at import, trusting the server's certificate."""
    monkeypatch.setenv("SNAP311_SD_FILE_URL", f"{server.origin}/open.csv")
    url = overrides.url("SNAP311_SD_FILE_URL", "https://real.example/open.csv", "sd")
    assert url != "https://real.example/open.csv"
    monkeypatch.setattr(sd, "_ssl_context", lambda: server.client_ctx)
    return url


@pytest.fixture
def server(tls_cert):
    made = []

    def make(behaviour, **kwargs):
        made.append(Server(behaviour, tls_cert, **kwargs))
        return made[-1]

    yield make
    for s in made:
        s.close()


class Captured:
    def __init__(self, body=b"[]"):
        self.body, self.requests = body, []

    def __call__(self, req, timeout):
        self.requests.append(req)
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self, n=-1):
        return self.body

    def close(self):
        pass


def test_sf_sends_the_app_token_to_datasf_itself_and_never_to_an_override(monkeypatch, server):
    monkeypatch.setenv("SODA_APP_TOKEN", TOKEN)
    real = Captured()
    with monkeypatch.context() as mp:
        mp.setattr(C, "_urlopen", real)
        assert C.API == C.OFFICIAL_API and C._soql({"$limit": 1}, 2) == []
    assert real.requests[0].get_header("X-app-token") == TOKEN
    stub = server("ok")
    point_sf_at(monkeypatch, stub)
    assert C._soql({"$limit": 1}, 3) == [{"service_request_id": "1"}]
    stub.settle()
    assert len(stub.heads) == 1 and b"x-app-token" not in stub.heads[0].lower() and TOKEN.encode() not in stub.heads[0]


def test_la_sends_the_app_token_to_its_city_host_and_never_to_an_override(monkeypatch, server):
    monkeypatch.setenv("SODA_APP_TOKEN", TOKEN)
    real = Captured()
    with monkeypatch.context() as mp:
        mp.setattr(la, "_soql", REAL_LA_SOQL)
        mp.setattr(la, "_urlopen", real)
        assert la.HOST == la.OFFICIAL_HOST and la._soql("2cy6-i7zn", {"$limit": 1}, 2) == []
    assert real.requests[0].get_header("X-app-token") == TOKEN
    stub = server("ok")
    point_la_at(monkeypatch, stub)
    assert la._soql("2cy6-i7zn", {"$limit": 1}, 3) == [{"service_request_id": "1"}]
    stub.settle()
    assert len(stub.heads) == 1 and b"x-app-token" not in stub.heads[0].lower() and TOKEN.encode() not in stub.heads[0]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


AWAY = ["https://evil.example/next", "https://127.0.0.1:{other}/next", "http://127.0.0.1:{same}/next"]


@pytest.mark.parametrize("away", AWAY, ids=["other host", "same host, other port", "same host and port, http"])
@pytest.mark.parametrize("city", ["sf", "la", "sd"])
def test_with_an_override_a_redirect_off_its_host_or_port_is_refused(city, away, monkeypatch, server, tmp_path):
    monkeypatch.setenv("SODA_APP_TOKEN", TOKEN)
    probe = Server("ok")
    stub = server("redirect", location=away.format(other=free_port(), same=probe.port))
    try:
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
        assert len(stub.paths) == 1 and probe.hits == 0
    finally:
        probe.close()


@pytest.mark.parametrize("city", ["sf", "la", "sd"])
def test_with_an_override_the_response_size_cap_still_holds(city, monkeypatch, server, tmp_path):
    stub = server("oversize")
    if city == "sf":
        point_sf_at(monkeypatch, stub)
        with pytest.raises(ValueError, match="larger than"):
            C._soql({"$limit": 1}, 5)
    elif city == "la":
        point_la_at(monkeypatch, stub)
        with pytest.raises(ValueError, match="larger than"):
            la._soql("2cy6-i7zn", {"$limit": 1}, 5)
    else:
        monkeypatch.setattr(sd, "MAX_BYTES", la.MAX_RESPONSE_BYTES)
        with pytest.raises(ValueError, match="cap"):
            sd._download(sd_url_for(monkeypatch, stub), tmp_path / "f.part", None, None)


def test_la_refuses_a_redirect_to_its_own_host_on_another_port():
    handler = la._SameHostRedirect()
    req = urllib.request.Request(f"{la.OFFICIAL_HOST}/2cy6-i7zn.json?%24limit=1")
    for target in ("https://data.lacity.org:8443/resource/2cy6-i7zn.json", "https://data.lacity.org:bad/x"):
        assert handler.redirect_request(req, None, 302, "Found", {}, target) is None, target
    for target in ("https://data.lacity.org:443/resource/2cy6-i7zn.json", "/resource/2cy6-i7zn.json?%24limit=2"):
        assert handler.redirect_request(req, None, 302, "Found", {}, target) is not None, target


WEAKENS_TLS = re.compile(r"verify\s*=\s*(False|0\b|[\"'])|CERT_NONE|check_hostname\s*=(?!=)\s*(False|0\b)"
                         r"|_create_unverified_context|_create_stdlib_context|\bSSLContext\s*\("
                         r"|verify_mode\s*=(?!=)(?!\s*(ssl\.)?CERT_REQUIRED\b)"
                         r"|load_verify_locations|capath\s*=|cadata\s*=|cafile\s*=(?!\s*certifi\.where\(\))"
                         r"|SSL_CERT_FILE|SSL_CERT_DIR|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE")


def tls_weakenings(text, path):
    return [f"{path}:{i}: {line.strip()}" for i, line in enumerate(text.splitlines(), 1) if WEAKENS_TLS.search(line)]


def test_no_code_under_serve_turns_tls_verification_off_or_adds_a_ca():
    found = []
    for path in sorted((ROOT / "serve").rglob("*.py")):
        rel = path.relative_to(ROOT).as_posix()
        if not rel.startswith("serve/tests/"):
            found += tls_weakenings(path.read_text(encoding="utf-8"), rel)
    assert found == []


@pytest.mark.parametrize("line", ["httpx.Client(verify=False)", "ctx.verify_mode = ssl.CERT_NONE",
                                  "ctx.check_hostname = False", "ssl._create_unverified_context()",
                                  "ctx.load_verify_locations(os.environ['X'])", "ssl.create_default_context(cafile=p)",
                                  "os.environ.get('SSL_CERT_FILE')", "ctx = ssl.SSLContext()",
                                  "ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)", "return ssl._create_stdlib_context()",
                                  "ctx.verify_mode = 0", "ctx.verify_mode=ssl.CERT_OPTIONAL", "ctx.check_hostname = 0",
                                  "ctx.check_hostname=False", "ssl.create_default_context(cadata=blob)",
                                  "httpx.Client(verify='/tmp/ca.pem')", 'httpx.get(url, verify="ca.pem")',
                                  "httpx.Client(verify=0)"])
def test_the_tls_scan_flags_each_way_to_weaken_verification(line):
    assert len(tls_weakenings(line, "x.py")) == 1
    assert tls_weakenings("ssl.create_default_context(cafile=certifi.where())", "x.py") == []


@pytest.mark.parametrize("line", ["ssl.create_default_context()", "ctx.verify_mode = ssl.CERT_REQUIRED",
                                  "ctx.check_hostname = True",
                                  "httpx.Client(verify=ctx)", "httpx.Client(verify=True)"])
def test_the_tls_scan_passes_a_verifying_context(line):
    assert tls_weakenings(line, "x.py") == []
