"""Daily Treasury rates from the Federal Reserve Board, via FRED. Never use future readings."""
from pathlib import Path
import os, datetime as dt, requests, json, csv, io, math, concurrent.futures

ROOT=Path(__file__).resolve().parent
PATH=ROOT/'store'/'environment.json'
NAMES={'DGS2':'美国两年期国债收益率','DGS10':'美国十年期国债收益率','DFII10':'美国十年期通胀保值国债实际收益率'}
def download(key):
    r=requests.get('https://fred.stlouisfed.org/graph/fredgraph.csv',
                   params={'id':key,'cosd':'2016-01-01'},timeout=(7,28))
    r.raise_for_status()
    rows=csv.reader(io.StringIO(r.content.decode('utf-8-sig')))
    dates,code=next(rows)
    if code!=key:raise ValueError('利率代码不匹配')
    now=dt.datetime.now(dt.timezone.utc)
    values=[]
    for d,v in rows:
        if v in ('','.'):continue
        if dt.date.fromisoformat(d)>=now.date():continue
        if values and values[-1][0]>=d:raise ValueError('日期无序')
        if not math.isfinite(float(v)) or not -15<float(v)<50:raise ValueError('利率异常')
        values.append([d,float(v)])
    if len(values)<2000 or dt.date.fromisoformat(values[-1][0])<now.date()-dt.timedelta(days=12):
        raise ValueError('利率不完整或滞后')
    return {'name':NAMES[key],'url':'https://fred.stlouisfed.org/series/'+key,
            'fetched':now.isoformat(timespec='seconds'),'rows':values}
def main():
    data=json.loads(PATH.read_text()) if PATH.is_file() else {}
    errors=[]
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        jobs={k:pool.submit(download,k) for k in NAMES}
        for k,j in jobs.items():
            try:
                new=j.result()
                if k in data and new['rows'][-1][0]<data[k]['rows'][-1][0]:raise ValueError('比现有数据旧')
                data[k]=new
                print(k,len(new['rows']),new['rows'][-1],flush=True)
            except Exception as e:errors.append(k);print(k,str(e)[:130])
    if data:
        tmp=PATH.with_suffix('.tmp')
        tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))
        os.replace(tmp,PATH)
    if errors:raise SystemExit(1)
if __name__=='__main__':main()
