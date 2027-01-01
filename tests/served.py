"""Compare a running loopback site with this checkout's untouched release files."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from snapshot import BASE, verify


def check(port):
    def read(path):
        req = Request(f'http://127.0.0.1:{port}/' + path, headers={'Accept-Encoding': 'gzip'})
        with urlopen(req, timeout=35) as r:
            assert r.status == 200 and "connect-src 'self'" in r.headers['Content-Security-Policy']
            data = r.read()
            assert data, path
            return gzip.decompress(data) if r.headers.get('Content-Encoding') == 'gzip' else data

    def api(path):
        return json.loads(read('api/' + path))

    m = verify()
    status = api('status')
    if status['snapshot']['updated'] != m['updated'] or status['busy']:
        raise SystemExit('请先用一份刚解压的项目启动 --offline，保持随附结果不变。')
    assert status.get('settlement') is True
    assert read('api/settlement') == gzip.decompress((ROOT/'public'/'settlement.json.gz').read_bytes())
    assert api('settlement')['updated'] == m['updated']
    assert api('listed')['updated'] == m['listed']['updated']
    assert len(api('options')) == m['cryptoOptions']
    assert set(api('delivery')) == {'BTC', 'ETH'}

    def check_one(task):
        path, expected = task
        body = read(path)
        if body != expected:
            assert path.startswith('api/') and json.loads(body) == json.loads(expected), path
        return 1

    checked = 0
    with ThreadPoolExecutor(max_workers=4) as pool:
        for name in m['archives']:
            if name == 'reports.zip':
                continue
            tasks = []
            with ZipFile(BASE / name) as z:
                for key in z.namelist():
                    if key.startswith('current/') and key != 'current/status':
                        tasks.append(('api/' + key[8:], gzip.decompress(z.read(key))))
                    elif key.startswith('archive/'):
                        tasks.append(('api/' + key + '/' + m['asOf'], gzip.decompress(z.read(key))))
                    elif key.startswith('store/listed/') and key != 'store/listed/catalog.json.gz':
                        symbol = Path(key).name.removesuffix('.json.gz')
                        tasks.append(('api/chain/' + symbol, gzip.decompress(z.read(key))))
                    elif key.startswith('public/marks/'):
                        tasks.append((key[7:], z.read(key)))
            checked += sum(pool.map(check_one, tasks))
        ui = [(p.name, p.read_bytes()) for p in (ROOT / 'public').iterdir()
              if p.is_file() and not p.name.startswith('.')]
        ui += [('method.md', (ROOT / 'docs' / '评分方法.md').read_bytes()),
               ('verification.md', (ROOT / 'docs' / 'verification.md').read_bytes())]
        checked += sum(pool.map(check_one, ui))

    kr = json.loads((ROOT / 'symbols.json').read_bytes())['kr']
    series = sum(len(api('kr-series/' + symbol)['rows']) for symbol in kr)
    expected = sum(i.get('series', 0) for i in api('listed')['items'])
    assert series == expected
    for c in m['currencies']:
        data = api('joint/' + c)
        assert data['history'] and data['updated'] == m['updated']
        assert {p['meta']['asset'] for p in data['packs']} == set(data['history'])
    print('Checked', checked, 'resources,', series, 'Korean contracts, and joint histories for all currencies.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4399)
    check(parser.parse_args().port)
