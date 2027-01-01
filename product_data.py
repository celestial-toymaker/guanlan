"""Latest public price/earnings and trailing distribution snapshots for listed funds.
Best effort. No imputation from today's fundamentals into a historical cross section.
"""
from __future__ import annotations
import json,os,requests,time,datetime as dt,re,math
from pathlib import Path
from html.parser import HTMLParser
from source_status import report_missing
BASE=Path(__file__).resolve().parent
OUT=BASE/'store'/'products.json'
class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.drop=0;self.parts=[]
    def handle_starttag(self,tag,attrs):
        if tag in ('style','script','svg'):self.drop+=1
    def handle_endtag(self,tag):
        if tag in ('style','script','svg'):self.drop-=1
    def handle_data(self,d):
        if not self.drop and d.strip():self.parts.append(d.strip())
def parse(content,code,url,stamp):
    p=Page();p.feed(content)
    s=' '.join(' '.join(p.parts).split())
    if '('+code+')' not in s[:1450] or 'USD' not in s[:1450]:raise ValueError('代码或货币未核实')
    pe=re.search(r'\bPE Ratio ([\d.,]+|n/a)\b',s)
    div=re.search(r'\bDividend \$([0-9,.]+) *\( *([\d.]+)% *\)',s)
    closed=re.search(r'At close: ([A-Za-z]+ \d{1,2}, \d{4})',s)
    if closed is None:closed=re.search(r'([A-Z][a-z]{2} \d{1,2}, \d{4}), \d{1,2}:\d{2} PM E[DS]T - Market closed',s)
    if closed is None:raise ValueError('缺少报价日期')
    on=dt.datetime.strptime(closed[1],'%b %d, %Y').date()
    if (stamp.date()-on).days not in range(0,11):raise ValueError('日期过旧')
    def number(x,cap):
        if not x or x=='n/a':return None
        v=float(x.replace(',',''))
        return v if 0<v<cap else None
    v=number(pe[1],1500) if pe else None
    pay=number(div[2],50) if div else None
    if v is None and pay is None:raise ValueError('无适用字段')
    return {'symbol':code,'asOf':on.isoformat(),'retrieved':stamp.isoformat(timespec='seconds'),
            'pe':v,'distribution':pay,'paid':number(div[1],1000) if div else None,'url':url}
def main():
    saved=json.loads(OUT.read_text()) if OUT.exists() else {}
    groups=json.loads((BASE/'symbols.json').read_text())
    symbols=groups['fund']+groups['bond']+groups['reit']
    fail=0;session=requests.Session()
    today=dt.datetime.now(dt.timezone.utc).date().isoformat()
    pending={s for s in symbols if saved.get(s,{}).get('retrieved','')[:10]!=today}
    for code in symbols:
        now=dt.datetime.now(dt.timezone.utc)
        old=saved.get(code,{})
        if code not in pending:continue
        typ='stocks' if code in groups['reit'][5:] else 'etf'
        url='https://stockanalysis.com/'+typ+'/'+code.lower()+'/'
        try:
            response=session.get(url,timeout=(5,12))
            response.raise_for_status()
            v=parse(response.content.decode('utf-8','replace'),code,url,now)
            if v['asOf']<old.get('asOf',''):raise ValueError('报价日倒退')
            saved[code]=v
            tmp=OUT.with_suffix('.tmp');tmp.write_text(json.dumps(saved,separators=(',',':')))
            os.replace(tmp,OUT)
            pending.discard(code)
            print(code,v['asOf'],v['pe'],v['distribution'],flush=True)
            fail=0
        except (ValueError,requests.RequestException) as e:
            fail+=1
            print(code,str(e)[:110],flush=True)
            if fail>=5 or isinstance(e,requests.HTTPError) and e.response.status_code in (403,429):break
        time.sleep(.9)
    print('Done',len(saved),'of',len(symbols),'issues',len(pending))
    if report_missing(products=pending):raise SystemExit(1)
if __name__=='__main__':main()
