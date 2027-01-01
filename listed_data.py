"""Normalize and price standard options using the local market snapshot.

The published files are self-contained and atomically replaced by symbol. The
unfiltered vendor downloads stay in the user's private working cache.
"""
import argparse
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import datetime as dt
from functools import lru_cache
import gzip
import json
import math
import os
import re
import sqlite3
import sys
from zoneinfo import ZoneInfo

import exchange_calendars as calendars

from chain_sources import CACHE, ROOT, US, HK, KR, US_FUNDS, fetch_us, now, write_file
from hk_chains import SPECS, DETAIL, fetch_hk
from source_status import report_missing
from listed_pricing import Surface, ENGINE, T_STEPS, X_STEPS, THETA_METHOD, theta_at, GRID_POLICY

STORE = ROOT / 'store'
OUT = STORE / 'listed'
SYMBOLS = US + HK + KR
OCC = 'https://www.theocc.com/clearance-and-settlement/clearing/'
KRX = 'https://global.krx.co.kr/contents/GLB/02/0201/0201040402/GLB0201040402.jsp'
SOURCES = {'US': 'Nasdaq', 'HK': '香港交易所', 'KR': '韩国交易所'}
ZONES = {m: ZoneInfo(s) for m, s in [('US','America/New_York'),('HK','Asia/Hong_Kong'),('KR','Asia/Seoul')]}
EPOCH = dt.date(1970, 1, 1)


def market(symbol):
    if symbol in US:
        return 'US'
    if symbol in HK:
        return 'HK'
    if symbol in KR:
        return 'KR'
    raise ValueError('无效标的')


def decoded(path):
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        return json.load(f)


def save(path, data):
    body = json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    write_file(path, gzip.compress(body, compresslevel=4, mtime=0))


def db_get(key):
    with sqlite3.connect(f'file:{STORE/"market.sqlite3"}?mode=ro', uri=True) as db:
        row = db.execute('SELECT payload FROM current WHERE key=?', (key,)).fetchone()
        if not row:
            raise ValueError('缺少本机行情')
        return json.loads(gzip.decompress(row[0]))


def num(s):
    try:
        n = float(str(s).replace(',', '').strip().strip('$'))
        if math.isfinite(n) and n >= 0:
            return n
    except (TypeError, ValueError):
        pass
    return None


def month_date(text):
    # English market dates, independent of the user's operating system locale.
    hit = re.search(r'([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})', text)
    if not hit:
        raise ValueError('未能确认交易日期')
    month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split().index(hit[1].lower()) + 1
    return dt.date(int(hit[3]), month, int(hit[2]))


def stamp(time):
    return int(time.timestamp()*1000)


@lru_cache(maxsize=3)
def calendar(region):
    return calendars.get_calendar({'US':'XNYS', 'HK':'XHKG', 'KR':'XKRX'}[region])


@lru_cache(maxsize=1024)
def close_time(region, day):
    c = calendar(region)
    session = c.date_to_session(day, 'previous')
    return stamp(c.session_close(session))


def both(row):
    return 0 < (row['bid'] or 0) <= (row['ask'] or 0)


def spread(row):
    return 2*(row['ask']-row['bid'])/(row['ask']+row['bid']) if both(row) else 999


def selection(rows, spot, day):
    """Price every standard contract in range. Mark a short comparison list
    for each maturity, so thin, remote strikes cannot dominate the shortlist.
    """
    groups = defaultdict(list)
    for row in rows:
        if 1 <= (row['date'] - day).days <= 186:
            groups[row['date'], row['side']].append(row)
    result = []
    for side in ['call','put']:
        dates = sorted(d for d, s in groups if s == side)
        for date in dates:
            group = sorted(groups[date, side], key=lambda x:x['K'])
            have = [r for r in group if both(r)]
            ask = [r for r in group if r['ask']]
            # Two-way markets get priority when several adjacent strikes are available.
            picks = {}
            for z in [.95, .975, 1, 1.025, 1.05]:
                x = min(group, key=lambda r: abs(r['K']/spot-z) + (.006 if not both(r) else 0))
                picks[x['K']] = x
            near = sorted(have or ask or group, key=lambda r:abs(r['K']/spot-1))
            for x in near[:3]:
                picks[x['K']] = x
            if have:
                x = min(have, key=lambda r:spread(r)+abs(r['K']/spot-1))
                picks[x['K']] = x
            for row in group:
                row['featured'] = row['K'] in picks
            result.extend(group)
    return result


