"""Verify refresh ordering and retention without any network I/O."""
from collections import Counter
from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import company_data
import product_data
import fund_data
import facts
from source_status import report_missing, read_missing, PREFIX
import server
import cash_events
import datetime as dt


def verify_sources(asian_result):
    order = []
    prices_done = threading.Event()
    other_source = threading.Event()

    def run_job(name):
        order.append(name)
        if name == 'asia_data.py':
            assert other_source.wait(3)
            prices_done.set()
            return asian_result
        if name == 'asia_facts.py':
            assert prices_done.is_set()
        else:
            other_source.set()
        return '完成'

    with patch.object(server, 'state', {'jobs': {}}), patch.object(server, 'job', side_effect=run_job):
        server.download_sources()
        assert Counter(order) == Counter(server.JOBS.keys())
        assert server.state['jobs']['asia_data.py'] == asian_result
        assert server.state['jobs']['asia_facts.py'] == '完成'
        assert set(server.state['jobs']) == set(server.JOBS)


def verify_failure():
    with patch.object(server, 'state', {'busy': True}), patch.object(server, 'job', return_value='离线'), \
            patch.object(server, 'run') as rank, patch.object(server, 'log') as log:
        server.refresh()
        rank.assert_not_called()
        log.assert_called_once()
        assert log.call_args.args[0]['ok'] is False
        assert not server.state['busy'] and '保留上次完整记录' in server.state['result']


def verify_fund_refresh():
    old = dict(fee=.15, feeFetchedAt='2026-12-05', asOf='2026-12-01',
               holdings=[['MSFT', 'Microsoft', 1.0]], fetchedAt='2026-12-05')
    prior = {'VTI': old, 'USMV': dict(old, feeSource='iShares'),
             'MTUM': dict(old, feeSource='iShares')}
    products = {s: ('https://example.invalid/'+s, .12) for s in ('IAU', 'USMV')}

    def fetch(url, key):
        if key in ('VTI.vanguard', 'USMV.csv'):
            raise OSError('unavailable')
        return b''

    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'funds.json'
        path.write_text(json.dumps(prior))
        missing = {}
        out = StringIO()
        with patch.object(fund_data, 'Fetcher', return_value=fetch), \
                patch.object(fund_data, 'catalog', return_value=products), \
                patch.object(fund_data, 'distributed', return_value=('2026-12-10', [('AAPL','Apple',2.)])), \
                redirect_stdout(out):
            updated = fund_data.update(path, requested=['VTI','USMV','MTUM','IAU'], missing=missing)
            assert report_missing(**missing)
        assert updated['VTI']['feeFetchedAt'] == old['feeFetchedAt']
        assert updated['VTI']['asOf'] == '2026-12-10'
        assert updated['USMV']['fee'] == .12 and updated['USMV']['holdings'] == old['holdings']
        assert updated['USMV']['fetchedAt'] == old['fetchedAt']
        assert updated['MTUM'] == prior['MTUM']
        assert updated['IAU']['scope'] == 'commodity' and not updated['IAU']['holdings']
        assert json.loads(path.read_bytes()) == updated
        expected = {'基金费率':['MTUM','VTI'], '基金持仓':['MTUM','USMV']}
        assert read_missing(out.getvalue(),server.LISTED) == expected
        assert read_missing(PREFIX+'{"fees":["VTI","VTI","unknown",{}],"other":["SPY"]}',server.LISTED)=={'基金费率':['VTI']}
        assert not read_missing(PREFIX+'invalid',server.LISTED)
        assert not report_missing(fees=[],holdings=[])
        worker = subprocess.CompletedProcess([],1,stdout=out.getvalue())
        state = {'jobs':{}, 'busy':True, 'missing':{'old':['QQQ']}}
        original = server.job

        def source(name):
            return original(name) if name == 'fund_data.py' else '完成'

        with patch.object(server, 'STORE', Path(folder)), patch.object(server, 'state', state), \
                patch.object(server.subprocess, 'run', return_value=worker), \
                patch.object(server, 'job', side_effect=source), \
                patch.object(server, 'run', return_value={'issues':{}}), patch.object(server, 'log') as log:
            server.refresh()
            info=log.call_args.args[0]
            assert info['ok'] and info['missing']==expected and state['missing']==expected
            assert info['jobs']['fund_data.py']=='部分来源未更新'
            assert '部分资料未更新' in info['summary'] and not state['busy']
            worker.returncode=0
            server.refresh()
            assert not state['missing'] and state['result']=='已更新'


def verify_partial_profiles():
    # Even one failed request should not look like a full refresh with a warm cache.
    with tempfile.TemporaryDirectory() as folder:
        root=Path(folder)
        (root/'symbols.json').write_text(json.dumps(dict(fund=['SPY'],bond=[],reit=[],hk=[],kr=[],us=['AAPL'])))
        for module,symbol,label in [(company_data,'AAPL','估值和现金流'),(product_data,'SPY','基金价格和派息')]:
            path=root/'previous.json'
            prior={symbol:{'retrieved':'2025-12-01','asOf':'2025-11-30'}}
            path.write_text(json.dumps(prior))
            out=StringIO()
            with patch.object(module,'BASE',root),patch.object(module,'OUT',path), \
                    patch.object(module.time,'sleep'),patch.object(module.requests,'Session') as client,redirect_stdout(out):
                client.return_value.get.side_effect=module.requests.ConnectionError('offline')
                try:
                    module.main()
                except SystemExit as exc:
                    assert exc.code==1
                else:
                    raise AssertionError('missed a partial update')
            assert json.loads(path.read_bytes())==prior
            assert read_missing(out.getvalue(),server.LISTED)=={label:[symbol]}


