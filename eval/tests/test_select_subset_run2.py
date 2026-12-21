import csv
import io
from collections import Counter

from eval import select_subset_b as B
from eval import select_subset_run2 as S


def _ids(path):
    with open(path, newline="", encoding="utf-8") as f:
        return [r["service_request_id"] for r in csv.DictReader(f)]


def test_the_committed_run2_subset_is_what_the_script_selects():
    assert S.select() == S.TARGET.read_bytes()
    assert S.select() == S.select()


def test_run2_is_disjoint_from_run1_and_inside_the_dev_ids():
    run2, run1, dev = _ids(S.TARGET), _ids(S.EXCLUDE), _ids(S.SOURCE)
    assert S.EXCLUDE == B.TARGET and S.SOURCE == B.SOURCE
    assert len(run1) == 119 and len(dev) == 340
    assert not set(run2) & set(run1)
    assert set(run2) <= set(dev)
    assert len(set(run2)) == len(run2)


def test_run2_shape_is_seven_val_rows_per_label_in_round_robin_order():
    rows = list(csv.DictReader(io.StringIO(S.TARGET.read_bytes().decode("utf-8"), newline="")))
    labels = sorted({r["label"] for r in rows})
    assert len(rows) == 119 and len(labels) == 17
    assert set(Counter(r["label"] for r in rows).values()) == {S.PER_LABEL}
    assert all(r["split"] == "val" for r in rows)
    assert [r["label"] for r in rows] == [labels[i % 17] for i in range(len(rows))]
    assert list(rows[0]) == S.FIELDS


def test_a_short_label_gives_what_is_left(tmp_path):
    source, exclude = tmp_path / "dev.csv", tmp_path / "used.csv"
    head = "service_request_id,label,path,split\n"
    source.write_text(head + "".join(f"{i},a,p{i},val\n" for i in range(9)) + "".join(f"{i},b,p{i},val\n" for i in range(20, 30)),
                      encoding="utf-8")
    exclude.write_text(head + "".join(f"{i},a,p{i},val\n" for i in range(5)), encoding="utf-8")
    rows = list(csv.DictReader(io.StringIO(S.select(source, exclude).decode("utf-8"), newline="")))
    assert Counter(r["label"] for r in rows) == {"a": 4, "b": 7}
    assert not {r["service_request_id"] for r in rows} & {str(i) for i in range(5)}


def test_the_seed_is_the_one_fixed_in_decisions():
    text = (S.ROOT / "docs" / "DECISIONS.md").read_text(encoding="utf-8")
    assert f"random.Random({S.SEED})" in text
