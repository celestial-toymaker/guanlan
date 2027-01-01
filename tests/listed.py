"""Independent option checks run against the local exchange snapshots only."""
import csv
import datetime as dt
import io
import math
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import listed_data as ld
import kr_chains as kr
from listed_pricing import Surface,GRID_POLICY,FINE_GRID,CHECK_GRID,LAST_GRID


def close(a,b,tol=1e-7):
    assert math.isclose(a,b,rel_tol=0,abs_tol=tol),(a,b,tol)


def rejected(f,*args):
    try:
        f(*args)
    except ValueError:
        return
    raise AssertionError('expected rejection')


def tree(spot,k,vol,r,q,days,side,steps=1800):
    """Independent Cox-Ross-Rubinstein backward induction, including early exercise."""
    h=days/(365.*steps)
    jump=math.exp(vol*math.sqrt(h))
    prob=(math.exp((r-q)*h)-1/jump)/(jump-1/jump)
    disc=math.exp(-r*h)
    z=1 if side=='call' else -1
    stock=spot*np.power(jump,2.*np.arange(steps+1)-steps)
    value=np.maximum(z*(stock-k),0)
    for i in range(steps,0,-1):
        stock=stock[:-1]*jump
        value=np.maximum(z*(stock-k),disc*(prob*value[1:]+(1-prob)*value[:-1]))
    return float(value[0])


def model_checks():
    for days,vol,theta,vega,rho in [(100,.2,-.020853,.208530,.131268),(25,.4,-.083412,.104265,.032817)]:
        surf=Surface('2026-12-31',100.,0.,0.,'european')
        value=surf.solve(days,100,'call',4.174412454512407)
        for k,v in [('sigma',vol),('delta',.520872),('gamma',.038057),('theta',theta),('vega',vega),('rho',rho)]:
            close(value[k],v,1.e-6)
        assert value['dayChange']<value['theta']
    for days in (1,4,7,25,100):
        # A no-dividend call at zero rates has no early exercise premium.
        # Near expiry a one-day movement is not instantaneous Theta.
        surf=Surface('2026-12-31',100.,0.,0.)
        v=surf.instrument(days,100.,'call').NPV()
        m=surf.solve(days,100.,'call',v)
        t=days/365
        exact=-100*.2*math.exp(-.5*(.1*math.sqrt(t))**2)/(2*math.sqrt(2*math.pi*t)*365)
        close(m['theta'],exact,abs(exact)*.00025)
        if days==1:
            close(m['dayChange'],-m['C'])
            assert abs(m['dayChange']/m['theta'])>1.99
    for q in (0,.04):
        surf=Surface('2026-12-31',100.,.05,q,'european')
        T=105/365
        outputs=[]
        for side in ['call','put']:
            surf.vol.setValue(.26)
            initial=surf.instrument(105,102,side).NPV()
            m=surf.solve(105,102,side,initial)
            close(m['sigma'],.26)
            outputs.append(m)
        diff=lambda k:outputs[0][k]-outputs[1][k]
        close(diff('C'),100*math.exp(-q*T)-102*math.exp(-.05*T))
        close(diff('delta'),math.exp(-q*T))
        close(diff('vega'),0)
        close(diff('gamma'),0)
        close(diff('rho'),T*102*math.exp(-.05*T)/100)
        close(diff('theta'),(q*100*math.exp(-q*T)-.05*102*math.exp(-.05*T))/365)
    for side,q in [('call',0),('put',0),('call',.085),('put',.035)]:
        s=Surface('2026-12-31',100.,.05,q)
        v=s.instrument(365,100.,side).NPV()
        reference=(tree(100,100,.2,.05,q,365,side,1400)+tree(100,100,.2,.05,q,365,side,1401))/2
        close(v,reference,.006)
        m=s.solve(365,100.,side,v)
        close(m['sigma'],.20,1e-7)
        close(m['C'],v)
        # Differentiate a second, finer grid while holding volatility fixed.
        def price(S=100.,D=365,r=.05,sigma=.2):
            fine=Surface('2026-12-31',S,r,q,grid=(360,810))
            fine.vol.setValue(sigma)
            return fine.instrument(D,100.,side).NPV()
        mid,up,down=price(),price(100.25),price(99.75)
        close(m['delta'],(up-down)/.50,.0004)
        close(m['gamma'],(up-2*mid+down)/.25**2,.0004)
        close(m['theta'],(price(D=364)-price(D=366))/2,.00015)
        close(m['dayChange'],price(D=364)-mid,.00015)
        close(m['rho'],(price(r=.051)-price(r=.049))/.2,.0012)
        close(m['vega'],(price(sigma=.201)-price(sigma=.199))/.2,.0012)
        if side=='put' and q==0:assert v>5.573526+.50
    for strike,side,bad in [(90,'call',9),(110,'put',10),(100,'call',100),(100,'put',105)]:
        rejected(s.solve,30,strike,side,bad)
    # Calls on a zero-yield asset have no early exercise premium when
    # interest is positive. Do not generalize this to puts or to negative rates.
    z=Surface('2026-12-31',100.,.05,0)
    assert z.analytic('call') and not z.analytic('put')
    m=z.fit(365,100.,'call',10.450583572185565)
    assert m.get('analytic')
    for key,v in [('sigma',.2),('delta',.63683065),('gamma',.01876202),
                  ('vega',.37524035),('rho',.53232482)]:
        close(m['model'][key],v,1e-7)
    assert not Surface('2026-12-31',100.,-.01,0).analytic('call')
    # An almost fully intrinsic call. A coarse grid can report a Delta above 1.
    ref=Surface('2026-12-31',703.13,.04363403702006131,.003)
    m=ref.fit(4,605,'call',98.4)
    assert m['refined']==GRID_POLICY and 0<m['model']['delta']<=1
    close(m['model']['C'],98.4)
    close(m['model']['sigma'],.436154,.001)
    assert ref.fit(4,605,'call',98.4,m)==m
    rejected(Surface('2026-12-31',680.03,.04363403702006131,.0009).fit,15,55.,'call',625.275)
    print('Passed 100/25-day references, dividend parity, independent American trees, finer-grid sensitivities and invalid premium checks.')


