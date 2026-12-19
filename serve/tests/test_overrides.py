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
import ast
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


TLS_NAMES = ("verify", "verify_mode", "check_hostname")
WEAK_CONSTANTS = {"CERT_NONE", "CERT_OPTIONAL", "_create_unverified_context", "_create_stdlib_context",
                  "_create_default_https_context", "load_verify_locations"}
CA_ENV = {"SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE"}
CA_KEYWORDS = {"cadata", "capath"}
TLS_SCANNED = ("serve", "ml")


def _tail(node):
    return node.attr if isinstance(node, ast.Attribute) else node.id if isinstance(node, ast.Name) else None


def _verifying(node, kind):
    """The only values a TLS setting may take: check_hostname True, verify_mode CERT_REQUIRED, verify True or the
    name of a context or a path-free setting (never a literal, a conditional or a call)."""
    if kind == "check_hostname":
        return isinstance(node, ast.Constant) and node.value is True
    if kind == "verify_mode":
        return _tail(node) == "CERT_REQUIRED"
    return (isinstance(node, ast.Constant) and node.value is True) or isinstance(node, (ast.Name, ast.Attribute))


def _tls_kind(name):
    """Only the exact names count, in any case: verify, verify_mode, check_hostname."""
    low = name.lower() if isinstance(name, str) else None
    return low if low in TLS_NAMES else None


def _literal_bindings(tree):
    """Names bound anywhere in the file to a literal that is not True (flag = False; client(verify=flag))."""
    return {t.id for n in ast.walk(tree) if isinstance(n, (ast.Assign, ast.AnnAssign))
            and isinstance(n.value, ast.Constant) and n.value.value is not True
            for t in (n.targets if isinstance(n, ast.Assign) else [n.target]) if isinstance(t, ast.Name)}


