"""Walk-forward replay. No peeking into the next holding period or into today's company facts."""
from market import TERMS,points,num,load,epoch
import numpy as np
import warnings

COST=.001
PERIODS=[('short',1,72),('mid',6,12),('mid',12,6),('long',36,2),('long',60,1)]
def order(ids,values):
    return ids[np.argsort(-values,kind='stable')]
def maxdd(values):
    path=np.r_[1,values]
    return (1-min(path/np.maximum.accumulate(path)))*100
def path_after(panel,t,u):
    # Until a security's next real close its allocation stays as unremunerated cash.
    # A price gap after entry is marked at the last observed close, never backfilled.
    px=panel.px[:,t+1:u+1]
    take=np.isfinite(px)
    first=take.argmax(axis=1)
    start=px[np.arange(panel.n),first]
    idx=np.arange(px.shape[1])
    which=np.maximum.accumulate(np.where(take,idx+1,0),axis=1)
    with np.errstate(all='ignore'):
        marked=np.take_along_axis(np.column_stack((np.ones(panel.n),px/start[:,None])),which,axis=1)
    return marked,take.any(axis=1)
def spearman(a,b):
    if len(a)<3 or np.std(a)==0 or np.std(b)==0:return None
    return num(np.corrcoef(points(a),points(b))[0,1])
def average(seq):
    a=[v for v in seq if v!=None and np.isfinite(v)]
    return num(sum(a)/len(a),5) if a else None

def paired_range(diff):
    """Stationary bootstrap of paired observations, preserving runs with mean length three."""
    if len(diff)<12:return None
    rng=np.random.default_rng(271828)
    n=len(diff)
    indexes=rng.integers(n,size=(4096,n))
    for j in range(1,n):
        ids=rng.random(len(indexes))>=1/3
        indexes[ids,j]=(indexes[ids,j-1]+1)%n
    return np.quantile(np.mean(diff[indexes],axis=1),[.025,.975]).round(5).tolist()

def filed_test(panel,history,t,row,term):
    """US non-financial subset. All numbers in one 10-K accession, using only earlier filings.
    Neutralise unavailable items; do not join on a future revision or today's number of shares.
    """
    groups={}
    for index,i in enumerate(row['ids']):
        x=panel.m.index[i]
        if x['group']!='us' or x['sector']=='金融':continue
        eligible=[v for v in history.get(x['symbol'],[]) if v['filed']<panel.day(t) and 0<=int(panel.ts[t])-epoch(v['period'])<=550]
        if not eligible:continue
        v=max(eligible,key=lambda a:(a['period'],a['filed']))
        if v.get('equity') is None or v.get('op') is None:continue
        a=v['assets'];b=v['priorAssets']
        if min(a,b)<=0:continue
        groups.setdefault(x['sector'],[]).append((index,i,v,2*v['op']/(a+b),v['equity']/a,1-a/b))
    changes=[]
    for g in groups.values():
        n=len(g)
        if n<5:continue
        grades=np.array([points([v[i] for v in g]) for i in (3,4,5)]).T
        marginal=(grades-50)@np.array([.2,.1,.1])*n/(n+8)*TERMS[term][2][4]/100
        for v,add in zip(g,marginal):
            j,i,f=v[:3]
            changes.append((i,row['score'][j],add,f['filed'],f['acc']))
    if len(changes)<15:return None
    sort=lambda plus:sorted(changes,key=lambda z:(-(z[1]+(z[2] if plus else 0)),z[0]))[:10]
    return {'n':len(changes),'with':sort(True),'without':sort(False),'latest':max(v[3] for v in changes)}

