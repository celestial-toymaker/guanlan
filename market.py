"""观澜 · clean the actual closes, compute total return and common-date scores.
The current public source files stay outside the HTTP document root.
"""
from __future__ import annotations
import csv, json, os, platform, math, datetime as dt, functools, time
from pathlib import Path
from collections import Counter, defaultdict
from itertools import combinations
import numpy as np
import pandas as pd
import exchange_calendars as xc

ROOT=Path(__file__).resolve().parent
STORE=ROOT/'store'
CURRENCIES=['USD','CNY','HKD','KRW','EUR','JPY']
TERMS={'short':(3,6,[28,14,23,15,8,12]),'mid':(12,12,[21,17,22,13,20,7]),'long':(36,36,[10,17,24,10,34,5])}
MARKET={'us':'US','hk':'HK','kr':'KR','crypto':'CR'}
CATEGORY={'us':'股票','kr':'股票','hk':'股票','fund':'股票基金','bond':'债券','commodity':'商品','reit':'房地产','crypto':'加密资产'}
EXTRA={'069500.KS':'KODEX 韩国 200','2800.HK':'盈富基金'}
CALENDAR={'US':'XNYS','KR':'XKRX','HK':'XHKG'}
VERSION='2027.01.01-v2'
def load(path, default=None):
    if not path.is_file():
        if default is not None:return default
        raise FileNotFoundError(path)
    return json.loads(path.read_text())
def epoch(d):return int((dt.date.fromisoformat(str(d)[:10])-dt.date(1970,1,1)).days)
def date(i):return (dt.date(1970,1,1)+dt.timedelta(days=int(i))).isoformat()
@functools.lru_cache(512)
def month_before(day,m):
    return epoch((pd.Timestamp(date(day))-pd.DateOffset(months=m)).date())
def num(x,n=6):
    return round(float(x),n) if x is not None and math.isfinite(x) else None
def norm(s):return s.strip().upper().replace('BRK.B','BRK-B')
def source(d):
    return {k:d.get(k) for k in ['name','source','exchange','note','adjustment','currency','lotUrl','lotAsOf','lotURL','secondaryUrl','quoteType'] if d.get(k)} | {'url':d.get('reference',d['url'])}
def pct(a,b):
    return (a/b-1)*100 if b and math.isfinite(b) else None
def points(raw):
    """Average ranks for ties, full precision until the last display step."""
    a=np.asarray(raw,dtype=float)
    if len(a)<2:return np.full_like(a,np.nan)
    return (pd.Series(a).rank(method='average').to_numpy()-1)*100/(len(a)-1)
def rank(scores):
    return pd.Series(scores).rank(method='min',ascending=False).astype('int').tolist()
def group_code(g,s):
    if s=='0823.HK':return 'hk'
    return g
def benchmark(g,s,sector):
    if g=='us':return 'SPY'
    if g=='kr':return '069500.KS'
    if g=='hk':return '2800.HK'
    if g=='fund':
        if s=='SPY':return 'VTI'
        if sector in ('全球股票','单一市场'):return 'ACWI' if s=='VT' else 'VT'
        return 'SPY'
    if g=='bond':return 'AGG' if s=='BND' else 'BND'
    if g=='commodity':return 'DBC' if s in ['GLD','GSG'] else ('GLD' if sector=='实物贵金属' else 'GSG')
    if g=='crypto':return 'BTC-USD' if s!='BTC-USD' else 'ETH-USD'
    return 'REET' if s in ('VNQ','VNQI') else 'VNQ'

def duration_est(s):
    # Approximate years for a +100 bp rate shock only. These are assumptions.
    for years,seq in [(.15,'BIL SGOV FLOT'),(.5,'SHV'),(2,'SHY BSV VCSH STIP'),(4.5,'IEI'),(7.5,'IEF'),(16,'TLT'),(24,'EDV'),(13,'BLV VCLT'),(6,'GOVT BND AGG BIV MBB VCIT VWOB EMB BNDX MUB VTEB'),(8,'TIP LQD BWX'),(3.5,'HYG JNK USHY ANGL')]:
        if s in seq.split():return years
    return None
