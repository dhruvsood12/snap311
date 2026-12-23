"""serve/README.md and serve/app.py document starting the API with --no-proxy-headers unless it sits behind the local
Cloudflare tunnel, and the commands they show are real uvicorn command lines.

Each documented uvicorn command is parsed by the installed uvicorn's own command-line parser (nothing starts). A
command for the tunnel sets TRUST_CF_CONNECTING_IP=1 and keeps proxy headers on, so uvicorn reads the client address
Cloudflare appends to X-Forwarded-For; every other command turns them off, so the socket peer is the client. The
README's claims about uvicorn's defaults are checked against the installed uvicorn's command line.

docs/OVERVIEW.md and docs/PHONE_RUN.md show no tunnel command: every uvicorn command in their fenced blocks spells out
--no-proxy-headers and --no-access-log, and uvicorn's parser reads both as off (M40)."""
import re
import shlex
from pathlib import Path

import pytest
from uvicorn import main as uvicorn_cli

import serve.app as appmod
from serve.hostcheck import allowed_names

ROOT = Path(__file__).resolve().parents[2]
README = (ROOT / "serve" / "README.md").read_text(encoding="utf-8")
ASSIGNMENT = re.compile(r"[A-Z_][A-Z0-9_]*=\S*")
DOCS = {"OVERVIEW.md": 1, "PHONE_RUN.md": 2}
SEPARATORS = {"&&", "||", ";", "|"}


def documented_commands():
    """(the VAR=value words in front, args) for each uvicorn command in a fenced block of serve/README.md and on
    serve/app.py's Run: line."""
    lines = [line.strip() for block in re.findall(r"```\n(.*?)```", README, re.S) for line in block.splitlines()]
    lines.append(appmod.__doc__.split("Run:", 1)[1].splitlines()[0].strip())
    out = []
    for line in lines:
        words = shlex.split(line)
        assigned = dict(w.split("=", 1) for w in words if ASSIGNMENT.fullmatch(w))
        rest = [w for w in words if not ASSIGNMENT.fullmatch(w)]
        if rest[:3] == ["python", "-m", "uvicorn"]:
            out.append((assigned, rest[3:]))
        elif rest[:1] == ["uvicorn"]:
            out.append((assigned, rest[1:]))
    return out


def for_the_tunnel(assigned):
    return assigned.get("TRUST_CF_CONNECTING_IP") == "1"


def parsed(args):
    return uvicorn_cli.make_context("uvicorn", list(args)).params


def test_the_readme_shows_a_local_command_and_a_tunnel_command():
    tunnel = [for_the_tunnel(assigned) for assigned, _ in documented_commands()]
    assert tunnel.count(True) >= 1 and tunnel.count(False) >= 2


@pytest.mark.parametrize("assigned,args", [pytest.param(assigned, args, id=" ".join(args))
                                           for assigned, args in documented_commands()])
def test_each_documented_command_turns_proxy_headers_off_unless_it_is_for_the_tunnel(assigned, args):
    params = parsed(args)
    tunnel = for_the_tunnel(assigned)
    assert params["app"] == "serve.app:app" and params["host"] == "127.0.0.1" and params["access_log"] is False
    assert params["proxy_headers"] is tunnel, (tunnel, args)


def test_the_tunnel_command_lets_a_quick_tunnels_name_in_and_the_local_ones_need_no_setting(caplog):
    settings = {for_the_tunnel(assigned): assigned.get("API_HOSTS") for assigned, _ in documented_commands()}
    assert settings == {True: ".trycloudflare.com", False: None}
    assert allowed_names(settings[True]) == {".trycloudflare.com"} and caplog.records == []


def test_the_readme_explains_how_proxy_headers_and_trust_cf_connecting_ip_interact():
    section = README.split("Behind a Cloudflare tunnel", 1)[1].split("**Per-client rate limit", 1)[0]
    for needed in ("--no-proxy-headers", "TRUST_CF_CONNECTING_IP=1", "X-Forwarded-For", "FORWARDED_ALLOW_IPS",
                   "`127.0.0.1,::1`", "not an IP address"):
        assert needed in section, needed


def test_the_readme_states_the_installed_uvicorns_proxy_defaults():
    assert parsed(["serve.app:app"])["proxy_headers"] is True
    [allow] = [p for p in uvicorn_cli.params if p.name == "forwarded_allow_ips"]
    assert "'127.0.0.1,::1'" in allow.help


def fenced_uvicorn_commands(name):
    """The uvicorn arguments of each command in a fenced block of docs/<name>. A line is split into shell words and at
    &&, ||, ; and |; a part counts when, past its VAR=value words, it runs uvicorn or any python with -m uvicorn."""
    text = (ROOT / "docs" / name).read_text(encoding="utf-8")
    out = []
    for block in re.findall(r"```[^\n]*\n(.*?)```", text, re.S):
        for line in block.splitlines():
            if "uvicorn" not in line:
                continue
            part = []
            for word in shlex.split(line) + [";"]:
                if word not in SEPARATORS:
                    part.append(word)
                    continue
                rest = [w for w in part if not ASSIGNMENT.fullmatch(w)]
                if len(rest) > 2 and Path(rest[0]).name.startswith("python") and rest[1:3] == ["-m", "uvicorn"]:
                    out.append(rest[3:])
                elif rest[:1] == ["uvicorn"]:
                    out.append(rest[1:])
                part = []
    return out


@pytest.mark.parametrize("name", sorted(DOCS))
def test_the_docs_show_their_uvicorn_commands(name):
    assert len(fenced_uvicorn_commands(name)) >= DOCS[name], name


@pytest.mark.parametrize("name,args", [pytest.param(name, args, id=f"{name}: {' '.join(args)}")
                                       for name in sorted(DOCS) for args in fenced_uvicorn_commands(name)])
def test_every_uvicorn_command_in_the_docs_turns_proxy_headers_and_the_access_log_off(name, args):
    assert "--no-proxy-headers" in args and "--no-access-log" in args, (name, args)
    params = parsed(args)
    assert params["app"] == "serve.app:app" and params["proxy_headers"] is False and params["access_log"] is False