def parse_us(symbol, raw):
    if not raw['rows']:
        return {}, []
    underlying = raw.get('underlying')
    if underlying:
        day = month_date(underlying['lastTradeTimestamp'])
        spot = num(underlying['lastSalePrice'])
    else:
        day = month_date(raw['lastTrade'])
        spot = num(raw['lastTrade'].split('$')[1].split()[0])
    expected = symbol.replace('-','').lower()
    rows, excluded, seen = [], 0, set()
    expiry = None
    for r in raw['rows']:
        if r.get('expirygroup'):
            expiry = month_date(r['expirygroup'])
            continue
        strike = num(r.get('strike'))
        token = (r.get('drillDownURL') or '').rsplit('/', 1)[-1].lower()
        # The OSI root can contain a numeric suffix after a corporate action.
        # A matching underlying ticker alone is not proof of a 100-share unit.
        if not expiry or not strike or token != f'{expected:-<6}{expiry:%y%m%d}c{round(strike*1000):08d}':
            excluded += 1
            continue
        if (expiry, strike) in seen:
            continue
        seen.add((expiry, strike))
        for side in ('call','put'):
            def field(k):
                return num(r.get(side[0]+'_'+k))
            rows.append(dict(date=expiry, K=strike, side=side, bid=field('Bid'), ask=field('Ask'),
                             last=field('Last'), volume=field('Volume'), openInterest=field('Openinterest')))
    if not spot:
        raise ValueError('标的价格缺失')
    spec = OCC + ('etf-options' if symbol in US_FUNDS else 'equity-options-product-specifications')
    meta = dict(date=day.isoformat(), S=spot, size=100, source=SOURCES['US'], spec=spec, url=raw['source'],
                underlyingUrl=raw.get('underlyingUrl'), fees=0, exerciseFee=0, excluded=excluded,
                fetched=raw['fetched'], total=len(rows))
    return meta, selection(rows, spot, day)


def parse_hk(symbol, raw):
    day = dt.datetime.fromisoformat(raw['asof']).date()
    specs = raw['spec']
    rows = []
    for item in raw['rows']:
        r = item['fields']
        if num(r['Contract Size (Shares)']) != specs['size'] or r['Currency'] != 'HKD':
            continue
        price = num(r['Underlying Nominal Price'])
        if not price:
            continue
        last = next((value for k, value in r.items() if k.startswith('Last Traded Price')), None)
        rows.append(dict(date=dt.datetime.strptime(r['Expiry (D/M/Y)'], '%d/%m/%Y').date(),
                         K=num(r['Strike']), side=r['Call / Put'].lower(), bid=num(r['Bid']), ask=num(r['Ask']),
                         last=num(last), S=price, volume=num(r['Volume']), openInterest=num(r['Previous Day Gross Open Interest']),
                         url=item['url'], detail=DETAIL+'?oID='+item['oid']+'&ucode='+symbol[:-3].zfill(5),
                         featured=abs(num(r['Strike'])/price-1)<=.08))
    if not rows:
        raise ValueError('未能核实港股合约')
    trade_cost = {1:3., 2:1., 3:.5}[specs['tier']]
    meta = dict(date=day.isoformat(), S=rows[0]['S'], size=specs['size'], source=SOURCES['HK'],
                tier=specs['tier'], root=specs['root'], spec=SPECS, url=rows[0]['detail'], fees=trade_cost,
                exerciseFee=2., asof=raw['asof'], fetched=raw['fetched'], total=len(rows))
    return meta, rows


