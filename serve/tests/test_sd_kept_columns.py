"""San Diego's cached copy holds only the columns Fixline uses, never the text residents typed (#386)."""
import json
import os
import urllib.error
from datetime import datetime

import pytest

from serve import area_name
from serve.cities import sd
from serve.tests.test_context_v2 import absent, fresh_resolver
from serve.tests.test_sd_adapter import (LAST_MODIFIED, POINT, clock, fixed_now, full, ids, not_modified, patch_open,
                                         sd_offline)

__all__ = ["absent", "clock", "fixed_now", "fresh_resolver", "sd_offline"]

TYPED = b"call me at resident@example.com or 619-555-0100"
CITY_COLUMNS = ["service_request_id", "service_request_parent_id", "date_requested", "case_record_type", "service_name",
                "service_name_detail", "date_closed", "status", "lat", "lng", "street_address", "comm_plan_code",
                "comm_plan_name", "referred", "public_description"]
KEPT_COLUMNS = ["service_request_id", "date_requested", "service_name", "service_name_detail", "status", "lat", "lng",
                "comm_plan_name"]
ALL_IDS = ["4200003", "4200002", "4200001", "4200000"]


def city_file(rows=4, wide=()):
    """A made-up file with the city's columns and, in the last one, text like a resident's. A row in wide starts with
    that text too, one column too many."""
    lines = [",".join(CITY_COLUMNS)]
    for i in range(rows):
        row = [str(4_200_000 + i), "", f"2026-12-1{i % 7} 08:00:00", "Street", "Pothole", "", "", "New", "32.715700",
               "-117.161100", "100 Synthetic St", "28", "MIRA MESA", "", f'"{TYPED.decode()}, twice\nand a second line"']
        lines.append(",".join(([TYPED.decode()] if i in wide else []) + row))
    return ("\n".join(lines) + "\n").encode()


def holding_typed_text(folder):
    return [p.name for p in folder.rglob("*") if p.is_file() and TYPED in p.read_bytes()]


def kept_header(a):
    return a.csv_path.read_text(encoding="utf-8").splitlines()[0].split(",")


def an_earlier_version_kept(folder, body, meta=True):
    (folder / sd.CSV_NAME).write_bytes(body)
    if meta:
        (folder / sd.META_NAME).write_text(json.dumps({"etag": '"old"', "last_modified": LAST_MODIFIED, "rows": 4}))


def unreachable():
    return urllib.error.URLError("down")


def test_no_file_in_the_cache_folder_ever_holds_what_a_resident_typed(tmp_path, monkeypatch):
    seen = []

    def look():
        seen.append(holding_typed_text(tmp_path))

    response = full(city_file())
    response._on_read = look
    patch_open(monkeypatch, response)
    replace = os.replace

    def watched(*args, **kwargs):
        look()
        replace(*args, **kwargs)
        look()

    monkeypatch.setattr(sd.os, "replace", watched)
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    assert TYPED in city_file() and len(seen) >= 6
    assert seen == [[]] * len(seen)
    assert holding_typed_text(tmp_path) == []
    assert kept_header(a) == KEPT_COLUMNS
    assert ids(a) == ALL_IDS


def test_the_kept_columns_give_a_restart_the_same_index_and_the_same_area_names(tmp_path, monkeypatch):
    patch_open(monkeypatch, full(city_file()), unreachable())
    first, second = sd.SDAdapter(cache_dir=tmp_path), sd.SDAdapter(cache_dir=tmp_path)
    first.warm()
    with pytest.raises(RuntimeError):
        second.warm()
    assert second._index == first._index and second._rows == first._rows == 4
    assert second.context("pavement_defect", *POINT) == first.context("pavement_defect", *POINT)
    whole = tmp_path / "whole.txt"
    whole.write_bytes(city_file())
    assert area_name._read_sd(first.csv_path) == area_name._read_sd(whole) != {}


def test_a_row_of_the_wrong_width_is_not_kept(tmp_path, monkeypatch):
    patch_open(monkeypatch, full(city_file(rows=200, wide={7})))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    assert holding_typed_text(tmp_path) == []
    assert len(a.csv_path.read_text(encoding="utf-8").splitlines()) == 1 + 199


@pytest.mark.parametrize("meta", [True, False], ids=["with its etag", "without its etag"])
def test_a_full_copy_from_an_earlier_version_is_cut_down_when_the_city_cannot_be_reached(meta, tmp_path, monkeypatch):
    an_earlier_version_kept(tmp_path, city_file(), meta)
    morning = datetime(2026, 12, 17, 6, 0, 0, tzinfo=sd._tz()).timestamp()
    os.utime(tmp_path / sd.CSV_NAME, (morning, morning))
    patch_open(monkeypatch, unreachable())
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert holding_typed_text(tmp_path) == []
    assert kept_header(a) == KEPT_COLUMNS
    assert ids(a) == ALL_IDS
    assert a.csv_path.stat().st_mtime == morning
    assert a.context("pavement_defect", *POINT)["data_as_of"] == ("2026-12-17T02:00:00" if meta else "2026-12-17T06:00:00")


