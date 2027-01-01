@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "PYTHONNOUSERSITE=1"
set "PYTHONHOME="
set "PYTHONPATH="
setlocal
set "OPENAI_API_KEY="
set "DEEPSEEK_API_KEY="
set "GEMINI_API_KEY="
set "ANTHROPIC_API_KEY="
set "OPENROUTER_API_KEY="
set "GUANLAN_COMPAT_API_KEY="
if exist .venv\Scripts\python.exe goto ready
for %%v in (3.13 3.12 3.11 3.14) do (
  py -%%v -c "import venv" >nul 2>&1 && (
    py -%%v -m venv .venv
    if errorlevel 1 exit /b 1
    goto ready
  )
)
python -c "import venv, sys; sys.exit(not (3,11)<=sys.version_info[:2]<=(3,14))"
if errorlevel 1 (
  echo Please install Python 3.11-3.14.
  exit /b 1
)
python -m venv .venv
if errorlevel 1 exit /b 1
:ready
.venv\Scripts\python.exe -c "import requests, pandas, numpy, exchange_calendars, QuantLib" >nul 2>&1 || .venv\Scripts\python.exe -m pip install --only-binary=:all: -r requirements.txt
if errorlevel 1 exit /b 1
endlocal
.venv\Scripts\python.exe -B -u server.py %*
