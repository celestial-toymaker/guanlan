"""Korean stock option directory and local, read-only KIS order-book imports."""
import csv
import datetime as dt
import gzip
import io
import json
import math
import re
import zipfile
from collections import defaultdict
from functools import lru_cache
from zoneinfo import ZoneInfo

import exchange_calendars as calendars
import requests

from chain_sources import CACHE, HEADERS, KR, ROOT, now, write_file

MASTER = 'https://new.real.download.dws.co.kr/common/master/fo_stk_code_mts.mst.zip'
FORMAT = 'https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/domestic_futureoption/stock_option_asking_price/stock_option_asking_price.py'
SPEC = 'https://global.krx.co.kr/contents/GLB/02/0201/0201040402/GLB0201040402.jsp'
DIRECTORY = ROOT/'store'/'kr-series.json.gz'
ZONE = ZoneInfo('Asia/Seoul')
FIELDS = ('bsop_date','bsop_hour','optn_shrn_iscd','optn_bidp1','optn_askp1','bidp_rsqn1','askp_rsqn1')


@lru_cache(maxsize=36)
def expiry(year, month):
    first = dt.date(year, month, 1)
    second_thursday = first + dt.timedelta(days=(3-first.weekday())%7 + 7)
    return calendars.get_calendar('XKRX').date_to_session(second_thursday, 'previous').date()


def master(content):
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        info = archive.getinfo('fo_stk_code_mts.mst')
        if info.file_size > 20_000_000:
            raise ValueError('无效合约名录')
        date = dt.date(*info.date_time[:3])
        listing = {}
        for line in archive.read(info).decode('cp949').splitlines():
            code = line.split('|')
            if len(code)!=9 or code[0] not in ('5','6') or code[7]+'.KS' not in KR:
                continue
            match = re.search(r'\s([CP])\s+(\d{4})(\d{2})\s+([\d,]+)\(\s*10\)\s*$',code[3])
            if not match or match[1] != ('C' if code[0]=='5' else 'P') or not code[1].isalnum():
                continue
            strike = int(code[5])
            d = expiry(int(match[2]),int(match[3]))
            if d <= date or strike!=int(match[4].replace(',','')) or strike<=0:
                continue
            listing[code[1]] = dict(asset=code[7]+'.KS', isin=code[2], date=d.isoformat(),
                                    K=strike, side='call' if code[0]=='5' else 'put')
    if not listing:
        raise ValueError('本期合约名录为空')
    return dict(source=MASTER, asOf=date.isoformat(), rows=listing)


def update_master(content=None):
    if content is None:
        response = requests.get(MASTER, headers=HEADERS, timeout=(6,20))
        response.raise_for_status()
        content = response.content
    data = master(content)
    if DIRECTORY.exists() and read_master().get('asOf', '') > data['asOf']:
        raise ValueError('保留较新的合约名录')
    write_file(DIRECTORY, gzip.compress(json.dumps(data,separators=(',',':')).encode()))
    return data


def read_master():
    if not DIRECTORY.is_file():
        return {'rows':{}}
    return json.loads(gzip.decompress(DIRECTORY.read_bytes()))


def parse_csv(text, directory, day, instant):
    """Whitelist public price fields. Do not persist the original uploaded file."""
    reader = csv.DictReader(io.StringIO(text.lstrip('\ufeff')))
    if not reader.fieldnames or not set(FIELDS).issubset(reader.fieldnames):
        raise ValueError('请使用本页的买卖盘文件列名。')
    if not directory.get('rows'):
        raise ValueError('本机没有韩股合约名录。')
    if abs((dt.date.fromisoformat(directory['asOf'])-day).days)>7:
        raise ValueError('合约名录与交易日期不符，请先更新行情。')
    def whole(x):
        v = float(x.replace(',',''))
        if not (math.isfinite(v) and 0<v<=1e10 and v.is_integer()):
            raise ValueError()
        return int(v)
    def quote(x):
        v = whole(x)
        tick = 10 if v<1000 else 20 if v<2000 else 50 if v<5000 else 100 if v<10000 else 200
        if v%tick:
            raise ValueError()
        return v
    groups = defaultdict(dict)
    cal = calendars.get_calendar('XKRX')
    for row in reader:
        if reader.line_num>10001:
            raise ValueError('一次最多导入 10,000 条买卖盘。')
        k = (row['optn_shrn_iscd'] or '').strip()
        if k not in directory['rows'] or not any((row.get(col) or '').strip() for col in FIELDS if col!='optn_shrn_iscd'):
            continue
        term = directory['rows'][k]
        try:
            when = dt.datetime.strptime(row['bsop_date'].strip().replace('-','')+row['bsop_hour'].strip().replace(':','').zfill(6),'%Y%m%d%H%M%S').replace(tzinfo=ZONE)
            if (when.date()!=day or when>instant or when.date().isoformat()>=term['date']
                    or not cal.session_open(day)-dt.timedelta(minutes=15)<=when<=cal.session_close(day)+dt.timedelta(minutes=15)):
                raise ValueError()
            bid, ask = quote(row['optn_bidp1']), quote(row['optn_askp1'])
            if bid>ask:
                raise ValueError()
            item = dict(term, code=k, bid=bid, ask=ask, bidSize=whole(row['bidp_rsqn1']),
                        askSize=whole(row['askp_rsqn1']), asof=when.isoformat(), last=None,
                        openInterest=None, volume=None)
        except (ValueError, TypeError, AttributeError):
            raise ValueError(f'第 {reader.line_num} 行的时间、价格或数量不符。需要 {day} 的有效双边盘。') from None
        book = groups[term['asset']]
        if k not in book or book[k]['asof']<item['asof']:
            book[k]=item
    if not groups:
        raise ValueError('没有匹配到韩股标准合约。')
    return groups


def import_csv(text, model, instant=None):
    instant = instant or now()
    day = dt.date.fromisoformat(model['calendar']['KR'])
    assets = {x['symbol']:x for x in model['assets']}
    groups = parse_csv(text,read_master(),day,instant)
    packs = {}
    for symbol, quotes in groups.items():
        spot = assets[symbol]['close']
        if not spot or assets[symbol]['latest']!=day.isoformat():
            raise ValueError('缺少同日的韩股收盘价。')
        rows = list(quotes.values())
        rows.sort(key=lambda row: (row['date'],row['side'],row['K']))
        meta = dict(date=day.isoformat(), S=spot, size=10, source='本机导入 · KIS 买卖盘',spec=SPEC,
                    url=FORMAT, fees=0, exerciseFee=0, fetched=instant.isoformat(timespec='seconds'),
                    imported=True, total=len(rows))
        pack = dict(meta=meta,rows=rows)
        packs[symbol]=pack
    for symbol, pack in packs.items():
        write_file(CACHE/'kr'/f'{symbol}.json.gz',gzip.compress(json.dumps(pack).encode()))
    return list(packs)
