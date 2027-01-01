"""One analytic engine for the current cross-section and each dated replay.
All price, volume, FX, cash and macro features are sliced at the signal.
The price-only replay never uses today's accounting, holdings or product snapshots.
"""
from __future__ import annotations
import math, warnings
from collections import defaultdict
import numpy as np
from market import date,epoch,month_before,num,lookup,points,rank,load,TERMS,EXTRA
from basis import build_profiles

WINDOW={'short':(26,4,1,3,0),'mid':(52,13,6,12,1),'long':(156,52,12,36,0)}
OLD={'short':[50,25,25],'mid':[35,35,30],'long':[20,40,40]}
LABELS=['涨幅和起伏','换个时间买入','下跌时的表现','市场压力','品种特点','成交情况']
DIMENSIONS={'过去表现':(0,1),'风险控制':(2,3),'未来投资价值':(4,),'交易便利性':(5,)}

def dimension_scores(stats,weights):
    """An exact change of coordinates. Contributions still sum to the published total."""
    result=[]
    for name,ids in DIMENSIONS.items():
        w=sum(weights[i] for i in ids)
        def weighted(field):return sum(stats[field][i]*weights[i] for i in ids)/w
        result.append(dict(name=name,weight=w,score=round(weighted('parts'),7),
                           support=round(weighted('coverage'),5)))
    if abs(sum(d['score']*d['weight'] for d in result)/100-stats['score'])>1e-5:
        raise ValueError('四项评分与综合分不一致')
    return result
RISK_NAMES=['全球股市下跌','实际利率上升','通胀预期上升','高息债券走弱']
GROUP_NAMES={'us':'美国个股','hk':'香港个股','kr':'韩国个股','crypto':'加密现货','fund':'股票基金','bond':'债券基金','commodity':'商品产品','reit':'房地产'}
MIN_ANNUAL=.03

def div(a,b):
    with np.errstate(invalid='ignore',divide='ignore'):
        return np.asarray(a)/np.asarray(b)
def finite(a):return np.isfinite(a)
def bounds(a):return 50+50*np.tanh(np.asarray(a)/1.5)
def worst_mean(x,q):
    """Fractionally weighted upper q mass of an empirical distribution, omitting NaNs."""
    valid=finite(x)
    ordered=-np.sort(-np.where(valid,x,np.nan),axis=1)
    mass=q*valid.sum(axis=1)
    fractions=np.clip(mass[:,None]-np.arange(x.shape[1]),0,1)
    return div(np.nansum(ordered*fractions,axis=1),mass)
def hac(y):
    """Newey-West LRV. Lags on the original time grid, never join across missing weeks."""
    n=finite(y).sum(axis=1)
    centered=np.nan_to_num(y-np.nanmean(y,axis=1)[:,None])
    var=div((centered**2).sum(axis=1),n)
    lr=var.copy()
    for lag in range(1,5):
        lr+=2*(1-lag/5)*div((centered[:,lag:]*centered[:,:-lag]).sum(axis=1),n)
    return np.sqrt(np.maximum(lr,MIN_ANNUAL**2/52))
def percentile_matrix(a,peer):
    """Stable average ranks. Each measure is globally comparable, with a limited peer tilt."""
    glob=np.column_stack([points(col) for col in a.T])
    local=glob.copy()
    for key in np.unique(peer):
        take=peer==key
        if take.sum()>=8:
            local[take]=np.column_stack([points(col) for col in a[take].T])
    return .7*glob+.3*local
def audit_rank(parts,weights,ref):
    alt=[ref]
    for a,b in [(0,2),(2,0),(4,1),(1,4)]:
        vec=np.asarray(weights,float).copy()
        vec[a]-=5;vec[b]+=5
        alt.append(rank(parts@vec/100))
    return np.min(alt,axis=0),np.max(alt,axis=0)