def study(panel, members=None):
    history=load(panel.m.store/'annual_filings.json',{})
    def score(t,term):
        if (t,term) not in cache:cache[t,term]=panel.rate(t,term)
        return cache[t,term]
    end=panel.size-1
    cache={}
    vt=panel.pos['VT']
    out=[]
    for term,length,n in PERIODS:
        chunks=[];previous=set()
        for i in range(n,0,-1):
            t=panel.month(end,i*length);u=panel.month(end,(i-1)*length)
            row=score(t,term)
            if not row or len(row['ids'])<120 or not np.isfinite(row['old']).all():continue
            ids=row['ids'];wl=np.array(TERMS[term][2],float)
            current=order(ids,row['score']);old=order(ids,row['old'])
            wl[0]-=5;wl[2]+=5
            defensive=order(ids,row['parts']@wl)
            # The lists are fixed before any price dated later than t is accessed.
            picked=current[:10];prior=old[:10]
            filings=filed_test(panel,history,t,row,term)
            px,filled=path_after(panel,t,u)
            if not filled[vt] or not filled[ids].all() or not np.isfinite(px[ids]).all():continue
            baskets=[px[b].mean(axis=0) for b in (picked,prior,ids,[vt],defensive[:10])]
            gross=[num((b[-1]-1)*100,6) for b in baskets]
            net=[num((b[-1]*(1-COST)/(1+COST)-1)*100,6) for b in baskets]
            losses=[num(maxdd(b),5) for b in baskets]
            constituents=[panel.syms[j] for j in picked]
            cas=num(float(panel.cash_between(t,u))*100)
            if members is not None:
                # Preserve the exact historical universe and the defensive contrast.
                # They cannot be reconstructed from today's top ten.
                members[f'{term}/{length}/{panel.day(t)}'] = {
                    'order': [int(j) for j in current],
                    'defensive': [int(j) for j in defensive[:10]],
                }
            picks=set(constituents)
            later=px[ids,-1]-1
            rankcorr=spearman(row['score'],later)
            bins=[num((px[g,-1].mean()-1)*100) for g in np.array_split(current,5)]
            filing=None
            if filings:
                ids_a,ids_b=[[v[0] for v in filings[z]] for z in ('with','without')]
                a,b=px[ids_a].mean(axis=0),px[ids_b].mean(axis=0)
                filing=dict(n=filings['n'],latest=filings['latest'],new=num((a[-1]-1)*100),base=num((b[-1]-1)*100),
                          changed=len(set(ids_a)-set(ids_b)),codes=[panel.syms[i] for i in ids_a],other=[panel.syms[i] for i in ids_b],
                          source=[v[4] for v in filings['with']])
            chunks.append(dict(signal=panel.day(t),until=panel.day(u),returns=gross,net=net,cash=cas,
                         filing=filing,
                         down=losses[0],losses=losses,picks=constituents,oldPicks=[panel.syms[j] for j in prior],
                         n=len(ids),turnover=len(picks-previous)*10 if previous else None,
                         keep=len(set(picked)&set(defensive[:10])),rankIC=rankcorr,
                         oldIC=spearman(row['old'],later),buckets=bins))
            previous=picks
        if not chunks:continue
        def column(k):return np.asarray([p[k] for p in chunks])
        g=column('returns');net=column('net');draw=column('losses')
        diff=g[:,0]-g[:,1]
        summary=dict(period=length,term=term,points=chunks,expected=n,cost=COST*100,
            avg=np.round(g.mean(axis=0),5).tolist(),net=np.round(net.mean(axis=0),5).tolist(),
            cash=average([p['cash'] for p in chunks]),meanDD=np.round(draw.mean(axis=0),5).tolist(),
            worstDD=np.round(draw.max(axis=0),5).tolist(),beats=int((diff>0).sum()),lowerDD=int((draw[:,0]<draw[:,1]).sum()),
            rankIC=average([p['rankIC'] for p in chunks]),oldIC=average([p['oldIC'] for p in chunks]),
            buckets=np.round(column('buckets').mean(axis=0),4).tolist(),
            spreadMedian=num(np.median(diff)),skip=len([v for v in chunks if v['cash']==None]))
        cases=[r['filing'] for r in chunks if r['filing']]
        summary.update(interval=paired_range(diff),ddInterval=paired_range(draw[:,0]-draw[:,1]),
                       change=average([r['turnover'] for r in chunks]),keep=average([r['keep'] for r in chunks]),
                       filing=dict(n=len(cases),new=average([v['new'] for v in cases]),base=average([v['base'] for v in cases]),
                                   assets=average([v['n'] for v in cases]),changed=average([v['changed'] for v in cases])))
        out.append(summary)
    return out
