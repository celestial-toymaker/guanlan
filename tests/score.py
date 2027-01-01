"""Numerical tests of the score, holdout, missing evidence, archive and replay using public inputs."""
import sys, pathlib, math, json, statistics
from copy import deepcopy
import numpy as np
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from market import Market, CURRENCIES, STORE, TERMS, epoch, points, rank
from scoring import Panel, worst_mean, hac, percentile_matrix, audit_rank
from study import path_after, filed_test, paired_range
from build import unpack,get,history_at
from basis import valid_date
from facts import filed_history

def close(a,b,tol=1e-6):
    np.testing.assert_allclose(a,b,atol=tol,rtol=0)
def simple():
    close(worst_mean(np.array([[1,4,np.nan,2,3],[1,2,3,4,5]]),.375),[11/3,(5+.875*4)/1.875])
    close(points([3,3,8,9,0]),[37.5,37.5,75,100,0])
    assert rank([1,2,2,3])==[4,2,2,1]
    assert not valid_date('2026-12-31','2027-01-01',10)
    assert not valid_date('2026-12-31','2026-12-20',10)
    assert valid_date('2026-12-31','2026-12-21',10)
    x=[.014,.055,-.003,.04,.13,.002,-.04,-.012,.032,.054,.004]
    a=np.array(x)-statistics.mean(x)
    b=sum(float(u*v)*max(0.,1-abs(i-j)/5) for i,u in enumerate(a) for j,v in enumerate(a))/len(a)
    close(hac(np.array([x]))[0],math.sqrt(b),1e-12)
    close(hac(np.array([[0.]*10]))[0],.03/math.sqrt(52),1e-12)
    assert paired_range(np.arange(11)) is None
    close(paired_range(np.ones(20)),[1,1])
    vals=np.array([[1.,2.,3.,4.,5.,6.,7.,8.,0.]]).T
    p=percentile_matrix(vals,np.array([1]*8+[2]))
    close(p[0,0],.7*12.5)
    close(p[-1,0],0)
    print('Tie ranks, fractional tails, HAC quadratic form, stale/future dates and resampling passed')
def datesafe():
    m=Market(unpack(get('status'))['asOf'],STORE,device='auto')
    rd,_,rp,_=m.values['RATE_USD']
    p=Panel(m,m.convert('USD'),rd,rp,'USD')
    cut=p.month(p.size-1,27)
    history=json.loads((STORE/'annual_filings.json').read_text())
    before={t:p.rate(cut,t) for t in TERMS}
    sec=filed_test(p,history,cut,before['long'],'long')
    assert sec and sec['latest']<p.day(cut)
    later=deepcopy(history)
    for s,rows in later.items():
        for v in rows:
            if v['filed']>=p.day(cut):v['op']=10**18
        rows.append(dict(rows[-1],filed=p.day(cut),period=p.day(cut-90),op=10**19))
    assert filed_test(p,later,cut,before['long'],'long')==sec
    p.cache.clear();p.liquidity.clear()
    for v in (p.levels,p.px,p.daily,p.dollar,p.ill):
        v[:,cut+1:]=1234
    for col in (*p.macro.values(),*p.usd.values()):col[cut-1:]=np.nan
    p.rates[cut+1:]=999
    p.cash[cut+1:]=np.nan
    p.traded[:,cut+1:]=False
    for t in TERMS:
        later=p.rate(cut,t)
        for key in ('ids','parts','score','old'):close(before[t][key],later[key],1e-11)
        close(later['parts'][:,4],50)
    test=type('P',(),{'px':np.array([[7.,np.nan,10,11,np.nan,9],[6,np.nan,np.nan,np.nan,np.nan,np.nan]]),'n':2})
    path,got=path_after(test,0,5)
    close(path[0],[1.,1.,1.1,1.1,.9]);assert got.tolist()==[True,False]
    print('Changing future prices, volume, cash, macro data and future/same-day filings leaves earlier scores unchanged')
