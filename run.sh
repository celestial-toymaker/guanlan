#!/bin/sh
set -eu
case "$0" in */*) cd "${0%/*}" ;; esac
guanlan_hide_keys() {
  unset OPENAI_API_KEY DEEPSEEK_API_KEY GEMINI_API_KEY ANTHROPIC_API_KEY OPENROUTER_API_KEY GUANLAN_COMPAT_API_KEY
}
unset PYTHONPATH PYTHONHOME
export PYTHONUTF8=1 PYTHONNOUSERSITE=1
# Apple Silicon package includes a relocatable interpreter and native wheels.
if [ -x runtime/bin/python3.11 ] && (guanlan_hide_keys && [ "$(uname -s)" = Darwin ] && [ "$(uname -m)" = arm64 ]); then
  exec ./runtime/bin/python3.11 -s -B -u server.py "$@"
fi
(
guanlan_hide_keys
if [ ! -x .venv/bin/python3 ]; then
  interpreter=''
  for candidate in python3 python3.13 python3.12 python3.11 python3.14; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; sys.exit(not (3,11)<=sys.version_info[:2]<=(3,14))'; then
      interpreter=$candidate
      break
    fi
  done
  if [ -z "$interpreter" ]; then
    echo '请安装 Python 3.11 至 3.14。Apple Silicon 版已附带运行环境。'
    exit 1
  fi
  "$interpreter" -m venv .venv
fi
if ! .venv/bin/python3 -c 'import numpy, pandas, exchange_calendars, requests, QuantLib' >/dev/null 2>&1; then
  echo '首次启动，正在准备本机计算环境…'
  .venv/bin/python3 -m pip install --only-binary=:all: -r requirements.txt
fi
)
exec .venv/bin/python3 -B -u server.py "$@"
