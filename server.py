#!/usr/bin/env python3
"""Local-only site. The browser never needs to send a portfolio or amount."""
from __future__ import annotations
import argparse, gzip, json, mimetypes, os, secrets, subprocess, sys, threading, time
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from contextlib import closing
from snapshot import install as install_results
from source_status import read_missing
from urllib.parse import urlsplit, unquote
from concurrent.futures import ThreadPoolExecutor
import gpt_investor
from build import get,init,encode,unpack,run,log,logs,history,history_at,open_db
from market import ROOT,STORE,CURRENCIES,load
from chain_sources import US, HK, KR
from kr_chains import read_master, import_csv
import joint_market
LISTED=set(US+HK+KR)
CHAIN=STORE/'listed'
PUBLIC=ROOT/'public'
LOCK=threading.Lock()
REPRICE_LOCK=threading.Lock()
SETTINGS=STORE/'settings.json'
TOKEN=secrets.token_urlsafe(24)
state={'busy':False,'phase':'','jobs':{},'missing':{},'started':None,'result':None}
settings=load(SETTINGS,{'auto':True,'device':'auto'})
JOBS={'us_data.py':'美国行情','asia_data.py':'港韩行情','macro_data.py':'汇率、利率及加密资产','facts.py':'美国财报','asia_facts.py':'亚洲财报','fund_data.py':'基金费用与持仓'}
JOBS['options_data.py']='数字货币期权'
JOBS.update({'environment_data.py':'国债与实际利率','product_data.py':'基金估值与派息'})
JOBS['company_data.py']='公司估值与现金流'
def now():return datetime.now(timezone.utc)
def today():return (now().date()-timedelta(days=1)).isoformat()
def state_view():
    status=get('status')
    data=unpack(status) if status else {}
    return dict(state,settings=settings,token=TOKEN,today=today(),snapshot=data,history=logs(),days=history('USD'),nextHour='01:00 UTC',settlement=True)
def job(file,*args):
    if not (ROOT/file).is_file():return '资料未接入'
    state['jobs'][file]='更新中'
    try:
        p=subprocess.run([sys.executable,'-u',str(ROOT/file),*args],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=(3600 if file=='listed_data.py' else 600),text=True)
        (STORE/'logs').mkdir(exist_ok=True)
        (STORE/'logs'/(file+'.log')).write_text(p.stdout[-50000:])
        if p.returncode and not args:
            state.setdefault('missing',{}).update(read_missing(p.stdout,LISTED))
        return '完成' if p.returncode==0 else '部分来源未更新'
    except (OSError,subprocess.SubprocessError):
        return '连接超时，保留缓存'
def download_sources():
    # Valuation uses the same symbol's latest local exchange close. On a fresh
    # checkout the prices do not exist until asia_data.py finishes writing them.
    def collect(file):
        state['jobs'][file]=job(file)
        if file=='asia_data.py':
            state['jobs']['asia_facts.py']=job('asia_facts.py')
    state['jobs']['asia_facts.py']='等待港韩收盘价'
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(collect,[item for item in JOBS if item!='asia_facts.py']))

def refresh(network=True):
    state.update(started=now().isoformat(timespec='seconds'),jobs={},missing={},phase='下载公开行情' if network else '核对数据',result=None)
    try:
        if network:
            download_sources()
            if all(v!='完成' for v in state['jobs'].values()):raise ValueError('暂时无法连接数据源')
        state['phase']='计算排名，核对价格和交易日'
        status=run(settings['device'])
        if network:
            state['phase']='更新股票和 ETF 期权，计算波动率与价格变化'
            state['jobs']['listed_data.py']=job('listed_data.py')
        absent=status.get('cashBasis',{}).get('missing')
        if absent:state['missing']['价格或分红明细']=absent
        problems=sum(v!='完成' for v in state['jobs'].values())+bool(absent)
        state['result']='已更新' if not problems and not status['issues'] else '已更新可用数据，部分资料未更新。'
        log({'ok':True,'summary':state['result'],'jobs':dict(state['jobs']),'missing':dict(state['missing']),'snapshot':status})
    except Exception as exc:
        msg=str(exc)[:145] if isinstance(exc,ValueError) else type(exc).__name__
        state['result']='未切换数据，保留上次完整记录。'+msg
        log({'ok':False,'summary':state['result'],'jobs':dict(state['jobs']),'missing':dict(state['missing'])})
        print('Update failed:',repr(exc),flush=True)
    finally:
        state.update(busy=False,phase='')
def start(network=True):
    with LOCK:
        if state['busy']:return False
        state['busy']=True
        threading.Thread(target=refresh,args=(network,),daemon=True).start()
        return True
