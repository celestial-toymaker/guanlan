"""Public daily bars for the US listings. Run from the project directory."""
import os, sys, json, time, datetime as dt, random, math, argparse
from pathlib import Path
from zoneinfo import ZoneInfo
import requests
from source_status import report_missing
from cash_events import distributions

ROOT = Path(__file__).resolve().parent
RAW = ROOT/'store'/'raw'
NY = ZoneInfo('America/New_York')
def save(path,content):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(content,ensure_ascii=False,allow_nan=False,separators=(',',':')))
    os.replace(tmp,path)

def read(symbol, previous=None, session=None):
    now = dt.datetime.now(NY)
    url=f'https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=10y&interval=1d&events=div%2Csplits%2CcapitalGains'
    r=(session or requests).get(url,headers={'User-Agent':'Mozilla/5.0'},timeout=(6,22))
    r.raise_for_status()
    result=r.json()['chart']['result'][0]
    meta=result['meta']
    if meta['symbol']!=symbol or meta['currency']!='USD': raise ValueError('symbol or currency mismatch')
    indicators=result['indicators']
    q=indicators['quote'][0]
    dates=result['timestamp']
    adj=indicators['adjclose'][0]['adjclose']
    bars={}
    for t,c,a,v in zip(dates,q['close'],adj,q['volume'],strict=True):
        date=dt.datetime.fromtimestamp(t,NY).date()
        if date>now.date() or (date==now.date() and now.hour<17):continue
        if c and a and c>0 and a>0:
            d=date.isoformat()
            bars[d]=[d,round(c,6),round(a,7),v]
    rows=sorted(bars.values())
    if len(rows)<750: raise ValueError('less than three years')
    if previous and (previous['rows'][-1][0]>rows[-1][0] or len(rows)<len(previous['rows'])*.94):
        raise ValueError('incomplete response, cache retained')
    return dict(symbol=symbol,currency='USD',name=meta.get('longName',meta.get('shortName',symbol)),
                exchange=meta.get('fullExchangeName',meta['exchangeName']),source='Yahoo Finance',url=url,
                adjustment='total',fetchedAt=now.isoformat(timespec='seconds'),rows=rows,
                cashEvents=distributions(result,NY,rows[-1][0]),
                actions={k:len(v) for k,v in result.get('events',{}).items()})
def main():
    arg=argparse.ArgumentParser()
    arg.add_argument('--missing',action='store_true')
    arg.add_argument('symbols',nargs='*')
    a=arg.parse_args()
    groups=json.loads((ROOT/'symbols.json').read_text())
    universe=sum((groups[k] for k in ('us','fund','bond','commodity','reit')),[])
    symbols=[s for s in universe if not a.symbols or s in a.symbols]
    sessions=requests.Session()
    pending=[]
    for retry in range(3):
        if retry:
            if not pending: break
            time.sleep(12*retry)
            symbols,pending=pending,[]
        backoff=0
        for i,s in enumerate(symbols):
            path=RAW/(s+'.json')
            if a.missing and path.exists():continue
            try:
                item=read(s,json.loads(path.read_text()) if path.exists() else None,sessions)
                save(path,item)
                print(i+1,s,len(item['rows']),*item['rows'][-1][:2],flush=True)
                backoff=0
            except Exception as exc:
                print('ERROR',s,str(exc)[:160],flush=True)
                pending.append(s)
                if isinstance(exc,requests.HTTPError) and exc.response.status_code==429:
                    backoff+=1
                    if backoff>=2:
                        pending.extend(symbols[i+1:])
                        break
                    time.sleep(18)
            time.sleep(random.uniform(.42,.68))
    if pending:
        print('Missing updates:',*pending)
        report_missing(prices=pending)
        return 1
    return 0

if __name__=='__main__':sys.exit(main())
