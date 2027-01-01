"""Offline verification of the published, precomputed results on a fresh checkout."""
from contextlib import closing
import csv
import gzip
import io
import json
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import build
from snapshot import BASE, install, verify
import score
import validate


def archived_results():
    m = verify()
    with ZipFile(BASE / 'reports.zip') as z:
        assert set(z.namelist()) == set(m['reports'])
        for filename, expected in m['reports'].items():
            with z.open(filename) as f:
                reader = csv.reader(io.TextIOWrapper(f, encoding='utf-8-sig', newline=''))
                width = len(next(reader))
                total = 0
                for row in reader:
                    assert len(row) == width
                    total += 1
                assert total == expected
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        shutil.copy2(ROOT / 'symbols.json', root)
        with closing(sqlite3.connect(':memory:')) as db:
            db.execute('CREATE TABLE current (key TEXT PRIMARY KEY,payload BLOB NOT NULL)')
            db.execute('CREATE TABLE archive (day TEXT,currency TEXT,ranks BLOB NOT NULL, PRIMARY KEY(day,currency))')
            assert install(db, root)
            for c in m['currencies']:
                payload = db.execute('SELECT payload FROM current WHERE key=?', (c,)).fetchone()[0]
                data = json.loads(gzip.decompress(payload))
                assert data['updated'] == m['updated'] and len(data['assets']) == m['assets']
            assert not list((root / 'store' / 'listed').glob('*.KS.json.gz'))
            assert not (root / 'store' / 'settings.json').exists()
            assert not (root / 'store' / 'raw').exists()
            # A second startup must leave a local update and user choices untouched.
            db.execute("UPDATE current SET payload=? WHERE key='status'", (b'newer',))
            local = root / 'store' / 'options.json'
            local.write_text('[]', encoding='utf-8')
            assert not install(db, root)
            assert db.execute("SELECT payload FROM current WHERE key='status'").fetchone()[0] == b'newer'
            assert local.read_text(encoding='utf-8') == '[]'
        # A damaged file must be rejected before writing any data.
        wrong = root / 'corrupt'
        wrong.mkdir()
        manifest = json.loads((BASE / 'manifest.json').read_bytes())
        name = next(iter(manifest['archives']))
        (wrong / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
        (wrong / name).write_bytes(b'0' * manifest['archives'][name]['bytes'])
        try:
            verify(wrong)
        except ValueError as exc:
            assert '内容损坏' in str(exc)
        else:
            raise AssertionError('unexpected acceptance of corrupt snapshot')
    print('Snapshot hashes, all six CSV reports, clean install, local precedence and corrupted archive checks passed')


if __name__ == '__main__':
    archived_results()
    validate.check_all()
    validate.check_devices()
    validate.check_option_failure()
    score.simple()
    score.snapshot()
    validate.serve_checks()