def family(s,cat,sector):
    for key,seq in {'美股大盘':'VTI SPY RSP DIA','美股成长':'VUG QQQ','美股小盘':'IWM VB','全球股票':'VT ACWI','海外股票':'VXUS VEA EFA','新兴市场':'VWO EEM','红利股':'VIG SCHD','短期国债':'BIL SHV SGOV','综合债券':'AGG BND','信用债':'JNK HYG USHY ANGL','新兴市场债':'VWOB EMB','市政债':'VTEB MUB','黄金':'GLD IAU','综合商品':'DBC PDBC GSG','美国房产':'VNQ SCHH XLRE','抗通胀债':'TIP STIP'}.items():
        if s in seq.split():return key
    return s

@functools.lru_cache(8)
def trading_days(code,first,last):
    if code=='CR':return np.arange(first,last+1)
    cal=xc.get_calendar(CALENDAR[code])
    days=cal.sessions_in_range(date(first),date(last)).to_numpy('datetime64[D]').astype(int)
    # KRX announced the reinstated July 17 holiday in 2026, ahead of calendar package updates.
    if code=='KR':days=days[days!=epoch('2026-07-17')]
    return days
def check_series(item, end):
    series=item['rows']
    d=np.array([epoch(r[0]) for r in series],int)
    c=np.array([r[1] for r in series],float)
    p=np.array([r[2] for r in series],float)
    v=np.array([r[3] for r in series],float)
    if np.any(np.diff(d)<=0) or not np.isfinite(p).all() or not np.isfinite(c).all():raise ValueError('无效价格或日期')
    if not item['symbol'].startswith('RATE_') and (min(c)<=0 or min(p)<=0):raise ValueError('价格非正')
    n=np.searchsorted(d,end,'right')
    if n<1: raise ValueError('没有已收盘行情')
    return d[:n],c[:n],p[:n],v[:n]
def lookup(x,y,ts,max_gap=9):
    ts=np.asarray(ts)
    ix=np.searchsorted(x,ts,'right')-1
    return np.where((ix>=0)&(ts-x[ix]<=max_gap),y[ix],np.nan)