def snapshot():
    total=periods=0
    for c in CURRENCIES:
        d=unpack(get(c))
        policy=d['policy'];env=policy['environment']
        assert len(policy['labels'])==6
        close(sum(v['weight'] for v in env['shocks']),100,.001)
        assert epoch(d['asOf'])-epoch(env['cutoff'])==2
        for t,(_,_,w) in d['terms'].items():
            assert len(w)==6 and sum(w)==100
            ok=[x['stats'][t] for x in d['assets'] if x['stats'][t].get('rank')]
            scores=np.array([v['score'] for v in ok])
            parts=np.array([v['parts'] for v in ok])
            assert np.all((0<=parts)&(parts<=100))
            close([v['rank'] for v in ok],rank(scores))
            close(parts@w/100,scores)
            names=['过去表现','风险控制','未来投资价值','交易便利性']
            for row in ok:
                dim=row['dimensions']
                assert [r['name'] for r in dim]==names
                assert sum(r['weight'] for r in dim)==100
                assert abs(sum(r['weight']*r['score'] for r in dim)/100-row['score'])<2e-6
                for r,idx in zip(dim,[(0,1),(2,3),(4,),(5,)]):
                    assert r['weight']==sum(w[i] for i in idx)
                    for f,src,tol in [('score','parts',2e-6),('support','coverage',.001)]:
                        assert abs(r[f]-sum(w[i]*row[src][i] for i in idx)/r['weight'])<tol
                    if r['support']==0: assert r['score']==50
            q=parts.copy();q[:,4]=50
            close(q@w/100,[v['replayScore'] for v in ok],2e-6)
            close([v['support'] for v in ok],np.array([v['coverage'] for v in ok])@w/100,.001)
            for a,b in [(0,2),(2,0),(4,1),(1,4)]:
                u=list(w);u[a]-=5;u[b]+=5
                for r,y in zip(rank(parts@u),ok):assert y['minRank']<=r<=y['maxRank']
        for x in d['assets']:
            if not any(r.get('rank') for r in x['stats'].values()):continue
            z=unpack(get(c+'/'+x['symbol']));b=z['basis'];e=z['exposures']
            assert sum(r['weight'] for r in b['rows'])==100
            assert sum(r['weight'] for r in b['rows'] if r['valid'])==b['support']
            for r in b['rows']:
                if not r['valid']:assert r['part']==50 and r['cause']
                else:
                    assert r['n']>=5
                    close(50+(r['percentile']-50)*r['n']/(r['n']+8),r['part'],1e-5)
            close(sum(r['weight']*r['part'] for r in b['rows'])/100,b['score'])
            for t,y in x['stats'].items():
                if not y.get('rank'):continue
                total+=1;rows=z['timing'][t]
                assert len(rows)==y['trials']
                assert sum(v[5] for v in rows)==y['wins']
                assert all(abs(v[2]-v[3])<2e-6 or v[5]==(v[2]>v[3]) for v in rows)
                assert all(epoch(v[1])-epoch(v[0])==7*y['roll'] and v[1]<=d['asOf'] for v in rows)
                sub=y['subparts']
                close(y['parts'][0],sum(i*j for i,j in zip(sub,[.35,.35,.30])),2e-6)
                close(y['parts'][1],65*y['wins']/y['trials']+(35*y['beats']/y['benchTrials'] if y['benchReady'] else 17.5))
                close(y['parts'][2],sum(i*j for i,j in zip(sub[3:],[.4,.35,.25])),2e-6)
                if e['available']:
                    assert e['validation']>0 and e['n']>=130
                    change=sum(v['weight']*.01*r for v,r in zip(env['shocks'],e['impact']))
                    close(y['parts'][3],50+50*min(1,e['validation'])*math.tanh(change),.0004)
                else:assert y['parts'][3]==50 and y['coverage'][3]==0
                close(y['parts'][4],b['score'])
                if e['days']<48:assert y['parts'][5]==50
        for s in d['study']:
            pp=s['points'];periods+=len(pp)
            assert len(pp)<=s['expected'] and all(r['signal']<r['until'] for r in pp)
            assert all(not r.get('filing') or r['filing']['latest']<r['signal'] for r in pp)
            close(np.mean([r['returns'] for r in pp],0),s['avg'],.000006)
            for r in pp:
                close((100+np.array(r['returns']))*.999/1.001-100,r['net'],.000002)
                assert all(v>=0 for v in r['losses'])
    print(total,'current scores and',periods,'past periods reconciled with the displayed evidence')
if __name__=='__main__':
    simple();datesafe();snapshot()
