"""Every /report window and every per-client bucket in serve/app.py is a duration, so each is timed on the monotonic
clock (app._clock): setting the wall clock forward can't reset a window, and setting it back can't stretch one.

The /report caps (per IP per 10 minutes, per IP per hour, per IP per day, overall per hour, overall per day) are all
rolling windows, not calendar days, so none needs a day key. Each test moves a fake wall clock and a fake monotonic
clock separately and checks that only the monotonic one counts."""
import time
import types

import pytest

import serve.app as appmod

PEER = "203.0.113.40"


def request(host=PEER):
    return types.SimpleNamespace(client=types.SimpleNamespace(host=host), headers={})


@pytest.fixture()
def clocks(monkeypatch):
    """[wall, monotonic], each moved by the test; app.time.time reads the first, app._clock the second."""
    for name in ("REPORT_LIMIT_PER_IP", "REPORT_LIMIT_GLOBAL", "REPORT_LIMIT_DAILY", "REPORT_LIMIT_PER_IP_HOURLY",
                 "REPORT_LIMIT_PER_IP_DAILY"):
        monkeypatch.delenv(name, raising=False)
    now = [1_800_000_000.0, 5_000.0]
    monkeypatch.setattr(appmod, "time", types.SimpleNamespace(time=lambda: now[0], monotonic=lambda: now[1]))
    monkeypatch.setattr(appmod, "_clock", lambda: now[1])
    monkeypatch.setattr(appmod, "_report_swept_at", float("-inf"))
    monkeypatch.setattr(appmod, "_rate_swept_at", float("-inf"))
    appmod._report_hits.clear()
    appmod._rate_buckets.clear()
    yield now
    appmod._report_hits.clear()
    appmod._rate_buckets.clear()


def fill_per_ip(now):
    """The default 5 reports in 10 minutes, one a second."""
    for _ in range(5):
        assert appmod._report_retry_after(request()) == 0
        now[0] += 1
        now[1] += 1
    assert appmod._report_retry_after(request()) > 0


@pytest.mark.parametrize("jump", [600, 3600, 86400 * 2, 86400 * 400], ids=["10 min", "1 h", "2 days", "400 days"])
def test_setting_the_wall_clock_forward_does_not_reset_a_report_window(clocks, jump):
    fill_per_ip(clocks)
    clocks[0] += jump
    clocks[1] += 1
    assert appmod._report_retry_after(request()) == 600 - 6 + 1


@pytest.mark.parametrize("jump", [60, 3600, 86400 * 2], ids=["1 min", "1 h", "2 days"])
def test_setting_the_wall_clock_back_does_not_stretch_a_report_window(clocks, jump):
    fill_per_ip(clocks)
    clocks[0] -= jump
    clocks[1] += 600
    assert appmod._report_retry_after(request()) == 0


def test_the_daily_cap_rolls_on_the_monotonic_clock(clocks, monkeypatch):
    monkeypatch.setenv("REPORT_LIMIT_DAILY", "3")
    monkeypatch.setenv("REPORT_LIMIT_PER_IP_DAILY", "1000")
    hosts = ["198.51.100.1", "198.51.100.2", "198.51.100.3"]
    assert [appmod._report_retry_after(request(h)) for h in hosts] == [0, 0, 0]
    clocks[0] += 86400 * 3
    clocks[1] += 60
    assert appmod._report_retry_after(request("198.51.100.4")) == 86400 - 60 + 1
    clocks[0] -= 86400 * 10
    clocks[1] += 86400 - 60
    assert appmod._report_retry_after(request("198.51.100.4")) == 1
    clocks[1] += 1
    assert appmod._report_retry_after(request("198.51.100.4")) == 0


def test_the_idle_sweep_keeps_a_client_idle_less_than_a_day_whatever_the_wall_clock_says(clocks):
    assert appmod._report_retry_after(request()) == 0
    clocks[0] += 86400 * 5
    clocks[1] += appmod.IDLE_SWEEP_EVERY_S
    assert appmod._report_retry_after(request("198.51.100.9")) == 0
    assert f"ip:{PEER}" in appmod._report_hits
    clocks[0] -= 86400 * 9
    clocks[1] += appmod.REPORT_PER_IP_KEEP_S
    assert appmod._report_retry_after(request("198.51.100.9")) == 0
    assert f"ip:{PEER}" not in appmod._report_hits


@pytest.mark.parametrize("jump", [-86400, 86400], ids=["back a day", "forward a day"])
def test_a_client_bucket_ignores_the_wall_clock(clocks, monkeypatch, jump):
    monkeypatch.setenv("RATE_LIMIT_CONTEXT", "2")
    assert appmod._rate_wait("/context", PEER) == 0
    assert appmod._rate_wait("/context", PEER) == 0
    clocks[0] += jump
    assert appmod._rate_wait("/context", PEER) == pytest.approx(30.0)
    clocks[1] += 30
    assert appmod._rate_wait("/context", PEER) == 0


def test_the_limits_run_on_the_monotonic_clock():
    assert appmod._clock is time.monotonic
