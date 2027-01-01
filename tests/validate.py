"""Read-only snapshot checks and independent arithmetic. Run with Python 3.11+."""
import sys,json,datetime as dt,pathlib,tempfile,os,gzip,subprocess,threading,statistics
from unittest.mock import patch
from urllib.request import urlopen,Request
from urllib.error import HTTPError
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import numpy as np
import build,market,server,options_data
from market import CURRENCIES,TERMS,STORE,ROOT
from build import unpack,get
def check_all():
    status=unpack(get('status')); asof=status['asOf']
    print('Snapshot',asof,status['version'])
    funds=json.loads((STORE/'funds.json').read_text())
    assert len(funds)==99
    print('Funds',len(funds),'with holdings',sum(bool(f.get('holdings')) for f in funds.values()),'positions',sum(len(f.get('holdings',[])) for f in funds.values()))
    for c in CURRENCIES:
        data=unpack(get(c));a=data['assets']
        assert len(set(x['symbol'] for x in a))==len(a)==240
        assert len({x['about'] for x in a})==240 and len({x['risk'] for x in a})==240
        assert all(len(x['about'])>=9 and len(x['risk'])>=9 and x['bench']!=x['symbol'] for x in a)
        assert all(get(c+'/'+x['bench']) for x in a)
        assert all(x['mark'] and (ROOT/'public'/'marks'/(x['symbol']+'.png')).stat().st_size>50 for x in a)
        assert sum(x['fund'] for x in a)==99
        assert all(x['lot'] and x['lot']>0 for x in a)
        assert all(v>=200 for v in data['counts'].values())
        assert len(data['study'])==5
        for period in data['study']:
            pp=period['points']
            assert all(a['until']<=b['signal'] for a,b in zip(pp,pp[1:]))
            assert all(v['signal']<v['until'] and v['until']<=asof and len(set(v['picks']))==10 for v in pp)
        mat=unpack(get(c+'/matrix'))
        cor=np.array(mat['cor'])
        assert cor.shape==(240,240) and np.allclose(cor,cor.T)
        assert np.logical_or(abs(cor)<=1,cor==-2).all()
        assert np.allclose(np.diag(cor),[1 if x.get('pairReady') else -2 for x in a])
        archive=unpack(build.history_at(c,asof))
        assert len(archive['assets'])==240
        for t,(_,_,weights) in TERMS.items():
            valid=[x['stats'][t] for x in a if x['stats'][t].get('rank')]
            assert len(valid)==data['counts'][t]
            for z in valid:
                assert abs(sum(w*v/100 for w,v in zip(weights,z['parts']))-z['score'])<1e-5
                assert 0<=z['score']<=100
                assert abs(z['sharpe']-z['cashMean']/z['cashStd']*np.sqrt(52))<.005
            ordered=sorted(valid,key=lambda z:z['rank'])
            assert all(p['score']+1e-5>=q['score'] for p,q in zip(ordered,ordered[1:]))
        checked=0
        for x in a:
            raw=get(c+'/'+x['symbol'])
            if not raw:
                assert x['issue']
                continue
            d=unpack(raw)
            dates=d['dates'];p=d['values'];assert dates==sorted(set(dates))
            assert 0<min(p) and len(dates)==len(p)==len(d['adjusted'])==len(d['native'])
            assert abs(p[-1]-x['price'])<1e-5
            assert d['source']['url'].startswith('https://')
            for t in TERMS:
                s=x['stats'][t]
                if not s.get('rank'):continue
                v0=p[dates.index(market.epoch(s['start']))]
                assert abs(100*(p[-1]/v0-1)-s['ret'])<.002
                cut=dates.index(market.epoch(s['riskStart']))
                top=0;drop=0
                for v in p[cut:]:
                    top=max(v,top);drop=max(drop,100*(1-v/top))
                assert abs(drop-s['dd'])<.002
                checked+=1
        print(c,checked,'date ranges. Checks passed')
    print('Quote rows for ranked securities',sum(x['n'] for x in a))
def check_devices():
    a=np.arange(240*104,dtype=float).reshape((240,104))
    a=np.sin(a/3.28)+np.sin(a/600)
    ref,dev=market.accel(a,'cpu')
    assert np.max(np.abs(ref-np.corrcoef(a)))<1e-10
    print('Processor',dev)
    for target in ['mps','cuda','auto']:
        x,note=market.accel(a,target)
        err=np.max(np.abs(x-ref))
        assert err<1.1e-7
        print(target,note,'delta',err)
    try:import torch
    except ImportError:return
    with patch.object(torch.cuda,'is_available',return_value=True):
        for failure in (RuntimeError('CUDA out of memory'),NotImplementedError('unsupported operation')):
            with patch.object(torch,'as_tensor',side_effect=failure):
                alt,n=market.accel(a,'cuda')
                assert np.array_equal(alt,ref) and str(failure) in n['reason']
    print('Missing / unsupported accelerator and simulated allocation failure verified')