def verify_annual_transition():
    def doc(cik, form, period, filed):
        values = [dict(form=form, accn=str(cik)+'-a', end=period, filed=filed, val=150)]
        if form=='10-K':
            end=dt.date.fromisoformat(period)
            values.append(dict(values[0], end=end.replace(year=end.year-1).isoformat(), val=100))
        return dict(cik=str(cik).zfill(10), entityName=str(cik),
                    facts={'dei':{}, 'us-gaap':{'Assets':{'units':{'USD':values}}}})
    q=doc(2115436,'10-Q','2026-09-30','2026-11-02')
    prior=doc(34088,'10-K','2025-12-31','2026-02-18')
    docs={34088:prior,2115436:q}
    seen=[]
    def read(url):
        code=int(Path(url).stem[3:])
        seen.append(code)
        return docs[code]
    class AsOf(dt.date):
        @classmethod
        def today(cls):
            return cls(2027,3,1)
    with patch.object(facts.dt,'date',AsOf),patch.object(facts.time,'sleep'):
        old,hist=facts.annual_report('XOM',2115436,read)
        assert seen==[2115436,34088] and old['filing']=='2026-02-18'
        assert old['source'].endswith('CIK0000034088.json') and hist[0]['period']=='2025-12-31'
        seen.clear()
        docs[2115436]=doc(2115436,'10-K','2026-12-31','2027-02-22')
        new,all_years=facts.annual_report('XOM',2115436,read,hist)
        assert seen==[2115436] and new['filing']=='2027-02-22'
        assert [r['period'] for r in all_years]==['2025-12-31','2026-12-31']
        for bad in (prior,doc(2115436,'8-K','2026-06-30','2026-07-01')):
            docs[2115436]=bad
            try:
                facts.annual_report('XOM',2115436,read,hist)
            except ValueError:
                continue
            raise AssertionError('Invalid or unidentified issuer accepted')
        docs[2115436]=q
        try:
            facts.annual_report('OTHER',2115436,read)
        except ValueError:
            pass
        else:
            raise AssertionError('A quarterly report replaced an annual report')


def verify_deferred_holdings():
    products={s: ('https://example.invalid/'+s, .12) for s in ('MTUM','USMV')}
    old=dict(asOf='2026-12-01',holdings=[['OLD','Earlier',2.0]],fee=.10,feeSource='iShares')
    counts=Counter()
    def get(url,key):
        counts[key]+=1
        if key=='MTUM.csv' and counts[key]==1:
            raise fund_data.URLError(fund_data.socket.gaierror('temporary DNS failure'))
        if key=='USMV.csv':
            raise ValueError('bad file')
        return b''
    with tempfile.TemporaryDirectory() as folder:
        p=Path(folder)/'funds.json'
        p.write_text(json.dumps(dict.fromkeys(products,old)))
        missing={}
        with patch.object(fund_data,'Fetcher',return_value=get),patch.object(fund_data,'catalog',return_value=products), \
             patch.object(fund_data,'blackrock',return_value=('2026-12-29',[['TEST','Example',1.0]])),redirect_stdout(StringIO()):
            values=fund_data.update(p,requested=tuple(products),missing=missing)
        assert counts=={'ishareslist':1,'MTUM.csv':2,'USMV.csv':1}
        assert values['MTUM']['asOf']=='2026-12-29' and values['USMV']['asOf']==old['asOf']
        assert missing=={'holdings':['USMV']}


def verify_cash_events():
    day = 1000000000
    src = {'events': {'dividends': {'a': {'amount': .3, 'date': day}, 'b': {'amount': .12, 'date': day+40}},
                      'capitalGains': {'c': {'amount': .25, 'date': day+86400}}}}
    fresh = cash_events.distributions(src,dt.timezone.utc,'2001-09-10')
    assert fresh == [['2001-09-09',.42,'income'],['2001-09-10',.25,'capital']]
    assert cash_events.distributions(src,dt.timezone.utc,'2001-09-09') == fresh[:1]
    old=[['1999-01-01',1,'income'],['2001-09-09',.4,'income']]
    assert cash_events.merge_events(old, fresh,'2001-01-01') == old[:1]+fresh

    def tape(events, count=240):
        return {'coverage':{'assets':count},'symbols':list(range(240)),
                'assets':{'X':{'dates':[100,200],'events':events}}}

    original=tape([[95,.5,'income'],[129,.4,'income'],[160,.3,'income']])
    complete=tape([[130,.4,'income'],[160,.25,'income']])
    cash_events.verify_update(complete,original)
    for bad in (tape([],0),tape([]),tape([[130,.4,'income']]),tape([[130,.4,'capital'],[160,.3,'income']])):
        try:
            cash_events.verify_update(bad,original)
        except ValueError:
            continue
        raise AssertionError('An incomplete distribution update was accepted')
    print('Verified dated distributions, cutoff, refresh merge and partial-feed rejection.')


if __name__ == '__main__':
    verify_annual_transition()
    verify_deferred_holdings()
    print('Verified issuer changes, dated annual history and targeted recovery of holdings.')
    verify_cash_events()
    verify_sources('完成')
    verify_sources('部分来源未更新')
    verify_failure()
    verify_fund_refresh()
    verify_partial_profiles()
    print('Verified parallel sources, exchange closes before Asian financials and offline retention.')
    print('Verified partial fee and holdings updates, public symbols only, old dates, recovery and profile failures.')
