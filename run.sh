#!/usr/bin/env bash
# Axiom Careers — one-command launch (macOS / Linux). Creates a local venv on first run.
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
if [ ! -d .venv ]; then
  echo "First run: creating virtualenv and installing dependencies…"
  "$PY" -m venv .venv
  .venv/bin/pip install --quiet --upgrade pip
  .venv/bin/pip install --quiet -r requirements.txt
fi
exec .venv/bin/python -m axiom "${@:-serve}"
