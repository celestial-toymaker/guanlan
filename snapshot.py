"""Verify and install the read-only release results. No data fetch or re-scoring."""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
BASE = ROOT / 'snapshot'
CURRENCIES = {'CNY', 'EUR', 'HKD', 'JPY', 'KRW', 'USD'}
TABLES = {'annual_filings', 'asia_facts', 'asia_lots', 'companies', 'delivery',
          'environment', 'fundamentals', 'funds', 'options', 'products'}


def require(condition, message):
    if not condition:
        raise ValueError('随附数据校验未通过。' + message)


def income_path(base):
    local = base / 'settlement.json.gz'
    return local if local.is_file() else base.parent / 'public' / 'settlement.json.gz'


def verify(base=BASE, *, reports=True):
    manifest = json.loads((base / 'manifest.json').read_bytes())
    require(manifest['format'] == 1 and set(manifest['currencies']) == CURRENCIES, '版本或币种不匹配。')
    names = set(manifest['archives'])
    required = {'market-' + c + '.zip' for c in CURRENCIES} | {'support.zip', 'reports.zip'}
    require(required < names and all(re.fullmatch(r'options-\d{2}\.zip', n) for n in names - required),
            '文件清单不完整。')
    for name, expected in manifest['archives'].items():
        if name == 'reports.zip' and not reports:
            continue
        path = base / name
        require(path.is_file() and path.stat().st_size == expected['bytes'], name + ' 缺失或长度不对。')
        with path.open('rb') as f:
            require(hashlib.file_digest(f, 'sha256').hexdigest() == expected['sha256'], name + ' 内容损坏。')
    if 'settlement' in manifest:
        info = manifest['settlement']
        path = income_path(base)
        require(path.is_file() and path.stat().st_size == info['bytes'], '分红与汇率文件缺失或长度不对。')
        with path.open('rb') as f:
            require(hashlib.file_digest(f, 'sha256').hexdigest() == info['sha256'], '分红与汇率内容损坏。')
        tape = unpack(path.read_bytes())
        require(tape['format'] == 1 and tape['asOf'] == manifest['asOf'] and
                tape['updated'] == manifest['updated'] and set(tape['baskets']) == CURRENCIES
                and len(tape['symbols']) == manifest['assets'] and
                tape['coverage']['events'] == info['events'], '分红与行情批次不一致。')
    return manifest


def unpack(blob):
    return json.loads(gzip.decompress(blob))


def publish_local(root, name, body):
    """Only install a missing file in one of the allowlisted release locations."""
    file = root / name
    require(file.resolve().is_relative_to(root.resolve()), '文件位置异常。')
    file.parent.mkdir(parents=True, exist_ok=True)
    if file.exists():
        return
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as f:
        tmp = Path(f.name)
        f.write(body)
    try:
        os.replace(tmp, file)
    finally:
        tmp.unlink(missing_ok=True)


def install(db, root=ROOT, base=BASE):
    """Called with the application's initialized database. Existing local results win."""
    if db.execute("SELECT 1 FROM current WHERE key='status'").fetchone():
        return False
    if not (base / 'manifest.json').exists():
        if base.exists():
            raise ValueError('缺少 snapshot/manifest.json，请重新下载完整的观澜。')
        return False
    manifest = verify(base, reports=False)
    groups = json.loads((root / 'symbols.json').read_bytes())
    symbols = {s for seq in groups.values() for s in seq}
    require(len(symbols) == manifest['assets'], '资产清单与结果不匹配。')
    day = manifest['asOf']
    with ZipFile(base / 'support.zip') as z:
        catalog = unpack(z.read('store/listed/catalog.json.gz'))['items']
        quoted = {r['asset'] for r in catalog if r['count']}
        require(len(quoted) == manifest['listed']['symbols'] and quoted <= symbols - set(groups['kr']),
                '期权标的不匹配。')
        require(sum(t['count'] for t in catalog) == manifest['listed']['contracts'] and
                sum(t['models'] for t in catalog) == manifest['listed']['models'], '期权数量不匹配。')
        data = unpack(z.read('current/status'))
        require(data['asOf'] == day and data['updated'] == manifest['updated']
                and data['version'] == manifest['version'], '行情日期不匹配。')
        require(len(json.loads(z.read('store/options.json'))) == manifest['cryptoOptions'], '数字货币期权不完整。')
    expected_files = {'public/marks/' + s + '.png' for s in symbols}
    expected_files |= {'store/listed/' + s + '.json.gz' for s in quoted}
    expected_files |= {'store/' + name + '.json' for name in TABLES}
    expected_files |= {'store/rate-reference/' + c + '.json' for c in ('USD', 'HKD', 'KRW')}
    expected_files |= {'store/kr-series.json.gz', 'store/listed/catalog.json.gz'}
    expected_keys = {'holdings', 'status'}
    for c in CURRENCIES:
        with ZipFile(base / f'market-{c}.zip') as z:
            data = unpack(z.read('current/' + c))
            require(data['currency'] == c and data['updated'] == manifest['updated']
                    and data['asOf'] == day and {x['symbol'] for x in data['assets']} == symbols,
                    c + ' 的排行与数据日期不一致。')
            expected_keys.add(c)
            expected_keys |= {c + '/' + s for s in symbols | {'matrix'} | set(data['extra'])}
    expected_archive = {'archive/' + c for c in CURRENCIES}
    with db:
        db.execute('BEGIN IMMEDIATE')
        if db.execute("SELECT 1 FROM current WHERE key='status'").fetchone():
            return False
        for path in manifest['archives']:
            if path == 'reports.zip':
                continue
            with ZipFile(base / path) as z:
                for entry in z.infolist():
                    name = entry.filename
                    require(entry.file_size <= 16 * 1024 * 1024, '单条结果过大。')
                    if name in expected_files:
                        publish_local(root, name, z.read(entry))
                        expected_files.remove(name)
                    elif name in expected_archive:
                        db.execute('INSERT OR IGNORE INTO archive VALUES (?,?,?)', (day, name[8:], z.read(entry)))
                        expected_archive.remove(name)
                    else:
                        prefix, _, key = name.partition('/')
                        require(prefix == 'current' and key in expected_keys, '存在重复或未知项目。')
                        db.execute('INSERT OR REPLACE INTO current VALUES (?,?)', (key, z.read(entry)))
                        expected_keys.remove(key)
        require(not (expected_keys or expected_archive or expected_files), '部分结果缺失。')
        if 'settlement' in manifest:
            db.execute("INSERT OR REPLACE INTO current VALUES ('settlement', ?)", (income_path(base).read_bytes(),))
    return True


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--install', action='store_true', help='首次启动前准备本机副本，保留已有记录')
    options = parser.parse_args()
    m = verify()
    print('随附文件校验通过', m['asOf'], m['assets'], '项资产，', m['listed']['contracts'], '份证券期权')
    if options.install:
        from build import init, open_db
        from contextlib import closing
        init()
        with closing(open_db()) as db:
            print('已载入随附结果。' if install(db) else '已保留本机结果。')
