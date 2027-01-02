"""The committed option B ids file is reproduced byte for byte by eval/select_subset_b.py. The test reads
the dev ids file, the committed subset file and the val split, and no prediction file."""
import csv
import itertools

from eval import city_report_eval as E
from eval import select_subset_b as S


def test_selection_reproduces_the_committed_file_byte_for_byte():
    assert S.select() == S.TARGET.read_bytes()


def test_selection_shape():
    rows = list(csv.DictReader(S.select().decode("utf-8").splitlines()))
    assert len(rows) == 17 * S.PER_LABEL
    assert len({r["service_request_id"] for r in rows}) == len(rows)
    assert all(r["split"] == "val" for r in rows)
    assert all(rows[i]["label"] == rows[i % 17]["label"] for i in range(len(rows)))
    assert len({r["label"] for r in rows[:17]}) == 17


def test_the_labels_are_those_of_the_val_split_the_eval_reads():
    """The eval takes each label and path from the val split, never from the ids file."""
    chosen = list(csv.DictReader(S.select().decode("utf-8").splitlines()))
    evaluated = E.load_val_rows(S.TARGET)
    assert ([(r["id"], r["label"], r["path"]) for r in evaluated]
            == [(r["service_request_id"], r["label"], r["path"]) for r in chosen])


def test_the_rows_cover_every_pair_of_a_label_and_a_scenario():
    planned = E.plan(E.load_val_rows(S.TARGET), list(E.SCENARIOS), list(E.LANGUAGES))
    pairs = {(item["label"], item["city"]) for item in planned}
    assert pairs == set(itertools.product({item["label"] for item in planned}, E.SCENARIOS))
    assert (len(planned), len(pairs)) == (119, 85)
