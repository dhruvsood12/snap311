"""serve.app reads SNAP311_ENV (default: the repo's .env) when it is imported. Point it at a file that does
not exist, and drop any Anthropic key from the shell, before any test imports serve.app, so the API under
test never loads a developer's secrets or spends their credit."""
import os

os.environ["SNAP311_ENV"] = "/nonexistent/snap311-tests-never-read-a-real.env"
os.environ.pop("ANTHROPIC_API_KEY", None)