def source_checks():
    raw=dict(lastTrade='LAST TRADE: $110.00 (AS OF DEC 31, 2026)',fetched='2027-01-01T08:25:00+00:00',
             source='https://api.nasdaq.com',rows=[dict(expirygroup='January 15, 2027')])
    for name in ('aapl1-','wrong-','aapl--','aapl--'):
        raw['rows'].append(dict(strike='110.00',drillDownURL='/'+name+'270115c00110000',c_Bid='1.01',c_Ask='1.04',p_Bid='--',p_Ask='.95'))
    meta,rows=ld.parse_us('AAPL',raw)
    assert len(rows)==2 and meta['excluded']==2 and meta['size']==100
    assert rows[0]['side']=='call' and rows[0]['bid']==1.01 and rows[1]['bid'] is None
    assert ld.close_time('US',dt.date(2026,12,31))==int(dt.datetime(2026,12,31,21,tzinfo=dt.timezone.utc).timestamp()*1000)


def snapshot_checks():
    stats=ld.decoded(ld.OUT/'catalog.json.gz')['items']
    universe=ld.db_get('USD')
    assert {x['asset'] for x in stats}=={x['symbol'] for x in universe['assets'] if x['market']!='CR'}
    assert len(stats)==len(ld.SYMBOLS)==230
    assert sum(x['models']>0 and x['kind']=='ETF' for x in stats)>=90
    total=calibrated=asked=full=analytic=finer=0
    worst=0
    for item in stats:
        if not item['count']:
            assert item.get('note')
            continue
        s=item['asset']
        data=ld.decoded(ld.OUT/f'{s}.json.gz')
        rows,meta=data['rows'],data['meta']
        assert s==meta['asset'] and meta['market']==ld.market(s)
        assert meta['rateDate']<=meta['date'] and meta['divDate']<=meta['date']
        assert meta['thetaMethod']==ld.THETA_METHOD
        assert meta['gridPolicy']==GRID_POLICY
        assert meta['validUntil']>meta['timestamp']
        assert meta['url'].startswith('https://') and meta['spec'].startswith('https://')
        assert item['count']==len(rows)==len(set(v['id'] for v in rows))
        assert item['models']==sum('model' in x for x in rows)
        assert item['books']==sum(ld.both(x) for x in rows)
        assert item['dates']==len(set(r['expiry'] for r in rows))
        if s in ld.US:
            assert meta['size']==100 and meta['style']=='american'
            assert {'call','put'}==set(v['side'] for v in rows)
            assert meta['url'].startswith('https://api.nasdaq.com/')
        if s in ld.HK:
            assert meta['fees']=={1:3.,2:1.,3:.5}[meta['tier']] and meta['exerciseFee']==2
            assert meta['size']>0 and meta['style']=='american'
            assert all(v['url'].startswith('https://www.hkex.com.hk/') for v in rows)
        if s in ld.KR:
            assert meta['size']==10 and meta['style']=='european' and meta['imported']
        for x in rows:
            total+=1
            assert x['id']==s+'-'+x['expiryDay'][2:].replace('-','')+'-'+x['side'][0].upper()+'-'+str(round(x['K']*1000))
            assert x['D']==(dt.date.fromisoformat(x['expiryDay'])-dt.date.fromisoformat(meta['date'])).days>0
            assert x['expiry']>meta['timestamp']
            if 'model' not in x:
                assert x.get('modelProblem')
                continue
            m=x['model']
            if x['basis']=='mid':
                assert ld.both(x)
                target=(x['bid']+x['ask'])/2
                full+=1
            else:
                assert x['basis']=='ask' and x['ask']>0 and not x['bid']
                target=x['ask']
                asked+=1
            assert all(math.isfinite(n) for n in m.values())
            spot=x.get('S',meta['S'])
            close(m['C'],target,max(1.e-5,1.e-7*spot))
            pde=365*m['theta']+(meta['r']-meta['dividend'])*spot*m['delta']+.5*(spot*m['sigma'])**2*m['gamma']-meta['r']*m['C']
            close(pde,0,max(1.e-8,spot*1.e-9))
            worst=max(worst,abs(m['C']-target))
            sign=1 if x['side']=='call' else -1
            assert 0<m['sigma']<=4 and min(m['gamma'],m['vega'],sign*m['rho'])>=0
            assert 0<=m['delta']*sign<=1
            num=meta['style']=='european' or (sign>0 and not meta['dividend'] and meta['r']>0)
            assert bool(x.get('analytic'))==num
            if num:
                T=x['D']/365
                d1=(math.log(spot/x['K'])+(meta['r']-meta['dividend']+.5*m['sigma']**2)*T)/(m['sigma']*math.sqrt(T))
                close(m['delta'],math.exp(-meta['dividend']*T)*sign*.5*math.erfc(-sign*d1/math.sqrt(2)),1.e-8)
                analytic+=1
            if x.get('refined'):
                assert not num and x['refined']==GRID_POLICY and tuple(x['grid']) in (FINE_GRID,CHECK_GRID,LAST_GRID)
                finer+=1
            calibrated+=1
    print('Verified',total,'contracts,',calibrated,'models,',full,'midpoints,',asked,'one-sided offers. Largest fitted-price residual',worst)
    print(analytic,'analytical solutions and',finer,'adaptive-grid fits.')