def option_refresh(symbol=None,uploaded=None):
    # A quote-only refresh never rebuilds or replaces the rankings.
    with LOCK:
        if state['busy']:return {'ok':False,'message':'本机正在更新行情，稍后再试。'}
        state.update(busy=True,phase='更新期权买卖报价')
    try:
        if uploaded is not None:
            try:
                from listed_data import price_all, catalog
                changed=import_csv(uploaded,unpack(get('USD')))
                report=price_all(changed)
                catalog(report)
                count=sum(not value for value in report.values())
                return {'ok':bool(count),'message':f'已核对并更新 {count} 只韩股的期权报价。' if count else '没有可核实的同期报价。'}
            except ValueError as exc:
                return {'ok':False,'message':str(exc)[:120]}
        file='listed_data.py' if symbol else 'options_data.py'
        result=job(file,'--symbol',symbol) if symbol else job(file)
        state['jobs'][file]=result
        ok=result=='完成'
        return {'ok':ok,'message':'已更新期权报价。' if ok else '部分报价未能更新，请查看各合约的报价时间。'}
    finally:
        with LOCK:state.update(busy=False,phase='')
def timer():
    # The service runs independently of browser tabs. Wake and restart both catch up.
    attempted=0
    while True:
        try:
            if settings['auto'] and not state['busy'] and time.time()-attempted>3600:
                x=get('status')
                if not x or (unpack(x)['asOf']<today() and now().hour>=1):
                    if start():attempted=time.time()
        except Exception as exc:print('timer',type(exc).__name__,flush=True)
        time.sleep(50)
