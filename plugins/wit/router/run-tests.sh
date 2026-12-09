#!/bin/bash
# The router hook's tests: fails if any test fails or branch coverage of route-prompt.py drops below 100%.
# Uses a throwaway virtualenv under $TMPDIR-independent .venv (git-ignored), created on first run.
cd "$(dirname "$0")" || exit 1
command -v python3 >/dev/null || { echo "test:router needs python3" >&2; exit 1; }
[ -x .venv/bin/python ] || { python3 -m venv .venv && .venv/bin/pip install -q pytest coverage; } || exit 1
.venv/bin/python -m coverage run --branch --include="$(pwd)/route-prompt.py" \
  -m pytest -q -p no:cacheprovider tests "$@" || exit 1
.venv/bin/python -m coverage report -m --fail-under=100
