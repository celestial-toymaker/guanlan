"""Create a local portable copy with a consistent SQLite snapshot. No personal preferences."""
from pathlib import Path
import sqlite3,zipfile,tempfile,os,csv,json,gzip,subprocess,shutil
from scoring import DIMENSIONS
from listed_data import catalog as listed_catalog, US, HK, OUT
ROOT=Path(__file__).resolve().parent
STORE=ROOT/'store'
with tempfile.TemporaryDirectory(dir=ROOT/'tests') as work:
    work=Path(work)
    db=sqlite3.connect(STORE/'market.sqlite3')
    snap=sqlite3.connect(work/'market.sqlite3')
    db.backup(snap)
    db.close()
    snap.execute('PRAGMA journal_mode=DELETE')
    assert snap.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
    data=json.loads(gzip.decompress(snap.execute("SELECT payload FROM current WHERE key='USD'").fetchone()[0]))
    copies={ccy:json.loads(gzip.decompress(raw)) for ccy,raw in snap.execute("SELECT key,payload FROM current WHERE length(key)=3")}
    assert len(copies)==6
    ratings=ROOT/'全部评分明细.csv'
    with ratings.open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f)
        header=['规则版本','截止','本币','代码','名称','持有期','名次','总分','组内名次','组内数量']
        for name in DIMENSIONS:header.extend([name+'分',name+'占比%',name+'覆盖%'])
        for name in data['policy']['labels']:header.extend([name+'分',name+'权重%',name+'计入分',name+'资料覆盖%'])
        header.extend(['总覆盖%','旧名次','可复算部分名次','微调最好名次','微调最差名次','区间一开始','区间一结束','回报一%','利息一%','区间二开始','区间二结束','回报二%','利息二%','调整后回报波动比','持有周数','试算次数','超过利息','超过对照','对照次数','最差5%日损失均值%','最深10%回撤均值%','最大跌幅%','去最佳周后相对利息%','缺项'])
        writer.writerow(header)
        for ccy,record in sorted(copies.items()):
            for t,term in zip(('short','mid','long'),('短期','中期','长期')):
                for x in sorted(record['assets'],key=lambda z:z['stats'][t].get('rank',999)):
                    y=x['stats'][t];row=[record['version'],record['asOf'],ccy,x['symbol'],x['name'],term]
                    row.extend(y.get(k) for k in ('rank','score','peerRank','peers'))
                    for v in y.get('dimensions',[{}]*4):
                        row.extend(v.get(k) for k in ('score','weight','support'))
                    for i,w in enumerate(record['terms'][t][2]):
                        score=y.get('parts',[None]*6)[i]
                        row.extend([score,w,round(w*score/100,8) if score!=None else None,y.get('coverage',[0]*6)[i]])
                    row.extend(y.get(k) for k in ('support','oldRank','replayRank','minRank','maxRank'))
                    for r in y.get('intervals',[{},{}]):row.extend(r.get(k) for k in ('from','to','return','cash'))
                    row.extend(y.get(k) for k in ('adjusted','roll','trials','wins','beats','benchTrials','tail','cdar','dd','exBest','issue'))
                    assert len(row)==len(header)
                    writer.writerow(row)
    archive=ROOT/'逐期检验.csv'
    with archive.open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['本币','期限（月）','排名日','结束日','参评数量','名单','回报%','扣费后%','最大跌幅%','利息%','新旧名单之一','新名次相关','旧名次相关','年报最晚披露','可比美股数','未用报表%','加入报表%','可比美股原名单','可比美股新名单','报表编号'])
        for ccy,u in sorted(copies.items()):
            for entry in u['study']:
                for r in entry['points']:
                    v=r['filing'] or {}
                    for i,kind in enumerate(['新前十可回看部分','旧前十','全榜等额','VT','新前十提高防跌比重']):
                        writer.writerow([ccy,entry['period'],r['signal'],r['until'],r['n'],kind,r['returns'][i],r['net'][i],r['losses'][i],r['cash'],' '.join(r['picks'] if i==0 else r['oldPicks'] if i==1 else []),r['rankIC'],r['oldIC'],v.get('latest'),v.get('n'),v.get('base'),v.get('new'),' '.join(v.get('other',[])),' '.join(v.get('codes',[])),' '.join(v.get('source',[]))])
    # Take a self-contained public snapshot. Never package broker imports,
    # machine preferences, network logs, private cache files or local paths.
    listed=work/'listed'
    listed.mkdir()
    for s in US+HK:
        source=OUT/(s+'.json.gz')
        if source.is_file():shutil.copyfile(source,listed/source.name)
    tickers=listed_catalog(folder=listed)['items']
    index=ROOT/'证券期权覆盖.csv'
    scenarios=ROOT/'股票与ETF期权试算.csv'
    labels={x['symbol']:x['name'] for x in data['assets']}
    with index.open('w',encoding='utf-8-sig',newline='') as f,(work/'history.jsonl').open('w',encoding='utf8') as history:
        writer=csv.writer(f)
        writer.writerow(['标的','名称','类别','市场','交易日','资料来源','每张股数','到期日数','收录合约数','有卖价','有双边报价','能计算变化率','常用行权价合约数','韩股名录日期','韩股标准合约数','未能估价的原因','本机分析'])
        for t in tickers:
            s=t['asset']
            writer.writerow([s,labels[s]]+[t.get(k) for k in ('kind','market','date','source','size','dates','count','offers','books','models','featured','directory','series','note')]+['http://127.0.0.1:4399/#options/'+s])
            if not t['count']:continue
            blob=snap.execute('SELECT payload FROM current WHERE key=?',('USD/'+s,)).fetchone()
            detail=json.loads(gzip.decompress(blob[0])) if blob else {}
            print(json.dumps([s,{k:detail.get(k) for k in ('dates','native','source')}],separators=(',',':')),file=history)
    snap.close()
    catalog=ROOT/'资产说明与评估.csv'
    with catalog.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f)
        header=['代码','中文名称','类别','行业或用途','交易所','当地货币','最近交易日','当地收盘','美元折算','介绍','主要风险','比较产品','行情来源','年费率%']
        for t in ['短期','中期','长期']:
            header.extend([t+k+'分' for k in DIMENSIONS])
            header.extend([t+z for z in ['名次','分数','区间总回报%','从高点最大跌幅%','年化波动率%','风险观察起点','有效资料权重%','调整后回报波动比',*data['policy']['labels'],'试算次数','超过利息次数','改权重最好名次','改权重最差名次','最差5%日均损失%','最差10%回撤均值%']])
        w.writerow(header)
        for x in sorted(data['assets'],key=lambda z:z['stats']['mid'].get('rank',999)):
            row=[x.get(k) for k in ['symbol','name','category','sector','exchange','ccy','latest','close','price','about','risk','bench','feed','fee']]
            for t in ['short','mid','long']:
                y=x['stats'][t]
                row.extend(v.get('score') for v in y.get('dimensions',[{}]*4))
                row.extend(y.get(k) for k in ['rank','score','ret','dd','vol','riskStart','support','adjusted'])
                row.extend(y.get('parts',[None]*6))
                row.extend(y.get(k) for k in ['trials','wins','minRank','maxRank','tail','cdar'])
            assert len(row)==len(header)
            w.writerow(row)
    subprocess.run(['node','option-export.mjs',str(work)],cwd=ROOT,check=True)
    os.replace(work/'listed.csv',scenarios)
    files=[catalog,ratings,archive,index,scenarios,ROOT/'期权收益试算.csv',STORE/'kr-series.json.gz',ROOT/'tests/gpt-fixture.json']
    files.extend(ROOT/v for v in ['symbols.json','ciks.json','package.json','package-lock.json','requirements.txt'])
    for mask in ['*.py','*.md','*.command','*.sh','*.cmd','*.mjs','*.psv','public/**/*','docs/*.md','tests/*.py','tests/*.md','tests/*.mjs','store/raw/*.json']:
        files.extend(p for p in ROOT.glob(mask) if p.is_file() and not p.name.startswith('.'))
    files.extend(STORE/v for v in ['asia_facts.json','asia_lots.json','fundamentals.json','funds.json','options.json','delivery.json','products.json','companies.json','annual_filings.json','environment.json'])
    dest=ROOT/'观澜-本机版.zip'
    tmp=work/'build.zip'
    with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for p in sorted(set(files)):z.write(p,'vista/'+p.relative_to(ROOT).as_posix())
        for p in sorted(listed.glob('*.json.gz')):z.write(p,'vista/store/listed/'+p.name,compress_type=zipfile.ZIP_STORED)
        z.write(work/'market.sqlite3','vista/store/market.sqlite3',compress_type=zipfile.ZIP_STORED)
    with zipfile.ZipFile(tmp) as z:
        assert z.testzip() is None
        assert (z.getinfo('vista/观澜.command').external_attr>>16)&0o111
        assert (z.getinfo('vista/run.sh').external_attr>>16)&0o111
        print(len(z.namelist()),'files',round(tmp.stat().st_size/1e6,2),'MB')
    os.replace(tmp,dest)
