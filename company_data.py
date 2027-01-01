"""Cross-check valuation and cash flow using dated trailing facts. Forward PE is only for separate scenarios."""
import time,requests,re,datetime as dt,os,json
from product_data import BASE,Page
from source_status import report_missing
OUT=BASE/'store'/'companies.json'
FIELDS={'Earnings Yield':'ep','FCF Yield':'fcf','Dividend Yield':'distribution',
        'Return on Equity (ROE)':'roe','Return on Invested Capital (ROIC)':'roic',
        'Debt / EBITDA':'debt','Price/FFO Ratio':'pffo','PB Ratio':'pb',
        'Interest Coverage':'cover','Shares Change (YoY)':'shares','Forward PE':'forwardPE'}
def parse(code,link,raw,now):
    page=Page();page.feed(raw)
    s=' '.join(' '.join(page.parts).split())
    key=code.split('.')[0].replace('-','.')
    exchange='HKG:' if code.endswith('.HK') else 'KRX:' if code.endswith('.KS') else ''
    unit={'HKG:':'HKD','KRX:':'KRW','':'USD'}[exchange]
    if '('+exchange+key+')' not in s[:1200] or unit not in s[:1200]:
        raise ValueError('代码或币种与本机记录不一致')
    calendar=re.search(r'([A-Z][a-z]{2} \d{1,2}, \d{4}), \d{1,2}:\d{2} [AP]M (?:HKT|KST|E[DS]T)',s[:1230])
    if not calendar:raise ValueError('无法确认最新交易日')
    day=dt.datetime.strptime(calendar[1],'%b %d, %Y').date()
    if not 0<=(now.date()-day).days<=10:raise ValueError('数据已过期')
    values={}
    for name,k in FIELDS.items():
        match=re.search(r' '+re.escape(name)+r' ([-+]?[0-9][\d,.]*)(%?)(?= )',s)
        if not match:continue
        y=float(match[1].replace(',',''))
        if k in ('debt','cover','pffo','pb','forwardPE'):
            if match[2] or y<=0 or y>10000:continue
        elif match[2]!='%' or abs(y)>2000:continue
        values[k]=y
    if not link.endswith('/statistics/'):
        # The secondary listing has no comparable trailing yield field. Its
        # forward estimates are suitable for the illustration only.
        distribution=re.search(r' Dividend [\d,.]+ \(([\d.]+)%\)',s)
        values={k:v for k,v in values.items() if k=='forwardPE'}
        if distribution and 0<=float(distribution[1])<=100:values['distribution']=float(distribution[1])
        if not values:raise ValueError('没有可核实的预估资料')
    elif not (values.keys()-{'forwardPE'}):raise ValueError('没有可比资料')
    return {'symbol':code,'url':link,'asOf':day.isoformat(),'retrieved':now.isoformat(timespec='seconds'),'currency':unit,'schema':2,**values}
def main():
    saved=json.loads(OUT.read_text()) if OUT.is_file() else {}
    g=json.loads((BASE/'symbols.json').read_text())
    symbols=g['reit'][5:]+g['hk']+g['kr']+g['us']
    fail=0
    today=dt.datetime.now(dt.timezone.utc).date().isoformat()
    pending={s for s in symbols if saved.get(s,{}).get('schema')!=2 or saved.get(s,{}).get('retrieved','')[:10]!=today}
    session=requests.Session()
    for code in symbols:
        now=dt.datetime.now(dt.timezone.utc)
        old=saved.get(code,{})
        if code not in pending:continue
        loc='quote/hkg/' if code.endswith('.HK') else 'quote/krx/' if code.endswith('.KS') else 'stocks/'
        url='https://stockanalysis.com/'+loc+code.lower().split('.')[0].replace('-','.')+'/statistics/'
        try:
            res=session.get(url,timeout=(5,14))
            if res.status_code==404 and code.endswith('.HK'):
                url=url.removesuffix('statistics/')
                res=session.get(url,timeout=(5,14))
            res.raise_for_status()
            v=parse(code,url,res.content.decode('utf-8','replace'),now)
            if v['asOf']<old.get('asOf',''):raise ValueError('报价日倒退')
            saved[code]=v
            tmp=OUT.with_suffix('.tmp');tmp.write_text(json.dumps(saved,separators=(',',':')))
            os.replace(tmp,OUT)
            pending.discard(code)
            print(code,v['asOf'],len(v)-6,flush=True)
            fail=0
        except (ValueError,requests.RequestException) as e:
            fail+=1
            print(code,str(e)[:110],flush=True)
            if fail>=5 or isinstance(e,requests.HTTPError) and e.response.status_code in (403,429):break
        time.sleep(1.)
    print('Coverage',len(saved),'of',len(symbols),'missing',len(pending))
    if report_missing(companies=pending):raise SystemExit(1)
if __name__=='__main__':main()
