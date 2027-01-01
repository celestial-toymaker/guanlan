"""HKEX Stock Options Search. Only download the exchange's public CSV exports."""
import csv
import datetime as dt
import gzip
from html.parser import HTMLParser
import json
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from threading import local, Event

import requests

from chain_sources import CACHE, HEADERS, HK, now, write_file

SPECS = 'https://www.hkex.com.hk/Products/Listed-Derivatives/Single-Stock/Stock-Options?sc_lang=en'
SORC = 'https://www.hkex.com.hk/eng/sorc/options/'
SEARCH = SORC + 'stock_options_search.aspx'
DETAIL = SORC + 'stock_options_detail.aspx'
ZONE = ZoneInfo('Asia/Hong_Kong')


class Tables(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.rows, self.options, self.fields = [], [], {}
        self.row = self.field = None
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag == 'tr':
            self.row = []
            self.oid = None
        if tag in ('th', 'td') and self.row is not None:
            self.row.append('')
        if tag == 'a' and self.row is not None:
            query = parse_qs(urlsplit(attr.get('href') or '').query)
            if query.get('oID'):
                self.oid = query['oID'][0]
        if tag == 'option':
            self.options.append(attr.get('value'))
        if tag == 'div':
            self.field = attr.get('id')

    def handle_endtag(self, tag):
        if tag == 'tr' and self.row:
            self.rows.append((self.row, self.oid))
            self.row = None
        if tag == 'div':
            self.field = None

    def handle_data(self, data):
        if self.row:
            self.row[-1] += data.strip()
        if self.field:
            self.fields[self.field] = data.strip()


def specifications():
    page = requests.get(SPECS, headers=HEADERS, timeout=(7, 18))
    page.raise_for_status()
    spec = {}
    for row, _ in Tables(page.content.decode('utf-8', 'replace')).rows:
        if len(row) >= 8 and row[1].isdigit() and row[4].replace(',', '').isdigit():
            symbol = row[1].zfill(4) + '.HK'
            if symbol in HK and row[7] in ('1', '2', '3'):
                spec[symbol] = {'root': row[3], 'size': int(row[4].replace(',', '')), 'tier': int(row[7])}
    if not spec:
        raise ValueError('未取得港交所合约单位')
    return spec


connections = local()


def connection():
    if not hasattr(connections,'session'):
        connections.session = requests.Session()
    return connections.session


def search(symbol, action, **params):
    body = dict(action='ajax', type=action, otype='ucode', code=symbol[:-3].zfill(5), wtype='All',
                mdate='All', moneyness1=-8, moneyness2=8, premium1=0, premium2=11,
                ordering='ucode_asc', page=1)
    body.update(params)
    time.sleep(.5)
    res = connection().post(SEARCH, data=body, headers=HEADERS, timeout=(6, 16))
    res.raise_for_status()
    return Tables(res.content.decode('utf-8', 'replace'))


def quote(symbol, oid, strike, expiry, side, spec):
    time.sleep(.5)
    params = dict(action='csv', type='all', oID=oid, ucode=symbol[:-3].zfill(5))
    res = connection().get(DETAIL, params=params, headers=HEADERS, timeout=(6, 16))
    res.raise_for_status()
    data = {line[0].strip(): line[1].strip() for line in
            csv.reader(res.content.decode('utf-8-sig').splitlines()) if len(line) == 2}
    if (data['Currency'] != 'HKD' or int(data['Contract Size (Shares)']) != spec['size']
            or float(data['Strike']) != strike or data['Call / Put'] != side
            or data['Expiry (D/M/Y)'] != expiry.strftime('%d/%m/%Y')):
        raise ValueError('港交所合约标识或单位不符')
    return {'oid': oid, 'url': res.url, 'fields': data}


def closest_expiries(dates, day):
    candidates = sorted(d for d in set(dates) if 10 <= (d-day).days <= 185)
    selected = []
    for days in [30, 60, 90]:
        if not candidates:
            break
        item = min(candidates, key=lambda d: abs((d-day).days-days))
        candidates.remove(item)
        selected.append(item)
    return sorted(selected)


def widen_sparse(symbol, raw, stop=None):
    """If the near strikes lack a bid, check other active strikes and terms.
    Keep the original board if the supplementary lookup fails or dates change.
    """
    if raw.get('extended'):
        return raw
    def book(item):
        try:
            d=item['fields']
            return 0<float(d['Bid'])<=float(d['Ask'])
        except (ValueError, KeyError):
            return False
    lacking = {s for s in ('Call','Put') if not any(book(x) and x['fields']['Call / Put']==s for x in raw['rows'])}
    if not lacking:
        return raw
    spec = raw['spec']
    date = dt.datetime.fromisoformat(raw['asof'])
    stamp = search(symbol, 'getTotal').fields['LastUpdate']
    if date.strftime('%d/%m/%Y %H:%M')!=stamp:
        return raw
    dates = [dt.date.fromisoformat(v) for v in search(symbol, 'initOption').options if v and len(v)==10]
    dates = sorted(d for d in dates if 1<=(d-date.date()).days<=186)
    chosen = []
    for target in (30,14,150,60):
        if dates:
            d=min(dates,key=lambda e:abs((e-date.date()).days-target))
            dates.remove(d)
            chosen.append(d)
    prior = {x['oid'] for x in raw['rows']}
    more = []
    tried = {k:0 for k in lacking}
    for d in chosen:
        if not lacking:
            break
        available = []
        for i in range(1,5):
            if stop and stop.is_set():
                return raw
            result=search(symbol,'search',mdate=d.isoformat(),page=i,moneyness1=-14,moneyness2=14)
            available.extend(result.rows)
            if len(result.rows)<10:
                break
        for direction in list(sorted(lacking)):
            if stop and stop.is_set():
                return raw
            picks = []
            for r,oid in available:
                if (len(r)!=19 or r[3]!=symbol[:-3].zfill(5) or r[5]!=spec['root'] or r[6]!=direction or
                        r[7]!=d.strftime('%d/%m/%y') or not (oid and oid.isdigit()) or oid in prior):
                    continue
                distance = abs(float(r[11].split('%')[0])) if '%' in r[11] else 0
                volume = int(r[17].replace(',','')) if r[17].replace(',','').isdigit() else 0
                oi = int(r[18].replace(',','')) if r[18].replace(',','').isdigit() else 0
                picks.append((-volume,distance,-oi,oid,float(r[8].replace(',',''))))
            for _,_,_,oid,strike in sorted(picks)[:3]:
                if stop and stop.is_set():
                    return raw
                item=quote(symbol,oid,strike,d,direction,spec)
                prior.add(oid)
                more.append(item)
                tried[direction]+=1
                if book(item) or tried[direction]>=10:
                    lacking.remove(direction)
                    break
    if not more or stamp!=search(symbol,'getTotal').fields['LastUpdate']:
        return raw
    new={**raw,'rows':raw['rows']+more,'extended':True,'fetched':now().isoformat(timespec='seconds')}
    write_file(CACHE/'hk'/f'{symbol}.json.gz',gzip.compress(json.dumps(new,separators=(',',':')).encode()))
    return new


def hk_chain(symbol, spec, max_age=6*3600, stop=None):
    if symbol not in HK:
        raise ValueError('未收录的港股')
    path = CACHE / 'hk' / f'{symbol}.json.gz'
    if path.exists() and time.time() - path.stat().st_mtime < max_age:
        return json.loads(gzip.decompress(path.read_bytes()))
    stamp = search(symbol, 'getTotal').fields['LastUpdate']
    asof = dt.datetime.strptime(stamp, '%d/%m/%Y %H:%M').replace(tzinfo=ZONE)
    if path.exists():
        old = json.loads(gzip.decompress(path.read_bytes()))
        if old['asof']>asof.isoformat():
            raise ValueError('行情时间早于本机记录')
        if old['asof']==asof.isoformat() and old['spec']==spec and len(old['rows'])>=18:
            return old
    dates = [dt.date.fromisoformat(x) for x in search(symbol, 'initOption').options if x and len(x)==10]
    rows = []
    partial = path.with_suffix('.partial')
    cached = {}
    if max_age and partial.is_file() and time.time() - partial.stat().st_mtime < max_age:
        prior = json.loads(partial.read_text())
        if prior['stamp'] == stamp and prior['spec'] == spec:
            cached = {item['oid']: item for item in prior['rows']}
    expected = 0
    for date in closest_expiries(dates, asof.date()):
        candidates = {'Call': [], 'Put': []}
        for i in range(1, 5):
            if stop and stop.is_set():
                raise ValueError('下载暂停')
            result = search(symbol, 'search', mdate=date.isoformat(), page=i)
            for r, oid in result.rows:
                if (len(r) != 19 or r[3] != symbol[:-3].zfill(5) or r[5] != spec['root']
                        or r[7] != date.strftime('%d/%m/%y') or not (oid and oid.isdigit())):
                    continue
                distance = abs(float(r[11].split('%')[0])) if '%' in r[11] else 0
                candidates[r[6]].append((distance, oid, float(r[8].replace(',', ''))))
            if len(result.rows)<10:
                break
        for side, options in candidates.items():
            for _, oid, strike in sorted(set(options))[:3]:
                if stop and stop.is_set():
                    raise ValueError('下载暂停')
                expected += 1
                try:
                    if oid not in cached:
                        cached[oid] = quote(symbol, oid, strike, date, side, spec)
                        write_file(partial, json.dumps({'stamp': stamp, 'spec': spec, 'rows': list(cached.values())}).encode())
                    rows.append(cached[oid])
                except (KeyError, ValueError, requests.Timeout, requests.ConnectionError) as exc:
                    print(symbol, oid, str(exc)[:90], flush=True)
    if not rows or len(rows)!=expected:
        raise ValueError('港交所标准合约不完整，暂留原记录')
    raw = {'asof': asof.isoformat(), 'fetched': now().isoformat(timespec='seconds'),
           'rows': rows, 'spec': spec}
    write_file(path, gzip.compress(json.dumps(raw, separators=(',', ':')).encode()))
    return raw


def fetch_hk(symbols=HK, max_age=6*3600):
    spec = specifications()
    errors, stop = 0, Event()
    def get(symbol):
        if not stop.is_set():
            raw=hk_chain(symbol, spec[symbol], max_age, stop)
            try:
                return widen_sparse(symbol,raw,stop)
            except (OSError, KeyError, TypeError, ValueError, requests.RequestException) as exc:
                if getattr(getattr(exc,'response',None),'status_code',None) in (403, 429):
                    stop.set()
                print(symbol,'保留已核实的行权价',type(exc).__name__,flush=True)
                return raw
    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = {pool.submit(get, s):s for s in symbols}
        for job in as_completed(jobs):
            symbol = jobs[job]
            try:
                raw = job.result()
                if raw:
                    print(symbol, len(raw['rows']), raw['asof'], flush=True)
                    errors = 0
                    yield symbol, raw
            except (OSError, KeyError, TypeError, ValueError, requests.RequestException) as exc:
                print(symbol, type(exc).__name__, str(exc)[:180], flush=True)
                errors += 1
                if getattr(getattr(exc, 'response', None), 'status_code', None) in (403, 429) or errors>=3:
                    stop.set()


if __name__ == '__main__':
    for _ in fetch_hk():
        pass