def tls_weakenings(text, path):
    """Every way the AST of a source file weakens TLS verification, as "path:line: what". Allowlist, not blocklist:
    check_hostname may only be assigned True, verify_mode only CERT_REQUIRED, and verify (a keyword, a parameter
    default, a dict key or item, a name, VERIFY included) only True or a name that is not bound to another literal.
    Augmented assignment to these names, setattr and setdefault on them, SSLContext(...), the unverified and stdlib
    context builders, CERT_NONE and CERT_OPTIONAL, load_verify_locations, cadata=, capath=, cafile= other than
    certifi.where(), a second positional argument to create_default_context, and the SSL_CERT_*/
    REQUESTS_CA_BUNDLE/CURL_CA_BUNDLE names are refused outright."""
    tree = ast.parse(text)
    literals = _literal_bindings(tree)
    found = []

    def flag(node, what):
        found.append(f"{path}:{node.lineno}: {what}")

    def weak(node, kind):
        return not _verifying(node, kind) or (kind == "verify" and isinstance(node, ast.Name) and node.id in literals)

    def setting(target):
        if isinstance(target, ast.Subscript):
            key = target.slice
            return _tls_kind(key.value) if isinstance(key, ast.Constant) else None
        return _tls_kind(_tail(target))

    for n in ast.walk(tree):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            args = n.args
            positional = args.posonlyargs + args.args
            pairs = list(zip(positional[len(positional) - len(args.defaults):], args.defaults))
            pairs += [(a, d) for a, d in zip(args.kwonlyargs, args.kw_defaults) if d is not None]
            for a, d in pairs:
                kind = _tls_kind(a.arg)
                if kind and weak(d, kind):
                    flag(d, f"the default of {a.arg} is not a verifying value")
        elif isinstance(n, ast.AugAssign):
            if setting(n.target):
                flag(n, f"augmented assignment to {_tail(n.target) or 'an item'}")
        elif isinstance(n, (ast.Assign, ast.AnnAssign)):
            value = n.value
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            for t in targets:
                for e in (t.elts if isinstance(t, (ast.Tuple, ast.List)) else [t]):
                    kind = setting(e)
                    if kind and value is not None and weak(value, kind):
                        flag(n, f"{kind} is not set to a verifying value")
                    if _tail(e) == "_create_default_https_context":
                        flag(n, "the default HTTPS context is replaced")
        elif isinstance(n, ast.keyword):
            kind = _tls_kind(n.arg)
            if kind and weak(n.value, kind):
                flag(n.value, f"{n.arg}= is not a verifying value")
            if n.arg in CA_KEYWORDS:
                flag(n.value, f"{n.arg}= adds a CA")
            if n.arg == "cafile" and not (isinstance(n.value, ast.Call) and _tail(n.value.func) == "where"
                                          and _tail(getattr(n.value.func, "value", None)) == "certifi"):
                flag(n.value, "cafile= is not certifi.where()")
        elif isinstance(n, ast.Dict):
            for k, v in zip(n.keys, n.values):
                kind = _tls_kind(k.value) if isinstance(k, ast.Constant) else None
                if kind and weak(v, kind):
                    flag(n, f"the {k.value} item is not a verifying value")
        elif isinstance(n, ast.Call):
            name = _tail(n.func)
            if name == "SSLContext":
                flag(n, "SSLContext(...) builds a context by hand")
            if name == "create_default_context" and len(n.args) > 1:
                flag(n, "create_default_context with a second positional argument")
            if name == "setdefault" and len(n.args) == 2 and isinstance(n.args[0], ast.Constant):
                kind = _tls_kind(n.args[0].value)
                if kind and weak(n.args[1], kind):
                    flag(n, f"setdefault of {kind} to a value that does not verify")
            if name in ("setattr", "__setattr__"):
                names = [x for x in n.args[:2] if isinstance(x, ast.Constant) and isinstance(x.value, str)]
                if any(_tls_kind(x.value) for x in names) or (name == "setattr" and len(names) != len(n.args[1:2])):
                    flag(n, f"{name} on a TLS setting, or on a name the scan cannot read")
        if isinstance(n, ast.ImportFrom):
            for alias in n.names:
                if alias.name in WEAK_CONSTANTS | {"SSLContext"}:
                    flag(n, f"{alias.name} imported by name")
        if isinstance(n, (ast.Name, ast.Attribute)) and _tail(n) in WEAK_CONSTANTS:
            flag(n, f"{_tail(n)}")
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and (n.value in CA_ENV or n.value in WEAK_CONSTANTS):
            flag(n, f"{n.value} named in a string")
    return found


def tls_scanned_files():
    """Every non-test Python file under serve/ and ml/, as repo-relative paths."""
    return [path.relative_to(ROOT).as_posix() for top in TLS_SCANNED for path in sorted((ROOT / top).rglob("*.py"))
            if "tests" not in path.relative_to(ROOT).parts and "__pycache__" not in path.parts]


def test_no_code_outside_the_tests_turns_tls_verification_off_or_adds_a_ca():
    found = []
    for rel in tls_scanned_files():
        found += tls_weakenings((ROOT / rel).read_text(encoding="utf-8"), rel)
    assert found == []


def test_the_tls_scan_reads_serve_and_ml():
    files = tls_scanned_files()
    assert "serve/citydata.py" in files and "serve/cities/la.py" in files and "serve/cities/sd.py" in files
    assert any(f.startswith("ml/") for f in files)
    assert not any("/tests/" in f or f.startswith("tests/") for f in files)