def sample(y,n=65):
    # Use extrema inside buckets to preserve peaks when reducing a sparkline.
    if len(y)<=n:return np.round(y,5).tolist()
    buckets=np.array_split(y[1:-1],(n-2)//2)
    a=[y[0]]
    for b in buckets:
        i,j=sorted([int(b.argmin()),int(b.argmax())]);a.extend((b[i],b[j]))
    return np.round(a+[y[-1]],5).tolist()
def drawdown(d,p):
    high=np.maximum.accumulate(p)
    dd=p/high-1
    trough=int(np.argmin(dd))
    peak=int(np.argmax(p[:trough+1]))
    recovery=np.flatnonzero(p[trough:]>=p[peak])
    return {'dd':num(-100*dd[trough]),'peak':date(d[peak]),'trough':date(d[trough]),
            'recover':date(d[trough+recovery[0]]) if len(recovery) else None,
            'gap':num(max(0,100*(1-p[-1]/p[peak]))),'peakValue':num(p[peak]/p[0]),'lowValue':num(p[trough]/p[0])}
def accel(matrix,device='auto'):
    """GPU gives a parallel correlation matrix, CPU double checks every pair."""
    centered=matrix-matrix.mean(axis=1,keepdims=True)
    lengths=np.linalg.norm(centered,axis=1,keepdims=True)
    u=centered/np.where(lengths>1e-14,lengths,1)
    cpu=u@u.T
    apple=platform.system()=='Darwin' and platform.machine()=='arm64'
    backend=np.__config__.CONFIG.get('Build Dependencies',{}).get('blas',{}).get('name','') if hasattr(np.__config__,'CONFIG') else ''
    note={'device':'Apple Silicon · Accelerate' if apple and 'accelerate' in backend else 'CPU · '+backend,'arch':platform.machine(),'reason':'','error':None}
    if device=='cpu':
        note['reason']='本次指定 CPU'
        return cpu,note
    try:
        import torch
        gpu=device
        if device=='auto':gpu='mps' if apple else 'cuda'
        if gpu=='mps' and not torch.backends.mps.is_available():raise RuntimeError('Metal / MPS 不可用')
        if gpu=='cuda' and not torch.cuda.is_available():raise RuntimeError('CUDA 不可用')
        with torch.no_grad():
            t=torch.as_tensor(u.copy(),device=gpu,dtype=torch.float32)
            alt=(t@t.T).cpu().numpy()
        delta=float(np.max(np.abs(cpu-alt)))
        if not math.isfinite(delta) or delta>1e-5:raise RuntimeError('精度复核超出容差')
        note.update(device='Apple Silicon · Metal / MPS' if gpu=='mps' else 'NVIDIA · CUDA',error=delta)
        near_boundary=(np.abs(np.abs(cpu)-.5)<1e-5)|(np.abs(cpu-.8)<1e-5)
        return np.where((np.abs(cpu-alt)>1e-7)|near_boundary,cpu,alt),note
    except (ImportError,RuntimeError,MemoryError,NotImplementedError,AssertionError,OSError) as e:
        note['reason']=('未安装 PyTorch' if isinstance(e, ImportError) else str(e)[:95])+'，使用 CPU 双精度'
        return cpu,note

class Market:
    def __init__(self, asof=None, folder=STORE,device='auto'):
        self.store=folder
        self.device=device
        self.asof=asof or (dt.datetime.now(dt.timezone.utc).date()-dt.timedelta(days=1)).isoformat()
        self.end=epoch(self.asof)
        self.groups=load(ROOT/'symbols.json')
        self.names={k:cat for cat,seq in self.groups.items() for k in seq}
        with open(ROOT/'assets.psv',encoding='utf8') as f: self.cards={v['symbol']:v for v in csv.DictReader(f,delimiter='|')}
        assert set(self.cards)==set(self.names) and 200<=len(self.names)<=300
        self.headers={}
        self.values={}
        self.issues={}
        self.validity={}
        self.fund=load(folder/'funds.json',{})
        self.facts=load(folder/'fundamentals.json',{}) | load(folder/'asia_facts.json',{})
        self.lots=load(folder/'asia_lots.json',{})
        self.fx={}
        self.fee={}
        self.schedule={k:trading_days(k,self.end-365*9,self.end) for k in ['CR','HK','KR','US']}
        raw=folder/'raw'
        for s in list(self.names)+list(EXTRA)+['USD'+c for c in CURRENCIES[1:]]+['RATE_'+c for c in CURRENCIES]:
            try:
                obj=load(raw/(s+'.json'))
                if obj['symbol']!=s:raise ValueError('代码不一致')
                self.values[s]=check_series(obj,self.end)
                obj.pop('rows')
                self.headers[s]=obj
            except (ValueError,OSError,KeyError,TypeError,IndexError) as exc:
                self.issues[s]='历史数据缺失或格式异常'
        self.index=[]
        self.overlap={}
        self.fund_map={}
        self._identity()
        self._validate()
        self._overlap()
    def _identity(self):
        for i,(s,k) in enumerate(self.names.items()):
            r=self.headers.get(s,{})
            card=self.cards[s]
            market=MARKET.get(k,'US')
            sector=card['sector']
            fund=self.fund.get(s,{})
            isfund=k in ['fund','commodity','bond'] or k=='reit' and s in self.groups['reit'][:5]
            lot=self.lots.get(s) if market=='HK' else (r.get('lot') if market=='CR' else 1)
            item=dict(card,index=i,group=k,category=CATEGORY[k],market=market,sector=sector,ccy=r.get('currency','USD'),
                 english=r.get('name',s),exchange=r.get('exchange',market),lot=lot,minUSD=r.get('minUSD',0),
                 family=family(s,k,sector),fund=isfund,fee=fund.get('fee'),holdingDate=fund.get('asOf'),
                 duration=duration_est(s),bench=benchmark(k,s,sector),riskType='股' if k in ('us','kr','hk','fund') else CATEGORY[k],
                 mark=(ROOT/'public'/'marks'/(s+'.png')).exists())
            if s=='0823.HK':item['riskType']='房地产'
            if s in self.values:
                d,c,p,v=self.values[s]
                item.update(latest=date(d[-1]),close=num(c[-1],8),nativeChange=num(pct(c[-1],c[-2])) if len(c)>1 else None,
                     dailyVolume=num(np.nanmedian(c[-20:]*v[-20:]),0) if np.isfinite(v[-20:]).any() else None,
                     first=date(d[0]),n=len(d),feed=r.get('source'))
            self.index.append(item)
    def _validate(self):
        for z in self.index:
            s=z['symbol']
            self.validity[s]={}
            if s not in self.values:continue
            d,c,p,v=self.values[s]
            cal=self.schedule[z['market']]
            if d[-1]<cal[-1]:self.issues[s]='等待 '+date(cal[-1])+' 收盘价'
            if self.headers[s].get('adjustment')!='total':self.issues[s]='分红或拆股未核实'
            for term,(trend,risk,w) in TERMS.items():
                start=month_before(self.end,risk)
                days=cal[cal>start]
                missing=days[~np.isin(days,d)]
                explained=(s=='207940.KS') & (missing>=epoch('2025-10-30')) & (missing<=epoch('2025-11-21'))
                gap=len(missing[~explained])
                msg=''
                if len(days)<10 or d[0]>start or len(missing)>len(days)*.05:msg='该期限历史覆盖不足 95%'
                elif gap:msg='有 '+str(gap)+' 个交易日待核实'
                self.validity[s][term]=(msg,len(missing),len(days))
    def _overlap(self):
        for x in self.index:
            s=x['symbol']
            if x['fund']:
                f=self.fund.get(s,{})
                if not f.get('holdings') or f.get('scope') in ['commodity','unidentified']:continue
                h=defaultdict(float)
                for sym,_,p in f['holdings']:
                    if p and p>0:h[norm(sym)]+=p
                if h:self.fund_map[s]=dict(h)
            elif x['market']!='CR':self.fund_map[s]={s:100.}
        for a,b in combinations(self.index,2):
            sa=a['symbol'];sb=b['symbol']
            if sa not in self.fund_map or sb not in self.fund_map or not (a['fund'] or b['fund']):continue
            ha,hb=self.fund_map[sa],self.fund_map[sb]
            common=ha.keys() & hb.keys()
            w=sum(min(ha[k],hb[k]) for k in common)
            if w>0:self.overlap[sa+'|'+sb]=num(w,4)
    def factor(self,ccy,d):
        if ccy=='USD':return np.ones_like(d,dtype=float)
        if 'USD'+ccy not in self.values:return np.full_like(d,np.nan,dtype=float)
        t,_,p,_=self.values['USD'+ccy]
        return lookup(t,p,d,6)
    def convert(self,ccy):
        out={}
        for s in list(self.names)+list(EXTRA):
            if s not in self.values:continue
            d,c,a,v=self.values[s]
            native=self.headers[s]['currency']
            fx=self.factor(ccy,d)/self.factor(native,d) if native!=ccy else np.ones_like(a)
            p=a*fx*c[-1]/a[-1]
            out[s]=(d,p,fx)
        return out
    def build(self,ccy,with_study=False,*,members=None):
        series=self.convert(ccy)
        rate='RATE_'+ccy
        rd,_,rp,_=self.values[rate]
        if rd[-1]<self.end-14:raise ValueError('短期利率过期 '+ccy)
        weeks=np.arange(self.end-7*156,self.end+1,7)
        from scoring import Panel
        panel=Panel(self,series,rd,rp,ccy)
        cash=panel.cash_between(weeks[:-1]-panel.start,weeks[1:]-panel.start)
        matrix=[]
        items=[];details={};per_day={}
        for item in self.index:
            x=dict(item,stats={},issue=self.issues.get(item['symbol'],''))
            s=x['symbol'];items.append(x)
            if s not in series:
                x['stats']={k:{'issue':x['issue'] or '行情缺失'} for k in TERMS}
                x['pairReady']=False
                matrix.append(np.full(104,np.nan));continue
            d,p,fx=series[s]
            d0,c,adj,v=self.values[s]
            x['price']=num(p[-1],8)
            x['fx']=num(fx[-1],9)
            x['daily']=num(pct(p[-1],p[-2])) if len(p)>1 else None
            if not np.isfinite(p[-1]):x['issue']='汇率不可用'
            wk=lookup(d,p,weeks,6)
            returns=wk[1:]/wk[:-1]-1
            recent=returns[-104:]
            coverage=np.isfinite(recent).sum()
            x['pairReady']=bool(coverage>=99)
            matrix.append(recent)
            for term,(trend,risk,weight) in TERMS.items():
                warning,missing,expected=self.validity[s][term]
                j=max(0,d.searchsorted(month_before(self.end,risk),'right')-1)
                k=max(0,d.searchsorted(month_before(self.end,trend),'right')-1)
                l=max(0,d.searchsorted(month_before(self.end,1),'right')-1) if term=='mid' else len(d)-1
                window={'short':26,'mid':52,'long':156}[term]
                a=p[j:]
                wt=returns[-window:]-cash[-window:]
                wt=wt[np.isfinite(wt)]
                msg=x['issue'] or warning
                if not np.isfinite(a).all():msg='汇率历史不完整'
                if len(wt)<window*.95 or len(wt)<2 or np.std(wt,ddof=1)<1e-12:msg=msg or '有效周收益不足'
                if msg:
                    x['stats'][term]={'issue':msg,'missing':missing}
                    continue
                annual=365 if x['group']=='crypto' else 252
                total=pct(p[-1],p[k])
                strength=pct(p[l],p[k]) if term!='long' else ((p[-1]/p[k])**(1/3)-1)*100
                daily=a[1:]/a[:-1]-1
                sharpe=wt.mean()/wt.std(ddof=1)*math.sqrt(52)
                loss=drawdown(d[j:],a)
                sd=np.std(daily,ddof=1)*math.sqrt(annual)*100
                val={'ret':num(total),'strength':num(strength),'sharpe':num(sharpe,9),'vol':num(sd),'weeks':len(wt),
                     'start':date(d[k]),'to':date(d[l]),'riskStart':date(d[j]),'missing':missing,'expected':expected,
                     'logvol':num(np.std(np.diff(np.log(a)),ddof=1)*math.sqrt(annual)*100),
                     'cashMean':num(100*wt.mean()),'cashStd':num(100*wt.std(ddof=1)),
                     'worst':num(min(daily)*100),'best':num(max(daily)*100),'n':len(daily),
                     'up':num(100*np.mean(daily>0)),'spark':sample(p[k:]/p[k]*100),**loss}
                x['stats'][term]=val
            if not np.isfinite(p[-1]):continue
            ok=np.isfinite(p)
            use=ok & (d>=month_before(self.end,61))
            fund=self.fund.get(s,{})
            fact=dict(self.facts.get(s) or {})
            if fact.get('bookPerShare') and fact['bookPerShare']>0:
                fact['pb']=num(c[-1]/fact['bookPerShare'],3)
            details[s]={'dates':d[use].tolist(),'values':np.round(p[use],9).tolist(),'native':np.round(c[use],8).tolist(),
                  'adjusted':np.round(adj[use],8).tolist(),'source':source(self.headers[s]),'fund':dict(fund,holdings=fund.get('holdings',[])[:12]),
                  'fact':fact,'n':len(d)}
        for s in EXTRA:
            if s not in series:continue
            d,p,fx=series[s]
            use=(d>=month_before(self.end,61))&np.isfinite(p)
            details[s]={'dates':d[use].tolist(),'values':np.round(p[use],9).tolist(),'name':EXTRA[s],'source':source(self.headers[s])}
        policy=panel.publish(items,details)
        mat=np.array(matrix)
        missing=~np.isfinite(mat)
        cor,acc=accel(np.nan_to_num(mat),self.device)
        for i in np.flatnonzero(missing.any(axis=1)):
            for j in range(len(items)):
                both=~(missing[i]|missing[j])
                cor[i,j]=cor[j,i]=np.corrcoef(mat[i,both],mat[j,both])[0,1] if both.sum()>=99 and mat[i,both].std()>0 and mat[j,both].std()>0 else -2
        methods={'rates':source(self.headers[rate])|{'last':date(rd[-1]),'pct':num(rp[-1])},
                 'fx':{curr:source(self.headers['USD'+curr])|{'last':date(self.values['USD'+curr][0][-1]),'value':num(self.values['USD'+curr][2][-1],8)} for curr in CURRENCIES[1:] if 'USD'+curr in self.values}}
        model={'assets':items,'asOf':self.asof,'currency':ccy,'version':VERSION,'terms':TERMS,'extra':EXTRA,'method':methods,'engine':acc,'policy':policy,
               'calendar':{k:date(v[-1]) for k,v in self.schedule.items()},
               'counts':{k:sum(bool(m['stats'].get(k,{}).get('rank')) for m in items) for k in TERMS}}
        # Empirical density: same domain and ordinate across the full universe, even for outliers.
        if with_study:
            from study import study
            model['study']=study(panel,members)
        return model,details,{'cor':np.round(np.clip(cor,-2,1),12).tolist(),'overlap':self.overlap,
                              'weeks':[[num(v,10) for v in row] for row in mat]}
