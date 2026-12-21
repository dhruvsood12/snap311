"""The committed option B ids file is reproduced byte for byte by eval/select_subset_b.py. The test reads
the dev ids file and the committed subset file, and no prediction file."""
import csv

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