def market_inputs(symbol, date, meta, rate):
    prices = db_get('USD/'+symbol)
    basis = prices.get('basis') or {}
    source = basis.get('company') or basis.get('product') or {}
    dates = prices['dates']
    day = (date-EPOCH).days
    # The daily ranking may lag live quotes by one session. Never use a
    # later dividend estimate or benchmark to reprice an older quote.
    if day < dates[-1] or day - dates[-1] > 8:
        raise ValueError('报价日期与标的行情不匹配')
    if day == dates[-1] and abs(meta['S']/prices['native'][-1]-1) > .01:
        raise ValueError('标的价格与同日收盘价不符')
    if rate and rate['last'] > meta['date']:
        # A country's stock exchange and its interest-rate calendar may
        # close on different days. Use the preceding actual observation.
        ccy = {'US':'USD', 'HK':'HKD', 'KR':'KRW'}[market(symbol)]
        path = STORE / 'raw' / f'RATE_{ccy}.json'
        if not path.is_file():
            # Bundled results include a short, dated reference for this check.
            path = STORE / 'rate-reference' / f'{ccy}.json'
        table = json.loads(path.read_text('utf-8'))
        last = next((v for v in reversed(table['rows']) if v[0]<=meta['date']), None)
        if table['symbol']!='RATE_'+ccy or not last or table['source']!=rate['source']:
            raise ValueError('无法核对历史利率')
        rate = {**rate, 'last':last[0], 'pct':last[2]}
    if not rate or rate['last'] > meta['date'] or date-dt.date.fromisoformat(rate['last']) > dt.timedelta(days=30):
        raise ValueError('缺少同期参考利率')
    div = source.get('distribution')
    if not source.get('asOf') or source['asOf'] > meta['date']:
        div = None
    if div is None:
        # Recover cash effects of historical distributions where both closing
        # series are available. This is a trailing estimate, not a dividend forecast.
        trailing = [(a,b) for d,a,b in zip(dates,prices['native'],prices['adjusted'])
                    if d>=day-365 and a and b and a>0 and b>0]
        change = 0.
        if len(trailing)>190:
            change = max(0., math.log(trailing[-1][1]/trailing[-1][0]*trailing[0][0]/trailing[0][1]))
        dividend = change if change>.0001 else 0.
        div_method = '过去一年的复权差额' if dividend else '未发现可用派息记录，按零估算'
        div_url = prices['source'].get('url')
        div_date = (EPOCH+dt.timedelta(days=dates[-1])).isoformat()
    else:
        dividend = div/100
        div_method = '公开年派息率'
        div_url, div_date = source.get('url'), source['asOf']
    return dict(dividend=dividend, divMethod=div_method, divUrl=div_url, divDate=div_date,
                rateName=rate['source'], rateUrl=rate.get('url'), rateDate=rate['last'],
                r=math.log1p(rate['pct']/100), ratePct=rate['pct'])