def test_a_cut_down_copy_keeps_its_etag_so_an_unchanged_file_is_not_downloaded_again(tmp_path, monkeypatch):
    an_earlier_version_kept(tmp_path, city_file())
    seen = []
    patch_open(monkeypatch, not_modified(), not_modified(), seen=seen)
    sd.SDAdapter(cache_dir=tmp_path).warm()
    sd.SDAdapter(cache_dir=tmp_path).warm()
    assert [req.get_header("If-none-match") for req, _ in seen] == ['"old"', '"old"']
    assert holding_typed_text(tmp_path) == []


def test_a_full_copy_that_cannot_be_cut_down_is_removed_with_its_etag(tmp_path, monkeypatch, caplog):
    an_earlier_version_kept(tmp_path, city_file())
    patch_open(monkeypatch, unreachable())

    def full_disk(*args, **kwargs):
        raise OSError("no space left at " + str(tmp_path))

    monkeypatch.setattr(sd.os, "replace", full_disk)
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert [p.name for p in tmp_path.iterdir() if p.name != sd.LOCK_NAME] == []
    assert ids(a) == ALL_IDS
    assert "sd could not cut an earlier version's full copy down (OSError); removed it and its ETag" in caplog.messages
    assert str(tmp_path) not in caplog.text


def test_a_full_copy_that_does_not_fit_the_pack_is_cut_down_too(tmp_path, monkeypatch):
    an_earlier_version_kept(tmp_path, city_file().replace(b"date_requested", b"requested_on", 1))
    patch_open(monkeypatch, unreachable())
    a = sd.SDAdapter(cache_dir=tmp_path)
    with pytest.raises(RuntimeError):
        a.warm()
    assert holding_typed_text(tmp_path) == []
    assert kept_header(a) == [c for c in KEPT_COLUMNS if c != "date_requested"]


def test_the_first_start_removes_an_earlier_versions_part_file_whatever_its_age(tmp_path, monkeypatch):
    left, running = tmp_path / "sd.abcd1234.part", tmp_path / "sd.abcd1234.kept.part"
    left.write_bytes(city_file())
    running.write_bytes(b"another process is writing this")
    monkeypatch.setattr(sd, "_CFG", None)
    with pytest.raises(RuntimeError):
        sd.SDAdapter(cache_dir=tmp_path).warm()
    assert not left.exists() and running.exists()


def test_a_start_without_the_boundary_file_clears_the_typed_text_too_and_asks_nobody(absent, tmp_path, monkeypatch):
    import serve.app as appmod
    import serve.cities as cities

    an_earlier_version_kept(tmp_path, city_file())
    (tmp_path / "sd.abcd1234.part").write_bytes(city_file())
    asked = []
    patch_open(monkeypatch, seen=asked)
    a = sd.SDAdapter(cache_dir=tmp_path)
    monkeypatch.setattr(cities, "ADAPTERS", {"sd": a})
    appmod._warm_city_cache()
    assert holding_typed_text(tmp_path) == [] and asked == []
    assert kept_header(a) == KEPT_COLUMNS


def test_a_download_without_a_column_the_pack_names_is_still_refused(tmp_path, monkeypatch):
    patch_open(monkeypatch, full(city_file()), full(city_file().replace(b"street_address", b"street", 1), '"new"'))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    with pytest.raises(RuntimeError, match="_Schema"):
        a.warm()


def test_a_refused_download_leaves_the_kept_copy_and_no_typed_text(tmp_path, monkeypatch):
    patch_open(monkeypatch, full(city_file()), full(city_file(rows=1), '"small"'), full(city_file()[:-9], '"cut"'))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    kept = a.csv_path.read_bytes()
    for _ in range(2):
        with pytest.raises(RuntimeError):
            a.warm()
        assert a.csv_path.read_bytes() == kept
        assert holding_typed_text(tmp_path) == []


def test_a_publication_is_told_apart_by_the_downloaded_bytes_not_by_the_kept_ones(tmp_path, monkeypatch, clock):
    small = city_file(rows=1)
    other = small.replace(b"second line", b"another line")
    patch_open(monkeypatch, full(city_file()), full(small), full(small), full(other))
    a = sd.SDAdapter(cache_dir=tmp_path)
    a.warm()
    for _ in range(2):
        with pytest.raises(RuntimeError):
            a.warm()
        clock.t += sd.MIN_PUBLICATION_GAP_S
    a.warm()
    assert ids(a) == ["4200000"]
