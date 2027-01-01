"""Public production Deribit instruments, two-sided order books and index deliveries.
All identifiers come from the exchange. A partial update cannot relabel an old quote as new.
"""
import datetime as dt, json, math, os, sys, time, threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import requests

ROOT=Path(__file__).resolve().parent
STORE=ROOT/'store'
URL='https://www.deribit.com/api/v2/public/'
DAY=86_400_000
local=threading.local()
pace=threading.Lock()
last_fetch=0.

def request(endpoint,**params):
    global last_fetch
    if not hasattr(local,'http'):local.http=requests.Session()
    for attempt in range(4):
        try:
            with pace:
                time.sleep(max(0,.32-(time.monotonic()-last_fetch)))
                last_fetch=time.monotonic()
            r=local.http.get(URL+endpoint,params=params,timeout=(5,10))
            r.raise_for_status()
            d=r.json()
            if d.get('testnet') or 'result' not in d:raise ValueError('invalid production response')
            return d['result'],r.url
        except (requests.RequestException,ValueError):
            if attempt==3:raise
            time.sleep(1.5*2**attempt)

def read(name,default):
    try:return json.loads((STORE/name).read_text())
    except (OSError,ValueError):return default

def publish(name,rows):
    out=STORE/name
    tmp=out.with_suffix('.'+str(os.getpid())+'.tmp')
    tmp.write_text(json.dumps(rows,ensure_ascii=False,allow_nan=False,separators=(',',':')))
    os.replace(tmp,out)

