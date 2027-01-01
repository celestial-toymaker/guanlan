"""Read SEC Company Facts. Keep annual facts with public filing dates, not forecasts."""
import datetime as dt
import json, os, time
from pathlib import Path
import requests
from us_data import ROOT, save
from source_status import report_missing

def filed_history(d):
    """Keep each filing's own comparative values, never substitute a later restatement."""
    fields={}
    for tag in ('Assets','StockholdersEquity','OperatingIncomeLoss'):
        for v in d['facts']['us-gaap'].get(tag,{}).get('units',{}).get('USD',[]):
            if v.get('form') not in ('10-K','10-K/A') or v.get('filed','')<'2016-01-01':continue
            if not v.get('accn') or not v.get('end'):continue
            if tag=='OperatingIncomeLoss':
                if not v.get('start') or not 340<=(dt.date.fromisoformat(v['end'])-dt.date.fromisoformat(v['start'])).days<=390:continue
            fields.setdefault((v['filed'],v['accn']),{}).setdefault(tag,{})[v['end']]=v['val']
    out=[]
    for (filed,acc),v in sorted(fields.items()):
        assets=v.get('Assets',{})
        if len(assets)<2:continue
        period=max(assets);year=dt.date.fromisoformat(period)
        prior=next((k for k in sorted(assets,reverse=True) if 340<=(year-dt.date.fromisoformat(k)).days<=390),None)
        if not prior or min(assets[period],assets[prior])<=0 or period>=filed:continue
        eq=v.get('StockholdersEquity',{}).get(period)
        op=v.get('OperatingIncomeLoss',{}).get(period)
        out.append(dict(filed=filed,acc=acc,period=period,prior=prior,assets=assets[period],
                        priorAssets=assets[prior],equity=eq,op=op))
    return out

def extract(d, url, s):
    gaap=d['facts']['us-gaap']
    def values(tag,usd='USD',annual=True,group=gaap):
        items=group.get(tag,{}).get('units',{}).get(usd,[])
        return sorted([v for v in items if v['form'] in (['10-K','10-K/A'] if annual else ['10-Q','10-K','10-Q/A','10-K/A']) and v.get('end') and v['filed']<=dt.date.today().isoformat()],key=lambda v:(v['end'],v['filed']),reverse=True)
    assets=values('Assets')
    end=assets[0]['end']
    year=dt.date.fromisoformat(end)
    prior=next((e for e in assets if 340<=(year-dt.date.fromisoformat(e['end'])).days<=390),None)
    def at(tag,date=end,duration=False):
        return next((v['val'] for v in values(tag) if v['end']==date and (not duration or v.get('start') and 340<=(dt.date.fromisoformat(date)-dt.date.fromisoformat(v['start'])).days<=390)),None)
    equity=at('StockholdersEquity')
    prev=at('StockholdersEquity',prior['end']) if prior else None
    avg=(equity+prev)/2 if equity and prev and equity>0 and prev>0 else None
    op=at('OperatingIncomeLoss',duration=True)
    net=at('NetIncomeLoss',duration=True)
    share_series=values('EntityCommonStockSharesOutstanding','shares',False,d['facts']['dei'])
    shares=share_series[0] if share_series and s not in ('BRK-B','GOOGL','META','V','MA','UPS','CMCSA') else None
    recent=values('StockholdersEquity',annual=False)
    bps=None
    if shares and recent and recent[0]['val']>0 and shares['val']>0 and abs((dt.date.fromisoformat(recent[0]['end'])-dt.date.fromisoformat(shares['end'])).days)<90:
        bps=recent[0]['val']/shares['val']
    return dict(cik=d['cik'],company=d['entityName'],period=end,source=url,filing=assets[0]['filed'],
                bookDate=recent[0]['end'] if bps else None,shareDate=shares['end'] if bps else None,
                bookPerShare=bps,assets=assets[0]['val'],priorAssets=prior['val'] if prior else None,
                operatingIncome=op,netIncome=net,avgEquity=avg,equity=equity,
                profitability=op/avg*100 if avg and op is not None else None,
                roe=net/avg*100 if avg and net is not None else None,
                growth=(assets[0]['val']/prior['val']-1)*100 if prior and prior['val']>0 else None)
if __name__=='__main__':
    ciks=json.loads((ROOT/'ciks.json').read_text())
    out=ROOT/'store'/'fundamentals.json'
    data=json.loads(out.read_text()) if out.exists() else {}
    archive=ROOT/'store'/'annual_filings.json'
    history=json.loads(archive.read_text()) if archive.exists() else {}
    session=requests.Session()
    pending=set(ciks)
    for symbol,cik in ciks.items():
        url=f'https://data.sec.gov/api/xbrl/companyfacts/CIK{int(cik):010d}.json'
        try:
            r=session.get(url,timeout=(6,25),headers={'User-Agent':os.environ.get('SEC_USER_AGENT','Vista asset research (local individual) financial results viewer'),'Accept-Encoding':'gzip, deflate'})
            r.raise_for_status()
            doc=r.json()
            if int(doc['cik'])!=int(cik):raise ValueError('CIK mismatch')
            entries=filed_history(doc)
            if entries:
                history[symbol]=entries
                save(archive,history)
            x=extract(doc,url,symbol)
            data[symbol]=x
            save(out,data)
            pending.discard(symbol)
            print(symbol,x['period'],x['filing'],x['bookPerShare'],flush=True)
        except Exception as e:
            print(symbol,str(e)[:140],flush=True)
            if isinstance(e,requests.HTTPError) and e.response.status_code in (429,403):break
        time.sleep(.5)
    if report_missing(filings=pending): raise SystemExit(1)