def check_missing():
    with tempfile.TemporaryDirectory(dir=ROOT/'tests') as temp:
        dest=pathlib.Path(temp);(dest/'raw').mkdir()
        for p in STORE.glob('*.json'):
            if p.name.startswith('tmp'):continue
            (dest/p.name).symlink_to(p)
        for p in (STORE/'raw').glob('*.json'):
            if p.stem=='AAPL':continue
            if p.stem=='KO':
                j=json.loads(p.read_text());j['rows'].pop(-20)
                (dest/'raw'/p.name).write_text(json.dumps(j))
            elif p.stem=='MSFT':
                j=json.loads(p.read_text());j['rows'][-1][2]=-1
                (dest/'raw'/p.name).write_text(json.dumps(j))
            else:(dest/'raw'/p.name).symlink_to(p)
        m=market.Market(unpack(get('status'))['asOf'],dest,device='cpu')
        u,details,mat=m.build('USD',True)
        for t in TERMS:assert u['counts'][t]==237,u['counts']
        for x in u['assets']:
            if x['symbol'] in ('MSFT','AAPL','KO'):assert all(s.get('issue') for s in x['stats'].values())
        assert all(z==-2 for z in mat['cor'][0])
        assert m.schedule['KR'][-1]<=m.end
        assert market.epoch('2026-07-17') not in m.schedule['KR']
        print('Fault injection: missing, negative and gapped records isolated. KRX holiday OK')
        old_db=build.DB;build.DB=dest/'check.sqlite'
        try:
            build.init();build.log({'ok':True,'summary':'seed'})
            with build.open_db() as db:db.execute('INSERT INTO current VALUES (?,?)',('status',build.encode({'asOf':'old'})))
            with patch.object(server,'job',return_value='断网'):
                server.refresh()
                assert unpack(build.get('status'))['asOf']=='old'
                assert not build.logs()[0]['ok']
            print('Network outage retains prior data')
        finally:build.DB=old_db
def check_option_failure():
    books=json.loads((STORE/'options.json').read_text())
    reference=json.loads((STORE/'delivery.json').read_text())
    t=max(q['timestamp'] for q in books)/1000
    with tempfile.TemporaryDirectory(dir=ROOT/'tests') as temp:
        dest=pathlib.Path(temp)
        with patch.object(options_data,'STORE',dest),patch.object(options_data.time,'time',return_value=t):
            options_data.publish('options.json',books)
            options_data.publish('delivery.json',reference)
            with patch.object(options_data,'get_series',side_effect=ValueError('offline')),patch.object(options_data,'settlement_history',side_effect=ValueError('offline')):
                assert options_data.main()==1
            saved=options_data.read('options.json',[])
            assert all(q['retained'] for q in saved) and len(saved)==len(books)
            assert [q['timestamp'] for q in saved]==[q['timestamp'] for q in books]
            assert options_data.read('delivery.json',{})==reference
            with patch.object(options_data,'get_series',side_effect=lambda c,*_: [q for q in books if c=='BTC' and q['asset']==c]),patch.object(options_data,'settlement_history',side_effect=lambda c,*_:reference[c]):
                assert options_data.main()==1
            assert all(bool(q.get('retained'))==(q['asset']=='ETH') for q in options_data.read('options.json',[]))
    print('Failed or partial update preserves the actual timestamps and flags all retained contracts')
def serve_checks():
    srv=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
    thread=threading.Thread(target=srv.serve_forever,daemon=True);thread.start()
    base='http://127.0.0.1:'+str(srv.server_port)
    try:
        for path in ['/','/app.css','/app.js','/options.js','/api/options','/api/delivery','/api/USD','/api/USD/KO','/api/USD/matrix','/api/holdings','/api/status','/api/listed','/api/chain/SPY','/api/chain/0700.HK','/api/kr-series/005930.KS']:
            with urlopen(base+path,timeout=4) as r:
                assert r.status==200 and len(r.read())>2
                assert "connect-src 'self'" in r.headers['Content-Security-Policy']
        for path,method,code in [('/../server.py','GET',404),('/store/settings.json','GET',404),('/api/refresh','POST',403),('/api/refresh-options','POST',403),('/api/settings','POST',403),('/api/refresh-chain/AAPL','POST',403),('/api/import-kr','POST',403),('/api/chain/unknown','GET',404),('/store/chain-work/kis','GET',404)]:
            try:urlopen(Request(base+path,method=method));raise AssertionError(path)
            except HTTPError as e:assert e.code==code
        subprocess.run(['node','tests/spec.mjs',base],check=True,cwd=ROOT)
        subprocess.run(['node','tests/experience.mjs',base],check=True,cwd=ROOT)
        subprocess.run(['node','tests/listed.mjs',base],check=True,cwd=ROOT)
        subprocess.run(['node','tests/joint.mjs',base],check=True,cwd=ROOT)
        subprocess.run(['node','tests/cash.mjs',base],check=True,cwd=ROOT)
    finally:srv.shutdown();srv.server_close()
if __name__=='__main__':
    check_all();check_devices();check_missing();check_option_failure()
    if '--data' not in sys.argv:serve_checks()
