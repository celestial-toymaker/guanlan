"""Append a relocatable CPython and the requirements wheels to a clean release.

Prepare with uv python install --no-bin 3.11 (UV_PYTHON_INSTALL_DIR=<work>/runtime)
and use that interpreter's pip install --only-binary=:all: --no-compile
--target <work>/site -r requirements.txt. Supply the work directory as argv[1].
Nothing from the development venv, home directory or download caches is copied.
"""
from pathlib import Path
import os
import shutil
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
BASE = ROOT / '观澜-本机版.zip'
DEST = ROOT / '观澜-Apple-Silicon.zip'


def package(work):
    interpreters = [p for p in (work/'runtime').glob('cpython-3.11.*-macos-aarch64-none') if not p.is_symlink()]
    if len(interpreters) != 1:
        raise ValueError('需要一套 Apple Silicon 版 CPython 3.11')
    python = interpreters[0]
    std = python/'lib/python3.11'
    wheels = work/'site'
    names = {d.name for d in wheels.iterdir() if d.is_dir()}
    assert {'numpy', 'pandas', 'exchange_calendars', 'requests', 'QuantLib', 'certifi'} <= names
    files = {'bin/python3.11': python/'bin/python3.11', 'BUILD': python/'BUILD'}
    for src, prefix in [(std, 'lib/python3.11/'), (wheels, 'lib/python3.11/site-packages/')]:
        for path in sorted(src.rglob('*')):
            rel = path.relative_to(src)
            if rel.parts[0] in {'site-packages', 'bin', 'ensurepip', 'idlelib', 'tkinter', 'turtledemo'}:
                continue
            if path.suffix in {'.pyc', '.pyo'} or any(p.startswith('.') or p == '__pycache__' for p in rel.parts):
                continue
            assert not path.is_symlink() and path.resolve().is_relative_to(src.resolve())
            if path.is_file():
                files[prefix+rel.as_posix()] = path
    with tempfile.TemporaryDirectory(dir=ROOT/'tests') as tmp:
        target = Path(tmp)/'mac.zip'
        shutil.copyfile(BASE, target)
        with zipfile.ZipFile(target, 'a', zipfile.ZIP_DEFLATED, compresslevel=5) as z:
            for rel, path in files.items():
                z.write(path, 'vista/runtime/'+rel)
        with zipfile.ZipFile(target) as z:
            assert not z.testzip()
            assert z.getinfo('vista/runtime/bin/python3.11').external_attr>>16 & 0o111
            assert 'vista/runtime/lib/python3.11/LICENSE.txt' in z.namelist()
        os.replace(target, DEST)
    print(DEST.name, python.name, len(files), 'runtime files', round(DEST.stat().st_size/1e6, 2), 'MB')


if __name__ == '__main__':
    package(Path(sys.argv[1]).resolve())
