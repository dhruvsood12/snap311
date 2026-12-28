"""The stop signal of the startup warm-up, and its silence after the stop (issue #369).

serve/app.py warms the city caches on a thread of its own, and a city's warm-up can start threads too. A thread that is
still running while Python shuts down can end the process with an abort, which is the likely cause of #369, not a proven
one. So when the server stops, serve/app.py sets stop, and every part of the warm-up looks at it between two pieces of
work: _warm_city_cache between cities, serve/citydata.py and serve/cities/la.py between labels. Every start of the app
makes a new signal, and each part takes it once, when it begins, so a warm-up that was told to stop never goes on
because the app started again. Nothing sets it outside the app, so the command lines of the city modules never see a
stop.

A part that waits for a city that doesn't answer is left behind. A thread that writes to the log while Python shuts down
is the best-known way to an abort, so from the stop on such a thread writes nothing, whatever its city still answers:
its log lines are dropped (LOGGERS, attach) and an error nobody caught leaves no traceback (part)."""
import logging
import threading

LOGGERS = ("snap311", "serve.cities.sd")
stop = threading.Event()
_here = threading.local()


def part(work):
    """work as a part of the warm-up, for a thread to run. After the stop the thread writes nothing any more."""
    signal = stop

    def run():
        _here.stop = signal
        try:
            work()
        except Exception:
            if not signal.is_set():
                raise
        finally:
            _here.stop = None

    return run


def _heard(record) -> bool:
    signal = getattr(_here, "stop", None)
    return signal is None or not signal.is_set()


def attach():
    """Makes the loggers the warm-up writes to drop what a part of it says after the stop."""
    for name in LOGGERS:
        logging.getLogger(name).addFilter(_heard)
