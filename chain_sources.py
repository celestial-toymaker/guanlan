"""Public listed option quotations. Keep raw responses private to this machine."""
import datetime as dt
import gzip
import json
import os
import time
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / 'store' / 'chain-work'
UNIVERSE = json.loads((ROOT / 'symbols.json').read_text('utf-8'))
US_EQUITIES = UNIVERSE['us'] + UNIVERSE['reit'][5:]
US_FUNDS = UNIVERSE['fund'] + UNIVERSE['bond'] + UNIVERSE['commodity'] + UNIVERSE['reit'][:5]
US = US_EQUITIES + US_FUNDS
HK, KR = UNIVERSE['hk'], UNIVERSE['kr']
HEADERS = {'Accept': 'application/json,text/plain,*/*', 'User-Agent': 'Mozilla/5.0'}
UTC = dt.timezone.utc


def now():
    return dt.datetime.now(UTC)


def write_file(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f'.{path.name}.{os.getpid()}.tmp')
    tmp.write_bytes(content)
    tmp.replace(path)


def nasdaq(security, max_age=6*3600):
    if security not in US:
        raise ValueError('未收录的证券')
    path = CACHE / 'us' / f'{security}.json.gz'
    if path.exists() and time.time() - path.stat().st_mtime < max_age:
        return json.loads(gzip.decompress(path.read_bytes()))
    day = now().astimezone(ZoneInfo('America/New_York')).date()
    query = {'assetclass': 'etf' if security in US_FUNDS else 'stocks',
             'fromdate': day.isoformat(), 'todate': (day + dt.timedelta(days=185)).isoformat(),
             'limit': 10000}
    symbol = security.replace('-', '.')
    # Empty long-range responses also occur for active symbols. Recheck shorter
    # ranges rather than inferring a delisting from an empty page.
    url = f'https://api.nasdaq.com/api/quote/{symbol}'
    for i, params in enumerate([query, {**query, 'todate': (day+dt.timedelta(days=122)).isoformat(), 'limit': 5000},
                                {'assetclass': query['assetclass']}]):
        if i:
            time.sleep(.6)
        response = requests.get(url+'/option-chain', headers=HEADERS, params=params, timeout=(6, 22))
        response.raise_for_status()
        j = response.json()
        data = j.get('data') or {}
        if j.get('status', {}).get('rCode') != 200 or not data.get('table'):
            raise ValueError(str(j.get('status'))[:240])
        if data['table']['rows']:
            break
    raw = {'source': response.url, 'fetched': now().isoformat(timespec='seconds'),
           'lastTrade': data['lastTrade'], 'rows': data['table']['rows'] or [],
           'count': int(data['totalRecord'])}
    if raw['rows'] and (not raw['lastTrade'] or 'AS OF )' in raw['lastTrade']):
        info = requests.get(url+'/info', headers=HEADERS, params={'assetclass': query['assetclass']}, timeout=(6, 18))
        info.raise_for_status()
        snap = info.json()['data']
        if snap['symbol'] != symbol:
            raise ValueError('未核实标的代码')
        raw.update(underlying=snap['primaryData'], underlyingUrl=info.url)
    if len(raw['rows']) != raw['count']:
        raise ValueError(f"期权链不完整 {len(raw['rows'])}/{raw['count']}")
    write_file(path, gzip.compress(json.dumps(raw, separators=(',', ':')).encode(), compresslevel=4))
    return raw


def fetch_us(symbols=US, max_age=6*3600):
    errors = 0
    for i, symbol in enumerate(symbols):
        path = CACHE / 'us' / f'{symbol}.json.gz'
        if not path.exists() or time.time() - path.stat().st_mtime >= max_age:
            time.sleep(0.6)
        try:
            data = nasdaq(symbol, max_age)
            print(i+1, symbol, data['count'], data['lastTrade'], flush=True)
            errors = 0
            yield symbol, data
        except (requests.RequestException, ValueError, KeyError, OSError, TypeError) as exc:
            print(i+1, symbol, type(exc).__name__, str(exc)[:220], flush=True)
            errors += 1
            if getattr(getattr(exc, 'response', None), 'status_code', None) in (403, 429) or errors >= 6:
                break


if __name__ == '__main__':
    for _ in fetch_us():
        pass