WEAKENING = [
    "httpx.Client(verify=False)", "httpx.Client(verify=(False))", "httpx.Client(verify=0)",
    "httpx.Client(verify=None)", "httpx.Client(verify='/tmp/ca.pem')", 'httpx.get(url, verify="ca.pem")',
    "httpx.Client(verify=not strict)", "httpx.Client(verify=make())", "requests.get(url, verify=flag or False)",
    "ctx.verify_mode = ssl.CERT_NONE", "ctx.verify_mode = 0", "ctx.verify_mode=ssl.CERT_OPTIONAL",
    "ctx.verify_mode = ssl.CERT_REQUIRED if strict else ssl.CERT_OPTIONAL", "ctx.verify_mode = mode",
    "ctx.check_hostname = False", "ctx.check_hostname = (False)", "ctx.check_hostname = 0",
    "ctx.check_hostname = None", "ctx.check_hostname = flag", "ctx.check_hostname = not strict",
    "setattr(ctx, 'check_hostname', False)", "setattr(ctx, name, False)", "object.__setattr__(ctx, 'verify_mode', 0)",
    "ctx = ssl.SSLContext()", "ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)", "from ssl import SSLContext as S\nS()",
    "ssl._create_unverified_context()", "return ssl._create_stdlib_context()", "ctx = ssl._create_unverified_context",
    "ssl._create_default_https_context = ssl._create_unverified_context",
    "ctx.load_verify_locations(os.environ['X'])", "ssl.create_default_context(cafile=p)",
    "ssl.create_default_context(cadata=blob)", "ssl.create_default_context(capath=d)",
    "os.environ.get('SSL_CERT_FILE')", "os.environ['REQUESTS_CA_BUNDLE'] = p",
    "kwargs = {'verify': False}", "client(**{'verify': False})", "dict(verify=False)", "VERIFY = False",
    "VERIFY = 0",
    "ctx = ssl.create_default_context(\n    cafile=p,\n)",
    "ctx = make(\n    check_hostname=False,\n)",
    "ctx.verify_mode = (\n    ssl.CERT_NONE\n)",
    "def fetch(url, verify=False):\n    pass", "def fetch(url, *, verify=None):\n    pass",
    "def fetch(url, verify=0):\n    pass", "f = lambda url, verify=False: url",
    "def make(check_hostname=False):\n    pass", "def make(verify_mode=0):\n    pass",
    "opts['verify'] = False", "opts['verify'] = (False)", "opts['check_hostname'] = 0",
    "opts.setdefault('verify', False)", "opts.setdefault('verify', '/tmp/ca.pem')",
    "flag = False\nhttpx.Client(verify=flag)", "strict: bool = 0\nhttpx.get(u, verify=strict)",
    "ctx.check_hostname ^= True", "ctx.verify_mode -= ssl.CERT_REQUIRED", "ctx.verify_mode |= 1",
    "opts['verify'] |= False", "verify &= flag",
    "ssl.create_default_context(ssl.Purpose.SERVER_AUTH, 'ca.pem')", "ssl.create_default_context(None, None)",
    "ctx.verify_mode = (\n    ssl.CERT_REQUIRED if x\n    else ssl.CERT_NONE\n)",
]
CLEAN = [
    "ssl.create_default_context()", "ssl.create_default_context(cafile=certifi.where())",
    "ctx.verify_mode = ssl.CERT_REQUIRED", "ctx.verify_mode = CERT_REQUIRED", "ctx.check_hostname = True",
    "httpx.Client(verify=ctx)", "httpx.Client(verify=True)", "httpx.Client(verify=self.context)",
    "VERIFY = True", "assert ctx.verify_mode == ssl.CERT_REQUIRED and ctx.check_hostname is True",
    "Image.open(p).verify()", "setattr(obj, 'name', 1)", "kwargs = {'verify': True, 'timeout': 3}",
    "def verify_data():\n    return 1", "verify_token = compute()", "verify_ssl = False", "self.verify_ssl = False",
    "def fetch(url, verify_token=None, verify=True):\n    pass", "def fetch(url, verify=ctx):\n    pass",
    "opts['verify'] = True", "opts.setdefault('verify', True)", "flag = True\nhttpx.Client(verify=flag)",
    "ssl.create_default_context(ssl.Purpose.SERVER_AUTH)", "ctx.verify_mode == ssl.CERT_REQUIRED",
    "verify_mode = ssl.CERT_REQUIRED", "count += 1\nverify_count += 1", "if ctx.check_hostname is False:\n    raise ValueError",
]


@pytest.mark.parametrize("source", WEAKENING)
def test_the_tls_scan_flags_each_way_to_weaken_verification(source):
    assert len(tls_weakenings(source, "x.py")) >= 1


@pytest.mark.parametrize("source", CLEAN)
def test_the_tls_scan_passes_a_verifying_context(source):
    assert tls_weakenings(source, "x.py") == []
