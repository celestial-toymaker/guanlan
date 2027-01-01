"""Build a release of the processed results only, from a reviewed portable archive."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import sqlite3
import tempfile
from datetime import datetime
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
CCY = ('USD', 'CNY', 'EUR', 'HKD', 'JPY', 'KRW')
REPORTS = ('全部评分明细.csv', '期权收益试算.csv', '股票与ETF期权试算.csv',
           '证券期权覆盖.csv', '资产说明与评估.csv', '逐期检验.csv')
# No settings, run logs, raw downloads, personal imports or unallocated SQLite pages.
TABLES = ('annual_filings', 'asia_facts', 'asia_lots', 'companies', 'delivery',
          'environment', 'fundamentals', 'funds', 'options', 'products')


def export(package, output):
    output.mkdir(parents=True, exist_ok=True)
    if list(output.iterdir()):
        raise ValueError('请使用空目录，避免混用不同批次的结果。')
    with tempfile.TemporaryDirectory() as folder, ZipFile(package) as z:
        def source(name):
            return z.read('vista/' + name)
        groups = json.loads(source('symbols.json'))
        symbols = {s for seq in groups.values() for s in seq}
        if groups != json.loads((ROOT / 'symbols.json').read_bytes()):
            raise ValueError('资产清单与当前程序不符')
        dbfile = Path(folder) / 'market.sqlite3'
        dbfile.write_bytes(source('store/market.sqlite3'))
        db = sqlite3.connect(dbfile)
        try:
            def read(key):
                return db.execute('SELECT payload FROM current WHERE key=?', (key,)).fetchone()[0]
            status = json.loads(gzip.decompress(read('status')))
            day = status['asOf']
            row = db.execute("SELECT payload FROM current WHERE key='settlement'").fetchone()
            ledger = row[0] if row else source('public/settlement.json.gz')
            tape = json.loads(gzip.decompress(ledger))
            if (tape['asOf'] != day or tape['updated'] != status['updated']
                    or set(tape['symbols']) != symbols or set(tape['baskets']) != set(CCY)):
                raise ValueError('分配记录或汇率和行情批次不符')
            stamp = datetime.fromisoformat(status['updated']).timetuple()[:6]
            manifest = {'format': 1, 'asOf': day, 'updated': status['updated'],
                        'version': status['version'], 'assets': len(symbols),
                        'currencies': list(CCY), 'archives': {}, 'reports': {}}

            (output / 'settlement.json.gz').write_bytes(ledger)
            manifest['settlement'] = {'bytes': len(ledger), 'sha256': hashlib.sha256(ledger).hexdigest(),
                                      'events': tape['coverage']['events']}

            def write(name, records, compress=False):
                path = output / name
                with ZipFile(path, 'w') as target:
                    for key, value in records:
                        info = ZipInfo(key, date_time=stamp)
                        info.external_attr = 0o100644 << 16
                        target.writestr(info, value, ZIP_DEFLATED if compress else ZIP_STORED,
                                        compresslevel=7 if compress else None)
                manifest['archives'][name] = {
                    'bytes': path.stat().st_size,
                    'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                }
                print(name, path.stat().st_size, flush=True)

            for c in CCY:
                model = json.loads(gzip.decompress(read(c)))
                assert model['asOf'] == day and model['updated'] == status['updated']
                assert {x['symbol'] for x in model['assets']} == symbols
                keys = [c, c + '/matrix'] + [c + '/' + s for s in sorted(symbols | set(model['extra']))]
                ranks = db.execute('SELECT ranks FROM archive WHERE day=? AND currency=?', (day, c)).fetchone()[0]
                records = [('current/' + k, read(k)) for k in keys]
                records.append(('archive/' + c, ranks))
                write(f'market-{c}.zip', records)
            extra = [('current/' + k, read(k)) for k in ('status', 'holdings')]
        finally:
            db.close()

        for s in sorted(symbols):
            key = f'public/marks/{s}.png'
            extra.append((key, source(key)))
        for name in TABLES:
            key = f'store/{name}.json'
            extra.append((key, source(key)))
        # Short rate corroboration for local single-contract repricing when the
        # stock exchange and interest-rate market observe different holidays.
        for c in ('USD', 'HKD', 'KRW'):
            key = f'store/raw/RATE_{c}.json'
            raw = json.loads(source(key))
            series = {'symbol': raw['symbol'], 'source': raw['source'], 'rows': raw['rows'][-45:]}
            extra.append((f'store/rate-reference/{c}.json', json.dumps(series).encode()))
        extra.append(('store/kr-series.json.gz', source('store/kr-series.json.gz')))
        extra.append(('store/listed/catalog.json.gz', source('store/listed/catalog.json.gz')))
        catalog = json.loads(gzip.decompress(extra[-1][1]))
        items = catalog['items']
        manifest['listed'] = {'updated': catalog['updated'], 'symbols': sum(bool(i['count']) for i in items),
                              'contracts': sum(i['count'] for i in items),
                              'models': sum(i['models'] for i in items)}
        manifest['cryptoOptions'] = len(json.loads(source('store/options.json')))
        write('support.zip', extra, True)
        batch, size, i = [], 0, 1
        for item in sorted(items, key=lambda r: r['asset']):
            if not item['count']:
                continue
            symbol = item['asset']
            assert item['market'] in {'US', 'HK'} and symbol in symbols - set(groups['kr'])
            name = 'store/listed/' + symbol + '.json.gz'
            body = source(name)
            pack = json.loads(gzip.decompress(body))
            assert not pack['meta'].get('imported') and pack['meta']['asset'] == symbol
            assert len(pack['rows']) == item['count']
            if size + len(body) > 6000000 and batch:
                write(f'options-{i:02}.zip', batch)
                i += 1
                size, batch = 0, []
            batch.append((name, body))
            size += len(body)
        if batch:
            write(f'options-{i:02}.zip', batch)
        for name in REPORTS:
            with z.open('vista/' + name) as f:
                rows = csv.reader(io.TextIOWrapper(f, encoding='utf-8-sig', newline=''))
                width = len(next(rows))
                n = 0
                for row in rows:
                    assert len(row) == width
                    n += 1
                manifest['reports'][name] = n
        write('reports.zip', ((name, source(name)) for name in REPORTS), True)
        (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    export(args.archive, args.output)
