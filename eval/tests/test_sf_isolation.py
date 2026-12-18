"""Every eval test gets sf_isolated (serve/tests/sf_isolation.py) from eval/tests/conftest.py, as every serve test
does from serve/tests/conftest.py. This file does not import it, so it fails if that registration goes."""


def test_an_eval_test_that_does_not_import_sf_isolated_still_gets_it(request):
    assert "sf_isolated" in request.fixturenames
