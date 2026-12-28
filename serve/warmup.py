"""The stop signal of the startup warm-up (issue #369).

serve/app.py warms the city caches on a thread of its own, and a city's warm-up can start threads too. A thread that is
still running while Python shuts down can end the process with an abort, which is the likely cause of #369, not a proven
one. So when the server stops, serve/app.py sets stop, and every part of the warm-up looks at it between two pieces of
work: _warm_city_cache between cities, serve/citydata.py and serve/cities/la.py between labels. Every start of the app makes a new signal, and
each part takes it once, when it begins, so a warm-up that was told to stop never goes on because the app started again.
Nothing sets it outside the app, so the command lines of the city modules never see a stop."""
import threading

stop = threading.Event()
