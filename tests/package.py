"""Cold-start the archive with no developer home, CLI, credentials or inherited packages."""
import os,zipfile,tempfile,subprocess,sys,time,csv,json,shutil,socket,secrets
from pathlib import Path
from urllib.request import urlopen
root=Path(__file__).resolve().parents[1]
mac='--mac' in sys.argv
fresh='--fresh' in sys.argv
if '--wheelhouse' in sys.argv:
    if mac or not fresh:
        raise ValueError('离线依赖目录只用于通用版的首次安装测试')
    wheelhouse=Path(sys.argv[sys.argv.index('--wheelhouse')+1]).resolve(strict=True)
    assert wheelhouse.is_dir() and any(wheelhouse.glob('*.whl'))
else:
    wheelhouse=None
package='观澜-Apple-Silicon.zip' if mac else '观澜-本机版.zip'
with tempfile.TemporaryDirectory(prefix='.观澜 试装 ') as folder:
    with zipfile.ZipFile(root/package) as z:
        assert z.testzip() is None
        assert not any('/settings.json' in v or '/tmp_' in v or '/.venv/' in v or '/chain-work/' in v or v.endswith('.KS.json.gz') for v in z.namelist())
        assert not any('/.codex/' in v or v.endswith(('/.env','/auth.json','/api-key.json','/key.json','/credentials.json')) for v in z.namelist())
        assert len(z.namelist())==len(set(z.namelist()))
        assert all(f.startswith('vista/') and '..' not in Path(f).parts for f in z.namelist())
        assert ('vista/runtime/bin/python3.11' in z.namelist())==mac
        z.extractall(folder)
        for v in z.infolist():
            if v.filename.endswith(('.command','.sh','/bin/python3.11')):
                (Path(folder)/v.filename).chmod(v.external_attr>>16&0o777)
    site=Path(folder)/'vista'
    assert (site/'观澜.command').stat().st_mode&0o111
    rows=list(csv.reader((site/'资产说明与评估.csv').read_text('utf-8-sig').splitlines()))
    assert len(rows)==241 and all(len(r)==86 for r in rows)
    assert all('中期'+k+'分' in rows[0] for k in ['过去表现','风险控制','未来投资价值','交易便利性'])
    for name,n in [('全部评分明细.csv',4320),('逐期检验.csv',None),('期权收益试算.csv',3*len(json.loads((site/'store/options.json').read_text())))]:
        lines=list(csv.reader((site/name).read_text('utf-8-sig').splitlines()))
        assert len(lines)==n+1 if n else len(lines)>200
        assert len(set(map(len,lines)))==1
    for name in ['annual_filings','companies','environment','products','delivery']:
        assert (site/'store'/(name+'.json')).is_file()
    with (site/'证券期权覆盖.csv').open(encoding='utf-8-sig',newline='') as f:
        securities=list(csv.DictReader(f))
    assert len(securities)==230
    featured=sum(int(t['常用行权价合约数']) for t in securities)
    assert all(t['收录合约数']=='0' for t in securities if t['市场']=='KR')
    with (site/'股票与ETF期权试算.csv').open(encoding='utf-8-sig',newline='') as f:
        reader=csv.reader(f)
        columns=next(reader)
        assert set(['每张 Delta','每张 Gamma','每张 Theta/日','每张 Vega/百分点','每张 Rho/百分点','估价依据'])<=set(columns)
        tests=0
        for row in reader:
            assert len(row)==len(columns) and row[0]
            if row[16]:
                assert float(row[16])==float(row[24])
                assert abs(float(row[20])-float(row[16])-float(row[21]))<.00001
            tests+=1
    assert tests==featured*3
    home=Path(folder)/'empty-home'
    home.mkdir()
    env={'PATH':'/usr/bin:/bin','HOME':str(home),'TMPDIR':folder,'PYTHONUTF8':'1','PIP_DISABLE_PIP_VERSION_CHECK':'1'}
    if not mac:
        if fresh:
            (home/'python3').symlink_to(sys._base_executable)
            env['PATH']=str(home)+':'+env['PATH']
            if wheelhouse:
                env.update(PIP_NO_INDEX='1',PIP_FIND_LINKS=wheelhouse.as_uri())
        else:
            (site/'.venv').symlink_to(root/'.venv',target_is_directory=True)
    assert not shutil.which('codex',path=env['PATH'])
    assert not (home/'.codex').exists()
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=str(sock.getsockname()[1])
    url='http://127.0.0.1:'+port+'/'
    proc=subprocess.Popen(['./run.sh','--offline','--port',port],cwd=site,env=env)
    try:
        for i in range(3600 if fresh or mac else 500):
            assert proc.poll() is None
            try:
                with urlopen(url+'api/status',timeout=1) as f:state=json.load(f)
                assert state['snapshot']['total']==240 and not state['busy']
                with urlopen(url+'api/gpt-status') as f:
                    key=json.load(f)
                    assert not key['configured'] and key['source']=='none' and len(key['models'])==2
                    assert set(key['providers'])=={'openai','deepseek','gemini','claude','openrouter','compatible'}
                    assert all(not v['configured'] for v in key['providers'].values())
                with urlopen(url+'api/joint/USD',timeout=20) as f:
                    pool=json.load(f)
                    assert len(pool['history'])>0 and pool['updated']==state['snapshot']['updated']
                assert not (home/'.codex').exists()
                if mac:assert not (site/'.venv').exists()
                if fresh:assert (site/'.venv').is_dir() and not (site/'.venv').is_symlink()
                with urlopen(url+'api/USD') as f:data=json.load(f)
                assert all(v>=200 for v in data['counts'].values())
                with urlopen(url+'api/options') as f:q=json.load(f)
                with urlopen(url) as f:page=f.read().decode()
                with urlopen(url+'app.js') as f:app=f.read().decode()
                assert '<title>观澜 · 全球资产排行</title>' in page and 'href="guanlan.svg"' in page
                assert '<b>观澜</b>' in app and 'src="guanlan.svg"' in app
                with urlopen(url+'guanlan.svg') as f:
                    assert f.headers.get_content_type()=='image/svg+xml'
                    assert b'fill="#245ee9"' in f.read()
                for path in ['asset-view.js','investor.js','option-analysis.js','option-view.js','derivatives.js','portfolio.js','options.js','group-view.js','app.css','risk-model.js','rating.js','replay.js','evidence.js','method.md','marks/KO.png','api/CNY/KO','api/JPY/TSLA','api/HKD/0700.HK','api/KRW/005930.KS','api/EUR/BTC-USD']:
                    assert urlopen(url+path,timeout=3).status==200
                with urlopen(url+'api/delivery') as f:prices=json.load(f)
                assert set(prices)=={'BTC','ETH'} and {v['side'] for v in q}=={'call','put'}
                with urlopen(url+'api/listed') as f:items=json.load(f)['items']
                assert len(items)==len(securities) and sum(k['featured'] for k in items)==featured
                for symbol in ['AAPL','SPY','BRK-B','0700.HK','1211.HK']:
                    with urlopen(url+'api/chain/'+symbol) as f:pack=json.load(f)
                    assert pack['meta']['asset']==symbol and any(x.get('model') for x in pack['rows'])
                with urlopen(url+'api/kr-series/005930.KS') as f:assert json.load(f)['rows']
                for file in ['listed.js','listed.css','listed-position.js','listed-export.js','listed-analysis.js','listed-view.js','listed-worker.js','studio.css','pricing.js','joint.js','joint-worker.js','contracts.js','plan-view.js','screening.js','model-settings.js','machine.js','peg-motion.js']:
                    with urlopen(url+file) as f:assert len(f.read())>100
                print(package,'isolated start OK',len(rows)-1,'assets,',len(q),'crypto and',sum(t['count'] for t in items),'securities options.',tests,'CSV scenarios.',len(pool['history']),'joint histories. No online update.')
                break
            except OSError:time.sleep(.1)
        else:raise RuntimeError('startup timeout')
    finally:
        proc.terminate();proc.wait(timeout=10)
    exe=site/('runtime/bin/python3.11' if mac else '.venv/bin/python3')
    check="""import server,sys,os,market,numpy as np,requests,ssl
from listed_pricing import reprice_american
assert server.gpt_investor.status()['source']=='environment'
assert 'OPENAI_API_KEY' not in os.environ
assert ssl.create_default_context(cafile=requests.certs.where()).cert_store_stats()['x509_ca']>50
info=market.accel(np.eye(10))[1]
assert abs(reprice_american(dict(D=100,S=100,K=100,r=0,dividend=0,side='call',sigma=.2))['C']-4.1744)<.001
print('Isolated pricing, environment-key loading and acceleration OK',sys.version.split()[0],info['device'])
"""
    subprocess.run([str(exe),'-s','-B','-c',check],check=True,cwd=site,
                   env=dict(env,OPENAI_API_KEY='sk-'+secrets.token_urlsafe(32)))
    subprocess.run([str(exe),'-s','-B','tests/gpt.py'],check=True,cwd=site,env=env,timeout=35)
    subprocess.run([str(exe),'-s','-B','tests/providers.py'],check=True,cwd=site,env=env,timeout=45)