class Panel:
    def __init__(self,m,series,rd,rp,ccy):
        self.m=m;self.ccy=ccy
        self.syms=list(m.names);self.n=len(self.syms)
        self.all=self.syms+list(EXTRA)
        self.pos={s:i for i,s in enumerate(self.all)}
        self.start=month_before(m.end,111)-30
        self.ts=days=np.arange(self.start,m.end+1)
        self.size=N=len(days)
        self.group=np.array(['reit' if x['symbol']=='0823.HK' else x['group'] for x in m.index])
        self.bench=np.array([self.pos[x['bench']] for x in m.index])
        def empty():return np.full((self.n,N),np.nan)
        self.levels=np.full((len(self.all),N),np.nan)
        self.px=empty();self.daily=empty();self.dollar=empty();self.ill=empty()
        self.traded=np.zeros((self.n,N),bool)
        self.expected=np.zeros_like(self.traded)
        self.usd={};self.bonds={}
        self.fx_valid=np.ones_like(self.traded)
        for i,s in enumerate(self.all):
            if s not in series:continue
            d,p,fx=series[s]
            self.levels[i]=lookup(d,p,days,6)
            if i>=self.n:continue
            inrange=(d>=days[0])&(d<=days[-1])
            js=d[inrange]-self.start
            self.traded[i,js]=True
            self.fx_valid[i,js]=finite(p[inrange])
            self.expected[i]=np.isin(days,m.schedule[m.index[i]['market']])
            self.daily[i,js]=np.r_[np.nan,p[1:]/p[:-1]-1][inrange]
            self.px[i,js]=p[inrange]
            _,c,adj,v=m.values[s]
            native=m.headers[s]['currency']
            fxnative=m.factor(native,d)
            notional=c*v/fxnative
            value=np.where(notional>0,notional,np.nan)
            self.dollar[i,js]=value[inrange]
            self.ill[i,js]=div(np.r_[np.nan,np.abs(adj[1:]/adj[:-1]-1)]*1e6,value)[inrange]
            if s in ('HYG','IEI','VT'):self.usd[s]=lookup(d,adj/fxnative,days,6)
            if m.names[s]=='bond':self.bonds[s]=lookup(d,adj/fxnative,days,6)
        self.rates=lookup(rd,rp,days-2,30)
        logs=np.log1p(self.rates/100)/365
        self.cash=np.r_[0,np.cumsum(np.nan_to_num(logs))]
        self.invalid=np.r_[0,np.cumsum(~finite(logs))]
        self.env=load(m.store/'environment.json',{})
        self.macro={}
        for k in ('DGS2','DGS10','DFII10'):
            rows=self.env.get(k,{}).get('rows',[])
            if rows:
                ts=np.array([epoch(z[0]) for z in rows])
                vals=np.array([z[1] for z in rows])
                self.macro[k]=lookup(ts,vals,days,9)
            else:self.macro[k]=np.full_like(days,np.nan,dtype=float)
        self.cache={};self.liquidity={};self.timing={}
    def day(self,t):return date(self.start+t)
    def cash_between(self,i,j):
        return np.where(self.invalid[j]==self.invalid[i],np.expm1(self.cash[j]-self.cash[i]),np.nan)
    def month(self,t,n):return month_before(self.start+t,n)-self.start
    def weeks(self,t,n):
        js=t-np.arange(n,-1,-1)*7
        return js,self.levels[:,js]
    def market_effect(self,t):
        # T−2 both on the left and right. No covariance with a future observation.
        if t in self.cache:return self.cache[t]
        n=self.n
        score=np.full(n,50.);evidence=np.zeros(n,dtype=bool)
        impacts=np.full((n,4),np.nan);betas=impacts.copy()
        fit=np.full(n,np.nan);validation=np.full(n,np.nan);count=np.zeros(n,dtype=int)
        w=np.full(4,.25);sd=np.full(4,np.nan);move=np.full(4,np.nan)
        m=self.macro;u=self.usd
        idx,q=self.weeks(t-2,156)
        cutoff=t-2
        if idx[0]>=0 and len(u)==3:
            y=(div(q[:n,1:],q[:n,:-1])-1-self.cash_between(idx[:-1],idx[1:]))*100
            gauges=np.vstack([np.log(u['VT'])*100,m['DFII10'],m['DGS10']-m['DFII10'],np.log(u['HYG']/u['IEI'])*100])
            f=np.diff(gauges[:,idx],axis=1).T
            move=gauges[:,cutoff]-gauges[:,cutoff-91]
            sign=np.array([-1.,1.,1.,-1.])
            keep=finite(f).all(axis=1)
            sd=np.std(f[keep],axis=0,ddof=1) if keep.sum()>2 else sd
            if keep.sum()>=130 and finite(move).all() and np.all(sd>1e-10):
                z=(f-f[keep].mean(axis=0))/sd
                w=1+np.clip(move*sign/(sd*math.sqrt(13)),0,2)
                w/=w.sum()
                by=defaultdict(list)
                for i,row in enumerate(y):
                    mask=keep&finite(row)
                    count[i]=mask.sum()
                    if count[i]>=130:by[mask.tobytes()].append(i)
                for key,rows in by.items():
                    mask=np.frombuffer(key,dtype=bool)
                    X=z[mask];X=X-X.mean(axis=0)
                    Y=y[rows,:][:,mask].T;Y=Y-Y.mean(axis=0)
                    coef=np.linalg.solve(X.T@X+.25*len(X)*np.eye(4),X.T@Y)
                    residual=Y-X@coef
                    r2=1-div(np.sum(residual**2,axis=0),np.sum(Y**2,axis=0))
                    fit[rows]=r2
                    betas[rows]=coef.T
                    impacts[rows]=coef.T*sign
                    # Check contemporaneous co-movement in the last 26 observed weeks.
                    # The validation transform is fitted only to the earlier observations.
                    raw=f[mask];train=raw[:-26];ym=y[rows,:][:,mask].T
                    norm=(raw-train.mean(axis=0))/np.maximum(train.std(axis=0,ddof=1),1e-9)
                    prior=ym[:-26].mean(axis=0)
                    U=norm[:-26]
                    coeff=np.linalg.solve(U.T@U+.25*len(U)*np.eye(4),U.T@(ym[:-26]-prior))
                    baseline=ym[-26:]-prior
                    rel=1-div(((baseline-norm[-26:]@coeff)**2).sum(axis=0),(baseline**2).sum(axis=0))
                    validation[rows]=rel
                    trust=np.clip(np.nan_to_num(rel),0,1)
                    # Effects in percentage points of a weekly return; 1 point is a soft scale.
                    score[rows]=50+50*trust*np.tanh((impacts[rows]@w)/1.)
                    evidence[rows]=finite(r2)&finite(rel)&(rel>0)
        score[~evidence]=50
        meta={'cutoff':self.day(cutoff),'from':self.day(cutoff-91),
              'inputs':[{'key':k,'name':self.env.get(k,{}).get('name',k),'url':self.env.get(k,{}).get('url'),
                         'value':num(v[cutoff]),'change':num(v[cutoff]-v[cutoff-91])} for k,v in m.items()],
              'shocks':[{'name':label,'sd':num(sd[j]),'weight':num(w[j]*100,4),'move':num(move[j])}
                        for j,label in enumerate(RISK_NAMES)],'available':bool(evidence.any())}
        result=(score,evidence,meta,impacts,fit,count,validation)
        self.cache[t]=result
        return result
    def tradability(self,t):
        if t in self.liquidity:return self.liquidity[t]
        a=self.traded[:,t-119:t+1]
        use=a&(np.cumsum(a[:,::-1],axis=1)[:,::-1]<=60)
        dollar=np.where(use,self.dollar[:,t-119:t+1],np.nan)
        ill=np.where(use,self.ill[:,t-119:t+1],np.nan)
        count=finite(ill).sum(axis=1)
        med=np.nanmedian(dollar,axis=1)
        ratio=np.nanmean(ill,axis=1)
        self.liquidity[t]=(med,ratio,count)
        return med,ratio,count
    def current_profile(self,items,details):
        t=self.size-1
        js,q=self.weeks(t,156)
        wt=div(q[:,1:],q[:,:-1])-1
        tough=(wt[self.pos['VT']]<0)&(wt[self.pos['BND']]<0)
        btc=wt[self.pos['BTC-USD']]<0
        # Only information available two days prior. Keep weekly returns on the same dates.
        prev,marks=self.weeks(t-2,156)
        breakevens=np.diff((self.macro['DGS10']-self.macro['DFII10'])[prev])
        change=div(marks[:,1:],marks[:,:-1])-1
        infl=np.flatnonzero(finite(breakevens)&(breakevens>0))
        inflation=infl[np.argsort(-breakevens[infl])[:math.ceil(.20*finite(breakevens).sum())]]
        days=self.ts[-90:]
        weekend=(days+3)%7>=5
        med,ratio,size=self.tradability(t)
        envscore,ok,env,beta,fit,count,validation=self.market_effect(t)
        if all(s in self.bonds for s in ('HYG','IEI')):
            def bond_week(s):
                a=self.bonds[s][js]
                return div(a[1:],a[:-1])-1
            dif=bond_week('HYG')-bond_week('IEI')
            if finite(dif).sum()>=130:
                bad=np.argsort(dif)[:math.ceil(.20*finite(dif).sum())]
                for x in items:
                    if x['symbol'] in self.bonds:
                        r=bond_week(x['symbol'])[bad]
                        if finite(r).sum()>=25:x['creditWeek']=num(np.nanmean(r)*100)
        eq=[i for i,x in enumerate(items) if x['group'] in ('us','hk','kr') and not x.get('issue') and x['symbol']!='0823.HK']
        above=[]
        for i in eq:
            obs=self.px[i,finite(self.px[i])]
            if len(obs)>=200:above.append(bool(obs[-1]>obs[-200:].mean()))
        env.update(breadth={'count':len(above),'above':sum(above)},validated=int(ok.sum()))
        for i,x in enumerate(items):
            s=x['symbol'];detail=details.get(s)
            if not detail:continue
            if x['group']=='commodity':
                a=wt[i,tough]
                x['crossStress']=num(np.nanmean(a)*100) if finite(a).sum()>=12 else None
                moving=change[i,inflation]
                x['inflationWeek']=num(np.nanmean(moving)*100) if finite(moving).sum()>=25 and finite(breakevens).sum()>=130 else None
            if x['group']=='crypto':
                a=wt[i,btc]
                x['btcDown']=num(np.nanmean(a)*100) if finite(a).sum()>=25 else None
                v=self.dollar[i,-90:]
                x['weekend']=num(np.nanmedian(v[weekend])/np.nanmedian(v[~weekend])) if finite(v).sum()>=80 else None
                annual=self.dollar[i,-365:]
                x['thinDays']=num(-worst_mean(-annual[None,:],.1)[0]/np.nanmedian(annual)*100) if finite(annual).sum()>=340 else None
            detail['exposures']={'impact':[num(z) for z in beta[i]],'r2':num(fit[i]),'validation':num(validation[i]),'n':int(count[i]),
                                 'available':bool(ok[i]),'dollars':num(med[i],2),'illiquidity':num(ratio[i],12),'days':int(size[i])}
        build_profiles(self.m,items,details,load(self.m.store/'products.json',{}),load(self.m.store/'companies.json',{}))
        return env
    def eligible(self,t,term):
        risk=TERMS[term][1];left=self.month(t,max(risk,13 if term=='mid' else 0))
        cal=self.expected[:,left+1:t+1]
        gaps=cal&~self.traded[:,left+1:t+1]
        missing=gaps.sum(axis=1)
        if '207940.KS' in self.pos:
            day=self.ts[left+1:t+1]
            gaps[self.pos['207940.KS'],(day>=epoch('2025-10-30'))&(day<=epoch('2025-11-21'))]=False
        valid=(missing<=cal.sum(axis=1)*.05)&(cal.sum(axis=1)>0)&~gaps.any(axis=1)
        valid&=self.fx_valid[:,left:t+1].all(axis=1)&finite(self.levels[:self.n,left])&finite(self.levels[:self.n,t])
        return valid
    def rate(self,t,term,items=None):
        """Same path for past and today. Asset-specific snapshots are neutral in historical mode."""
        with warnings.catch_warnings(),np.errstate(all='ignore'):
            warnings.simplefilter('ignore',RuntimeWarning)
            return self._rate(t,term,items)
    def _rate(self,t,term,items):
        n=self.n;size,roll,one,two,skip=WINDOW[term]
        trend,risk,w=TERMS[term]
        start=self.month(t,risk);stop=self.month(t,skip)
        valid=self.eligible(t,term)
        if items is not None:
            valid&=np.array(['issue' not in x['stats'][term] for x in items])
        js,P=self.weeks(t,size)
        A=P[:n];B=P[self.bench]
        c=self.cash_between(js[:-1],js[1:])
        excess=div(A[:,1:],A[:,:-1])-1-c
        # Use HAC only within the capped return pillar. Plain Sharpe stays available for comparison.
        adjusted=div(np.nanmean(excess,axis=1),hac(excess))*math.sqrt(52)
        sigma=np.maximum(np.nanstd(excess,axis=1,ddof=1)*math.sqrt(52),MIN_ANNUAL)
        strength=[];records=[]
        for span in (one,two):
            j=self.month(t,span+skip)
            gain=div(self.levels[:n,stop],self.levels[:n,j])-1
            cash=float(self.cash_between(j,stop))
            strength.append(div(gain-cash,sigma*math.sqrt((stop-j)/365)))
            records.append((self.day(j),self.day(stop),gain,cash))
        weekly=div(A[:,roll:],A[:,:-roll])-1
        bench=div(B[:,roll:],B[:,:-roll])-1
        cash=self.cash_between(js[:-roll],js[roll:])
        validcash=finite(weekly)&finite(cash)
        validbench=finite(weekly)&finite(bench)
        nq=validcash.sum(axis=1);nb=validbench.sum(axis=1)
        wins=((weekly>cash)&validcash).sum(axis=1)
        beats=((weekly>bench)&validbench).sum(axis=1)
        winrate=div(wins,nq)*100
        enough=nb>=.8*weekly.shape[1]
        relative=np.where(enough,div(beats,nb)*100,50)
        # Diagnose reliance on one unusually good week, with other weeks unchanged.
        ratio=(excess+c+1)/(1+c)
        compounded=np.nanprod(ratio,axis=1)
        without=div(compounded,np.nanmax(ratio,axis=1))-1
        ddays=self.daily[:,start+1:t+1]
        tradeprice=self.px[:,start+1:t+1]
        base=self.levels[:n,start:start+1]
        peaks=np.fmax.accumulate(np.column_stack((base,tradeprice)),axis=1)[:,1:]
        path=1-div(tradeprice,peaks)
        maxdd=np.maximum(0,np.nanmax(path,axis=1))
        tail=worst_mean(np.maximum(-ddays,0),.05)
        cdar=worst_mean(path,.10)
        valid&=(finite(excess).sum(axis=1)>=.95*size)&(np.nanstd(excess,axis=1,ddof=1)>1e-12)
        valid&=(nq>=.8*weekly.shape[1])&(finite(ddays).sum(axis=1)>=70)
        features=np.column_stack([*strength,adjusted,-tail,-cdar,-maxdd])
        valid&=finite(features).all(axis=1)
        ids=np.flatnonzero(valid);eligible=len(ids)
        if eligible<2:return None
        p=self.group[ids]
        signals=features[ids]
        relative_score=percentile_matrix(signals,p)
        rising=.55*bounds(signals[:,:3])+.45*relative_score[:,:3]
        momentum=rising@np.array([.35,.35,.30])
        consistency=.65*winrate[ids]+.35*relative[ids]
        protection=relative_score[:,3:]@np.array([.4,.35,.25])
        market,env_ok,meta,impacts,fit,count,validation=self.market_effect(t)
        available,illiq,quality=self.tradability(t)
        trade_ok=(quality[ids]>=48)&finite(available[ids])&finite(illiq[ids])
        ease=np.full(eligible,50.)
        if trade_ok.sum()>=2:
            active=ids[trade_ok]
            ease[trade_ok]=percentile_matrix(np.column_stack([available[active],-illiq[active]]),p[trade_ok])@np.array([.5,.5])
        basis=np.array([items[i].get('basisScore',50.) for i in ids]) if items is not None else np.full(eligible,50.)
        parts=np.column_stack((momentum,consistency,protection,market[ids],basis,ease))
        score=parts@np.array(w)/100
        if not finite(score).all():raise ArithmeticError('评分出现无效值')
        ranking=rank(score)
        # Price-only comparator: the original three rules on the same instruments and dates.
        old_move=div(self.levels[:n,stop],self.levels[:n,self.month(t,trend)])**(1/3 if term=='long' else 1)-1
        old_excess=div(A[:,1:],A[:,:-1])-(1+self.rates[js[:-1]]/100)**(7/365)
        old_sharpe=div(np.nanmean(old_excess,axis=1),np.nanstd(old_excess,axis=1,ddof=1))
        legacy=np.column_stack([points(v[ids]) for v in (old_move,old_sharpe,-maxdd)])@np.array(OLD[term])/100
        common=score-(basis-50)*w[4]/100
        if items is None:
            return {'ids':ids,'score':score,'old':legacy,'parts':parts,'core':common}
        rankold=rank(legacy);rankcore=rank(common)
        low,high=audit_rank(parts,w,ranking)
        for key in np.unique(p):
            which=np.flatnonzero(p==key)
            for i,r in zip(which,rank(score[which])):
                items[ids[i]]['stats'][term].update(peers=int(len(which)),peerRank=r if len(which)>=8 else None,peerName=GROUP_NAMES[key])
        for j,i in enumerate(ids):
            x=items[i];y=x['stats'][term]
            support=[100,100 if enough[i] else 65,100,int(env_ok[i])*100,x.get('basisSupport',0),int(trade_ok[j])*100]
            coverage=np.dot(support,w)/100
            ranges=[{'from':a,'to':b,'return':num(v[i]*100),'cash':num(r*100),'z':num(guess[i])}
                    for (a,b,v,r),guess in zip(records,strength)]
            self.timing.setdefault(x['symbol'],{})[term]=[
                [self.day(js[z]),self.day(js[z+roll]),num(weekly[i,z]*100),num(cash[z]*100),num(bench[i,z]*100),
                 bool(weekly[i,z]>cash[z])] for z in np.flatnonzero(validcash[i])]
            # Incomplete inputs cannot silently turn into free points.
            y.update(parts=np.round(parts[j],6).tolist(),rank=ranking[j],score=num(score[j],7),count=eligible,
                     subparts=np.round(np.r_[rising[j],relative_score[j,3:]],6).tolist(),
                     minRank=int(low[j]),maxRank=int(high[j]),oldRank=rankold[j],oldScore=num(legacy[j]),
                     replayRank=rankcore[j],replayScore=num(common[j]),support=num(coverage,3),coverage=support,
                     intervals=ranges,adjusted=num(adjusted[i]),annRisk=num(sigma[i]*100),weeklyCount=int(finite(excess[i]).sum()),
                     tail=num(tail[i]*100),cdar=num(cdar[i]*100),roll=roll,trials=int(nq[i]),wins=int(wins[i]),
                     benchTrials=int(nb[i]),beats=int(beats[i]),benchReady=bool(enough[i]),
                     exBest=num(without[i]*100),cashLead=num((compounded[i]-1)*100),
                     lagging=bool(np.all(signals[j,:2]<0) and winrate[i]<50),belowHigh=int(np.sum(path[i]>1e-10)))
            y['dimensions']=dimension_scores(y,w)
            if abs(y['dd']-maxdd[i]*100)>1e-4:raise ValueError('最大跌幅复核不一致 '+x['symbol'])
        for i in np.flatnonzero(~valid):
            y=items[i]['stats'][term]
            if 'issue' not in y:items[i]['stats'][term]={'issue':'完整观察区间、利率或分段样本不足'}
        return {'ids':ids,'score':score,'old':legacy,'parts':parts,'core':common}
    def publish(self,items,details):
        with warnings.catch_warnings(),np.errstate(all='ignore'):
            warnings.simplefilter('ignore',RuntimeWarning)
            env=self.current_profile(items,details)
        for term in TERMS:
            if self.rate(self.size-1,term,items) is None:
                raise ValueError('有效数据不足，不能评分')
        for sym,rows in self.timing.items():details[sym]['timing']=rows
        return dict(labels=LABELS,environment=env,windows=WINDOW,oldWeights=OLD)