class Handler(BaseHTTPRequestHandler):
    server_version='Guanlan/1'
    def log_message(self,*args):pass
    def allowed(self):
        return self.headers.get('Host') in (f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}')
    def answer(self,body,typ='application/json; charset=utf-8',code=200,zipped=False):
        self.send_response(code)
        self.send_header('Content-Type',typ)
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Frame-Options','SAMEORIGIN')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'")
        self.send_header('Cache-Control','public, max-age=86400' if typ.startswith(('image/png','font/')) else 'no-store')
        if zipped:
            if 'gzip' in self.headers.get('Accept-Encoding',''):self.send_header('Content-Encoding','gzip')
            else:body=gzip.decompress(body)
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        if self.command!='HEAD':
            try:self.wfile.write(body)
            except (BrokenPipeError,ConnectionResetError):pass
    def bad(self,code=404):
        self.answer(b'{"error":"unavailable"}',code=code)
    def do_HEAD(self):self.do_GET()
    def do_GET(self):
        if not self.allowed():return self.bad(403)
        path=unquote(urlsplit(self.path).path)
        if path.startswith('/api/'):
            key=path[5:]
            if key=='status':data=encode(state_view())
            elif key=='settlement':
                data=get('settlement')
                fallback=PUBLIC/'settlement.json.gz'
                if not data and fallback.is_file():data=fallback.read_bytes()
            elif key=='options':data=encode(load(STORE/'options.json',[]))
            elif key=='delivery':data=encode(load(STORE/'delivery.json',{}))
            elif key=='gpt-status':
                data=encode(gpt_investor.status())
            elif key.startswith('joint/') and key[6:] in CURRENCIES:
                try:data=joint_market.snapshot(key[6:])
                except (OSError,ValueError,KeyError):return self.bad(503)
            elif key=='listed':
                path=CHAIN/'catalog.json.gz'
                data=path.read_bytes() if path.is_file() else encode({'items':[]})
            elif key.startswith('chain/') and key[6:] in LISTED:
                path=CHAIN/(key[6:]+'.json.gz')
                data=path.read_bytes() if path.is_file() else encode({'rows':[]})
            elif key.startswith('kr-series/') and key[10:] in KR:
                master=read_master()
                data=encode({'date':master.get('asOf'),'source':master.get('source'),
                    'rows':[dict(info,code=s) for s,info in master['rows'].items() if info['asset']==key[10:]]})
            elif key.startswith('archive/'):
                parts=key.split('/')
                if len(parts)!=3 or parts[1] not in CURRENCIES:return self.bad()
                data=history_at(parts[1],parts[2])
            elif key=='holdings' or key.split('/')[0] in CURRENCIES:
                data=get(key)
            else:return self.bad()
            if not data:return self.bad()
            return self.answer(data,zipped=True)
        if path in ('/method.md','/verification.md'):
            paper=ROOT/'docs'/('评分方法.md' if path=='/method.md' else 'verification.md')
            if paper.is_file():return self.answer(paper.read_bytes(),'text/markdown; charset=utf-8')
            return self.bad()
        if path=='/':path='/index.html'
        f=(PUBLIC/path.lstrip('/')).resolve()
        if not f.is_relative_to(PUBLIC) or not f.is_file():return self.bad()
        typ=mimetypes.guess_type(f.name)[0] or 'application/octet-stream'
        if f.suffix=='.js':typ='text/javascript'
        blob=f.read_bytes()
        if typ.startswith('text/') or typ=='image/svg+xml':
            return self.answer(gzip.compress(blob,compresslevel=3),typ+'; charset=utf-8',zipped=True)
        self.answer(blob,typ)
    def do_POST(self):
        if not self.allowed() or self.headers.get('X-Vista')!=TOKEN or self.headers.get('Origin')!='http://'+self.headers['Host']:return self.bad(403)
        path=urlsplit(self.path).path
        if path=='/api/refresh':
            start()
        elif path=='/api/refresh-options':
            return self.answer(encode(option_refresh()),zipped=True)
        elif path=='/api/american-value':
            from listed_pricing import reprice_american
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 0<n<=1024:raise ValueError()
                payload=json.loads(self.rfile.read(n))
                with REPRICE_LOCK:result=reprice_american(payload)
                return self.answer(encode(result),zipped=True)
            except (ValueError,TypeError,RuntimeError,OverflowError,RecursionError):return self.bad(400)
        elif path.startswith('/api/refresh-chain/') and path.split('/')[-1] in US+HK and path.count('/')==3:
            return self.answer(encode(option_refresh(path.split('/')[-1])),zipped=True)
        elif path in ('/api/portfolio-judge','/api/gpt-key','/api/test-model'):
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 0<n<=5000 or self.headers.get_content_type()!='application/json':raise ValueError()
                payload=json.loads(self.rfile.read(n))
            except (ValueError,TypeError,RecursionError):return self.bad(400)
            if path=='/api/gpt-key':
                try:return self.answer(encode(gpt_investor.set_key(payload)),zipped=True)
                except ValueError:return self.bad(400)
            if path=='/api/test-model':
                return self.answer(encode(gpt_investor.test_connection(payload)),zipped=True)
            return self.answer(encode(gpt_investor.decide(payload)),zipped=True)
        elif path=='/api/import-kr':
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 0<n<=2_000_000:raise ValueError()
                body=json.loads(self.rfile.read(n))
                upload=body['csv']
                if not isinstance(upload,str):raise ValueError()
            except (ValueError,KeyError,TypeError):return self.bad(400)
            return self.answer(encode(option_refresh(uploaded=upload)),zipped=True)
        elif path=='/api/settings':
            try:
                n=int(self.headers.get('Content-Length',0))
                if not 0<n<512:raise ValueError()
                cfg=json.loads(self.rfile.read(n))
                if type(cfg['auto'])is not bool or cfg['device'] not in ('auto','mps','cpu','cuda'):raise ValueError()
                with LOCK:
                    changed=settings['device']!=cfg['device']
                    settings.update(auto=cfg['auto'],device=cfg['device'])
                    tmp=SETTINGS.with_suffix('.tmp')
                    tmp.write_text(json.dumps(settings));os.replace(tmp,SETTINGS)
                if changed and (STORE/'raw'/'SPY.json').is_file():start(False)
            except (TypeError,KeyError,ValueError):return self.bad(400)
        else:return self.bad()
        return self.answer(encode(state_view()),zipped=True)
if __name__=='__main__':
    arg=argparse.ArgumentParser()
    arg.add_argument('--port',type=int,default=4399)
    arg.add_argument('--refresh',action='store_true')
    arg.add_argument('--offline',action='store_true')
    a=arg.parse_args()
    init()
    try:
        with closing(open_db()) as db:
            installed=install_results(db)
        if installed:print('已载入随附的排行、走势和期权结果。',flush=True)
    except (OSError,ValueError,KeyError) as exc:
        raise SystemExit(f'无法载入随附结果。{exc} 请重新下载完整的观澜。') from exc
    if a.refresh:
        refresh()
        sys.exit(0 if logs()[0]['ok'] else 1)
    server=ThreadingHTTPServer(('127.0.0.1',a.port),Handler)
    if get('status') is None and (STORE/'raw'/'SPY.json').exists():
        try:run(settings['device'])
        except Exception as e:print('local build:',type(e).__name__)
    if not a.offline:threading.Thread(target=timer,daemon=True).start()
    print(f'观澜 · http://127.0.0.1:{server.server_port}/',flush=True)
    try:server.serve_forever()
    except KeyboardInterrupt:server.server_close()
