#!/bin/sh
set -eu
cd "$(dirname "$0")"
for file in public/*.js; do node --check "$file"; done
if [ -f snapshot/manifest.json ]; then
  .venv/bin/python3 -B snapshot.py --install
fi
node tests/adjustment.mjs
.venv/bin/python3 -B tests/refresh.py
.venv/bin/python3 fund_data.py --check
.venv/bin/python3 -B -u tests/listed.py
.venv/bin/python3 -B -u tests/gpt.py
.venv/bin/python3 -B -u tests/providers.py
if [ -f snapshot/manifest.json ] && [ ! -f store/raw/SPY.json ]; then
  .venv/bin/python3 -B -u tests/published.py
else
  .venv/bin/python3 -B -u tests/validate.py
  .venv/bin/python3 -B -u tests/score.py
fi