def import_checks():
    master=kr.read_master()
    assert not set(v['asset'] for v in master['rows'].values())-set(ld.KR)
    assert len({v['asset'] for v in master['rows'].values()})>=20
    model=ld.db_get('USD')
    day=dt.date.fromisoformat(model['calendar']['KR'])
    spot=next(x['close'] for x in model['assets'] if x['symbol']=='005930.KS')
    contracts=[(k,v) for k,v in master['rows'].items() if v['asset']=='005930.KS' and v['side']=='call' and v['date']>day.isoformat()]
    k,term=min(contracts,key=lambda t:abs(t[1]['K']/spot-1)+abs((dt.date.fromisoformat(t[1]['date'])-day).days-35)/500)
    k2=next(code for code,v in contracts if code!=k)
    stamp=dt.datetime.combine(day,dt.time(16),tzinfo=kr.ZONE)
    def fixture(bid='8000',ask='8100',date=None,code=k,time='153002',size=2):
        f=io.StringIO()
        writer=csv.writer(f)
        writer.writerow(kr.FIELDS)
        writer.writerow(['','',k2,'','','',''])
        writer.writerow([date or day.isoformat(),time,code,bid,ask,3,size])
        return f.getvalue()
    for text in [fixture(bid='9000'),fixture(bid='1001'),fixture(size=0),fixture(time='181502'),fixture(date='2000-01-01'),fixture(code='nonexistent'),'bogus']:
        rejected(kr.parse_csv,text,master,day,stamp)
    with tempfile.TemporaryDirectory(dir=ld.ROOT/'tests') as work:
        # The synthetic KIS fixture only exists in a disposable directory.
        with patch.object(kr,'CACHE',Path(work)),patch.object(ld,'CACHE',Path(work)),patch.object(ld,'OUT',Path(work)/'checked'):
            assert kr.import_csv(fixture(),model,stamp)==['005930.KS']
            results=ld.price_all(['005930.KS'])
            assert not results['005930.KS'],results
            pack=ld.decoded(ld.OUT/'005930.KS.json.gz')
            assert pack['meta']['size']==10 and pack['meta']['style']=='european'
            assert pack['meta']['rateDate']<=day.isoformat() and len(pack['rows'])==1
            row=pack['rows'][0]
            assert row['askSize']==2 and row['code']==k
            close(row['model']['C'],8050,.0001)
    print('Verified KIS directory, date, ticks, empty rows, malformed data and isolated cash-settlement valuation.')


def failure_checks():
    # A failed refresh must never change the quotes or their observation time.
    # A failed brokerage import must not be reinterpreted as a current quote.
    with tempfile.TemporaryDirectory(dir=ld.ROOT/'tests') as work:
        source=ld.decoded(ld.OUT/'1211.HK.json.gz')
        with patch.object(ld,'OUT',Path(work)/'listed'),patch.object(ld,'download',return_value=set()):
            path=ld.OUT/'1211.HK.json.gz'
            ld.save(path,source)
            assert not ld.refresh(['1211.HK'])
            after=ld.decoded(path)
            assert after['meta']==dict(source['meta'],retained=True)
            assert after['rows']==source['rows']
            coverage=ld.decoded(ld.OUT/'catalog.json.gz')['items']
            assert next(t for t in coverage if t['asset']=='1211.HK')['retained']
    print('Verified retained quotes never acquire a new date or an active status after a failed refresh.')


if __name__=='__main__':
    model_checks()
    source_checks()
    import_checks()
    failure_checks()
    snapshot_checks()