def settlement_history(ccy,old):
    index=ccy.lower()+'_usd'
    today=int((time.time()-8*3600)//86400)
    start=today-5*365
    prior=old.get('rows',[]) if old.get('index')==index else []
    series={k:v for k,v in prior if start<=k<=today and v>0}
    # Refresh the most recent 100 records and stop when they meet the previous download.
    urls=[]
    offset=0
    for _ in range(25):
        data,url=request('get_delivery_prices',index_name=index,count=100,offset=offset)
        urls.append(url)
        points=data['data']
        for p in points:
            k=(dt.date.fromisoformat(p['date'])-dt.date(1970,1,1)).days
            v=float(p['delivery_price'])
            if k>today or not math.isfinite(v) or v<=0:raise ValueError('invalid delivery')
            if k>=start:series[k]=v
        offset+=len(points)
        if not points or offset>=data['records_total'] or len(series)>=today-start+1:break
        time.sleep(.15)
    if len(series)<1700 or max(series)<today-2:raise ValueError('incomplete index history')
    return {'index':index,'rows':sorted(series.items()),'url':urls[0],'downloaded':int(1000*time.time())}

def one_contract(item,previous):
    name=item['instrument_name']
    info,info_url=request('get_instrument',instrument_name=name)
    ccy=info['base_currency']
    side=info['option_type']
    if not (info['is_active'] and info['instrument_type']=='reversed' and info['kind']=='option'
            and ccy in ('BTC','ETH') and ccy==info['settlement_currency']==info['quote_currency']
            and info['counter_currency']=='USD' and info['contract_size']==1
            and side in ('call','put') and name.endswith('-'+side[0].upper())):
        raise ValueError('unsupported terms')
    t,url=request('ticker',instrument_name=name)
    if t['state']!='open' or not (info['instrument_name']==t['instrument_name']==name):raise ValueError('inactive or wrong symbol')
    D=(info['expiration_timestamp']-t['timestamp'])/DAY
    if not 10<D<101 or not -60000<time.time()*1000-t['timestamp']<900000:raise ValueError('stale quote')
    S,F,K,sigma=t['index_price'],t['underlying_price'],info['strike'],t['mark_iv']/100
    bid,ask,minimum=t['best_bid_price'],t['best_ask_price'],info['min_trade_amount']
    r=math.log(F/S)*365/D
    if not (.01<sigma<1.8 and abs(r)<.75 and S>0 and F>0 and K>0 and 0<bid<=ask
            and minimum>0 and min(t['best_ask_amount'],t['best_bid_amount'])>=minimum
            and 0<=info['taker_commission']<=.003 and t['open_interest']>0):raise ValueError('outside limits')
    w=sigma*math.sqrt(D/365)
    N=lambda z:.5*math.erfc(-z/math.sqrt(2))
    d1=math.log(F/K)/w+w/2
    sign=1 if side=='call' else -1
    theoretical=sign*(N(sign*d1)-K/F*N(sign*(d1-w)))
    if abs(theoretical-t['mark_price'])>.001:raise ValueError('mark mismatch')
    end=int(t['timestamp']//DAY)*DAY
    bars,chart=[],None
    if previous.get('barsUntil')==end and previous.get('daily'):
        bars,chart=previous['daily'],previous['chart']
    else:
        try:
            raw,chart=request('get_tradingview_chart_data',instrument_name=name,start_timestamp=end-365*DAY,end_timestamp=end-1,resolution='1D')
            bars=[(int(d//DAY),v) for d,v,volume in zip(raw['ticks'],raw['close'],raw['volume'],strict=True) if d<end and volume>0 and v>0]
        except (ValueError,KeyError,requests.RequestException):
            print('No recent bars',name,flush=True)
    return {'id':name,'asset':ccy,'side':side,'settle':info['settlement_currency'],'expiry':info['expiration_timestamp'],
            'timestamp':t['timestamp'],'S':S,'K':K,'F':F,'D':D,'sigma':sigma,'r':r,'mark':t['mark_price'],
            'ask':ask,'bid':bid,'askSize':t['best_ask_amount'],'bidSize':t['best_bid_amount'],'openInterest':t['open_interest'],
            'volume':t.get('stats',{}).get('volume'),'size':info['contract_size'],'min':minimum,
            'period':info['settlement_period'],'taker':info['taker_commission'],'url':url,'spec':info_url,
            'chart':chart,'daily':bars,'barsUntil':end if bars else None,'exchangeGreeks':t['greeks']}

def choose(chain,ccy,side,now):
    by_expiry={}
    for x in chain:
        try:
            s,ex,k,typ=x['instrument_name'].split('-')
            expiry=dt.datetime.strptime(ex,'%d%b%y').replace(tzinfo=dt.timezone.utc,hour=8)
            days=(expiry.timestamp()-now)/86400
            if s!=ccy or typ!=side or not 14<days<=100 or not (0<x['bid_price']<=x['ask_price'] and x['open_interest']>0):continue
            moneyness=float(k)/x['underlying_price']
            if abs(moneyness-1)>.10:continue
            penalty=.012/math.sqrt(x['open_interest'])+.02*(x['ask_price']/x['bid_price']-1)
            by_expiry.setdefault(ex,[]).append((moneyness,penalty,days,x))
        except (ValueError,TypeError,KeyError,ZeroDivisionError):continue
    selected=[]
    for target in [28,56,84]:
        if not by_expiry:break
        key=min(by_expiry,key=lambda ex:abs(by_expiry[ex][0][2]-target))
        group=by_expiry.pop(key)
        for strike in [1,.94,1.06]:
            if not group:break
            best=min(group,key=lambda p:abs(p[0]-strike)+p[1])
            selected.append(best[3])
            group.remove(best)
    return selected

def get_series(ccy,cache):
    chain,_=request('get_book_summary_by_currency',currency=ccy,kind='option')
    now=time.time()
    selected=[]
    for side in ('C','P'):
        for o in choose(chain,ccy,side,now):
            name=o['instrument_name']
            try:
                q=one_contract(o,cache.get(name,{}))
                selected.append(q)
                print(q['id'],q['bid'],q['ask'],q['askSize'],len(q['daily']),flush=True)
            except Exception as e:print('Skipped',name,str(e)[:120],flush=True)
            time.sleep(.2)
    return selected

def main():
    previous=read('options.json',[])
    cache={q['id']:q for q in previous}
    history=read('delivery.json',{})
    updated=[]
    index_updates=set()
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs={c:(pool.submit(get_series,c,cache),pool.submit(settlement_history,c,history.get(c,{}))) for c in ('BTC','ETH')}
        for c,(quotes,deliveries) in jobs.items():
            try:updated.extend(quotes.result())
            except Exception as e:print('Quotes',c,str(e)[:120],flush=True)
            try:
                history[c]=deliveries.result()
                index_updates.add(c)
                print(c,'index deliveries',len(history[c]['rows']),flush=True)
            except Exception as e:print('Index',c,str(e)[:120],flush=True)
    if history:publish('delivery.json',history)
    have={(q['asset'],q['side']) for q in updated}
    for x in previous:
        if (x['asset'],x.get('side','call')) not in have and x['expiry']>time.time()*1000:
            updated.append(dict(x,retained=True))
    if updated:publish('options.json',updated)
    return 0 if len(have)==4 and len(index_updates)==2 and len(updated)==36 else 1
if __name__=='__main__':sys.exit(main())