def evaluate(symbol, meta, rows, rate):
    region = market(symbol)
    date = dt.date.fromisoformat(meta['date'])
    cal = calendar(region)
    session = cal.date_to_session(date)
    if date > now().astimezone(ZONES[region]).date():
        raise ValueError('行情日期异常')
    meta.update(market_inputs(symbol, date, meta, rate))
    meta.update(asset=symbol, market=region, listed=True, min=1, style='european' if region=='KR' else 'american',
                ccy={'US':'USD','HK':'HKD','KR':'KRW'}[region], timestamp=close_time(region, date),
                validUntil=stamp(cal.session_close(cal.next_session(session))),
                engine=ENGINE, grid=[T_STEPS, X_STEPS], thetaMethod=THETA_METHOD,gridPolicy=GRID_POLICY)
    results = []
    surfaces = {}
    # An unchanged holiday snapshot can reuse exactly the same pricing
    # inputs. Never transfer IV between dates, underlying prices or strikes.
    prev = OUT / f'{symbol}.json.gz'
    cached = {}
    if prev.is_file():
        previous = decoded(prev)
        same = ('date','asset','size','r','dividend','style','engine','grid','S')
        if all(meta.get(k)==previous['meta'].get(k) for k in same):
            cached = {x['id']:x for x in previous['rows'] if x.get('model')}
    for raw in rows:
        row = raw.copy()
        k, expiry = row['K'], row.pop('date')
        side = row['side']
        days = (expiry-date).days
        if not k or days < 1 or side not in ('call','put'):
            continue
        # Keep exchange-local dates for ACT/365. The expiry cutoff uses the
        # appropriate exchange close, never a UTC midnight.
        row.update(id=f'{symbol}-{expiry:%y%m%d}-{side[0].upper()}-{round(k*1000)}', D=days,
                   expiry=close_time(region, expiry), expiryDay=expiry.isoformat())
        if meta.get('imported'):
            row['timestamp'] = stamp(dt.datetime.fromisoformat(row['asof']))
        S = row.get('S',meta['S'])
        # A real offer can price a buyer's scenario even if nobody has posted
        # a bid. Do not invent a spread or rank it alongside two-way books.
        full = both(row)
        if full or (not row.get('bid') and (row.get('ask') or 0)>0):
            target = (row['bid']+row['ask'])/2 if full else row['ask']
            row['basis'] = 'mid' if full else 'ask'
            old = cached.get(row['id'])
            if old and any(row.get(k)!=old.get(k) for k in ['D','side','K','S','bid','ask','basis']):
                old=None
            if S not in surfaces:
                surfaces[S] = Surface(meta['date'], S, meta['r'], meta['dividend'], meta['style'])
            try:
                row.update(surfaces[S].fit(days,k,side,target,old))
                m = row['model']
                theta=theta_at(S,meta['r'],meta['dividend'],m['sigma'],m['C'],m['delta'],m['gamma'])
                m['theta']=float(f'{theta:.12g}')
            except (ValueError, RuntimeError, OverflowError) as exc:
                row['modelProblem'] = str(exc) if isinstance(exc,ValueError) else '波动率求解没有收敛'
        else:
            row['modelProblem'] = '买价高于卖价' if row.get('bid') and row.get('ask') else '没有完整的买卖报价'
        results.append(row)
    if not results:
        raise ValueError('没有可核实的标准合约')
    return {'meta':meta, 'rows':results}


def build_one(task):
    symbol, rate = task
    path = CACHE / market(symbol).lower() / f'{symbol}.json.gz'
    if not path.exists():
        return symbol, '缺少行情'
    try:
        raw = decoded(path)
        if market(symbol)=='US':
            meta, rows = parse_us(symbol, raw)
        elif market(symbol)=='HK':
            meta, rows = parse_hk(symbol, raw)
        else:
            meta, rows = raw['meta'], [{**x,'date':dt.date.fromisoformat(x['date'])} for x in raw['rows']]
        if not rows:
            return symbol, '没有标准合约报价'
        pack = evaluate(symbol, meta, rows, rate)
        path = OUT / f'{symbol}.json.gz'
        if path.is_file():
            old = decoded(path)
            if old['meta']['date']>meta['date']:
                return symbol, '报价早于本机记录'
            if any(both(x) for x in old['rows']) and not any((x.get('ask') or 0)>0 for x in pack['rows']):
                return symbol, '卖方报价全部缺失'
        save(path, pack)
        return symbol, ''
    except (ValueError, TypeError, OSError, KeyError, RuntimeError, IndexError, sqlite3.Error) as exc:
        return symbol, str(exc)[:120]


def price_all(symbols):
    rates = {m:db_get(c)['method']['rates'] for m,c in (('US','USD'),('HK','HKD'),('KR','KRW'))}
    def workload(s):
        path = CACHE/market(s).lower()/f'{s}.json.gz'
        return path.stat().st_size if path.exists() else 0
    tasks = [(s, rates[market(s)]) for s in sorted(symbols,key=workload,reverse=True)]
    if len(tasks)==1:
        return dict([build_one(tasks[0])])
    # Independent processes keep QuantLib evaluation dates and quote handles isolated.
    with ProcessPoolExecutor(max_workers=min(6,max(1,(os.cpu_count() or 2)-1))) as pool:
        return dict(pool.map(build_one, tasks))


