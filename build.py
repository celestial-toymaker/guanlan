"""Write one verified version in a SQLite transaction, retaining recent historical rankings."""
import os, sqlite3, gzip, json, sys, datetime as dt, argparse, time
from market import Market, CURRENCIES, ROOT, STORE, TERMS, VERSION
DB=STORE/'market.sqlite3'
def encode(obj):
    return gzip.compress(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode(),compresslevel=3,mtime=0)
def unpack(buf):return json.loads(gzip.decompress(buf))
def open_db():
    db=sqlite3.connect(DB,timeout=20)
    db.execute('PRAGMA busy_timeout=20000')
    return db
def init():
    STORE.mkdir(exist_ok=True)
    with open_db() as db:
        db.execute('PRAGMA journal_mode=WAL')
        db.execute('CREATE TABLE IF NOT EXISTS current (key TEXT PRIMARY KEY, payload BLOB NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS archive (day TEXT, currency TEXT, ranks BLOB NOT NULL,PRIMARY KEY(day,currency))')
        db.execute('CREATE TABLE IF NOT EXISTS revisions (day TEXT, currency TEXT, version TEXT, ranks BLOB NOT NULL,PRIMARY KEY(day,currency,version))')
        db.execute('CREATE TABLE IF NOT EXISTS runs (at TEXT PRIMARY KEY, info BLOB NOT NULL)')
def get(key):
    with open_db() as db:
        row=db.execute('SELECT payload FROM current WHERE key=?',(key,)).fetchone()
    return row[0] if row else None
def history(ccy):
    with open_db() as db:
        return [t[0] for t in db.execute('SELECT day FROM archive WHERE currency=? ORDER BY day DESC LIMIT 180',(ccy,))]
def history_at(ccy,day):
    with open_db() as db:
        row=db.execute('SELECT ranks FROM archive WHERE day=? AND currency=?',(day,ccy)).fetchone()
    return row[0] if row else None
def log(info):
    with open_db() as db:
        db.execute('INSERT OR REPLACE INTO runs VALUES(?,?)',(dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),encode(info)))
def logs():
    with open_db() as db:
        return [dict(at=at,**unpack(body)) for at,body in db.execute('SELECT at,info FROM runs ORDER BY at DESC LIMIT 12')]
def run(device='auto',dry=False,folder=STORE):
    start=time.monotonic()
    init()
    m=Market(folder=folder,device=device)
    store=[];archives=[];members={}
    now=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')
    for ccy in CURRENCIES:
        u,details,mat=m.build(ccy,True,members=members.setdefault(ccy,{}))
        print(ccy,u['counts'],round(time.monotonic()-start,2),flush=True)
        if min(u['counts'].values())<max(200, int(.9*len(m.index))):
            raise ValueError('有效覆盖不足，保留上次结果。'+ccy+' '+str(u['counts']))
        u['updated']=now
        # Any two assets can be compared with weights from the same published snapshot.
        store += [(ccy,encode(u)),(ccy+'/matrix',encode(mat))]
        for key,x in details.items():
            store.append((ccy+'/'+key,encode(x)))
        archives.append((m.asof,ccy,encode({'version':u['version'],'asOf':u['asOf'],'updated':now,
                'currency':ccy,'method':u['method'],'policy':u['policy'],'terms':u['terms'],'assets':[{'symbol':x['symbol'],'price':x.get('price'),'latest':x.get('latest'),
                'profile':details.get(x['symbol'],{}).get('basis'),'exposures':details.get(x['symbol'],{}).get('exposures'),
                'stats':{k:{i:j for i,j in v.items() if i!='spark'} for k,v in x['stats'].items()}} for x in u['assets']]})))
    from cash_events import settlement,verify_update
    tape=settlement(m,members,now)
    previous=get('settlement')
    bundled=ROOT/'public'/'settlement.json.gz'
    if not previous and bundled.is_file():previous=bundled.read_bytes()
    verify_update(tape,unpack(previous) if previous else None)
    store.append(('settlement',encode(tape)))
    store.append(('holdings',encode({k:v['holdings'] for k,v in m.fund.items() if v.get('holdings')})))
    status={'cashBasis':tape['coverage'],'updated':now,'asOf':m.asof,'total':len(m.index),'counts':u['counts'],'issues':m.issues,'version':VERSION,
            'duration':round(time.monotonic()-start,2),'engine':u['engine']}
    store.append(('status',encode(status)))
    if not dry:
        with open_db() as db:
            for day,ccy,body in archives:
                prior=db.execute('SELECT ranks FROM archive WHERE day=? AND currency=?',(day,ccy)).fetchone()
                if prior:
                    prev=unpack(prior[0])
                    if prev['version']!=VERSION:
                        db.execute('INSERT OR IGNORE INTO revisions VALUES (?,?,?,?)',(day,ccy,prev['version'],prior[0]))
            db.execute('DELETE FROM current')
            db.executemany('INSERT INTO current VALUES(?,?)',store)
            db.executemany('INSERT OR REPLACE INTO archive VALUES(?,?,?)',archives)
    print(status,flush=True)
    return status
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--device',choices=['auto','cpu','cuda','mps'],default='auto')
    parser.add_argument('--dry',action='store_true')
    a=parser.parse_args()
    status=run(a.device,a.dry)
    if not a.dry:log({'ok':True,'summary':'完成行情校验和六种币种的排名计算','snapshot':status})