def catalog(errors=None, folder=None):
    from kr_chains import read_master
    folder = folder or OUT
    kr = read_master()
    listing = defaultdict(int)
    for r in kr['rows'].values():
        listing[r['asset']] += 1
    items = []
    errors = errors or {}
    for s in SYMBOLS:
        code = market(s)
        item = dict(asset=s, market=code, kind='ETF' if s in US_FUNDS else '股票', total=0,
                    count=0, books=0, models=0, tight=0, dates=0, featured=0, offers=0)
        path = folder / f'{s}.json.gz'
        if code=='KR':
            item.update(series=listing[s], directory=kr.get('asOf'))
        if path.is_file():
            pack = decoded(path)
            meta, rows = pack['meta'], pack['rows']
            item.update(date=meta['date'], count=len(rows), total=meta['total'], validUntil=meta['validUntil'],
                        source=meta['source'], size=meta['size'], books=sum(both(x) for x in rows),
                        featured=sum(x.get('featured',True) for x in rows),
                        offers=sum(bool(x['ask']) for x in rows),
                        models=sum(bool(x.get('model')) for x in rows),
                        tight=sum(bool(x.get('model')) and spread(x)<=.08 for x in rows),
                        dates=len(set(x['expiry'] for x in rows)), retained=bool(meta.get('retained')))
        if not item['count']:
            if code=='KR':
                item['note'] = '已有挂牌合约，等候券商买卖盘' if listing[s] else '本期名录没有匹配的标准合约'
            else:
                item['note'] = ('本期没有查到标准合约报价' if errors.get(s)=='没有标准合约报价'
                                else '暂未取得可核实的公开报价')
        elif not item['models']:
            item['note'] = '本期报价不足以可靠估价'
        items.append(item)
    data = dict(updated=now().isoformat(timespec='seconds'), items=items)
    save(folder/'catalog.json.gz',data)
    print('覆盖',sum(x['count']>0 for x in items),'可估价',sum(x['models']>0 for x in items),
          '合约',sum(x['count'] for x in items),'已估价',sum(x['models'] for x in items),flush=True)
    return data


def download(symbols, force=False):
    from kr_chains import update_master
    age = 0 if force else 6*3600
    fetched = set()

    def task(region):
        selected = [s for s in symbols if market(s)==region]
        if not selected:
            return []
        if region=='KR':
            update_master()
            return selected
        source = fetch_us if region=='US' else fetch_hk
        return [s for s,_ in source(selected,age)]

    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = {r:pool.submit(task,r) for r in ('US','HK','KR')}
        for r,job in jobs.items():
            try:
                fetched.update(job.result())
            except Exception as ex:
                print(r, type(ex).__name__, '保留先前资料', flush=True)
    return fetched


def refresh(symbols, offline=False, force=False):
    fetched = set(symbols) if offline else download(symbols,force)
    # Imported books have their own session. Only a fresh import can replace
    # them. A successful directory download is not a new broker quote.
    wanted = [s for s in symbols if s in fetched and s not in KR]
    failures = price_all(wanted) if wanted else {}
    for s in symbols:
        file = OUT/f'{s}.json.gz'
        if s not in fetched or failures.get(s):
            if file.exists() and s not in KR:
                pack = decoded(file)
                pack['meta']['retained'] = True
                save(file,pack)
            if s not in fetched:
                failures[s]='未取得新报价'
    catalog(failures)
    problems = {s:v for s,v in failures.items() if v and
                (len(symbols)==1 or v!='没有标准合约报价' or (OUT/f'{s}.json.gz').exists())}
    if problems:
        print('未更新',problems,flush=True)
        report_missing(contracts=problems)
    return not problems


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--symbol',choices=SYMBOLS)
    p.add_argument('--cached',action='store_true')
    p.add_argument('--catalog',action='store_true')
    args = p.parse_args()
    if args.catalog:
        catalog()
    else:
        sys.exit(0 if refresh([args.symbol] if args.symbol else SYMBOLS,args.cached,bool(args.symbol)) else 1)
