"""Asset-specific evidence. Today's snapshots are NEVER passed to the historical replay."""
from __future__ import annotations
from collections import defaultdict
from datetime import date as Date
from math import isfinite
import numpy as np

def number(x):
    return isinstance(x,(int,float)) and isfinite(x)

def valid_date(asof,value,days):
    try:return 0<=(Date.fromisoformat(asof)-Date.fromisoformat(str(value)[:10])).days<=days
    except (ValueError,TypeError):return False

def build_profiles(m,items,details,products,companies):
    """Partially pool small peer sets toward a 50-point neutral prior.
    Each subtest compares the same field with a single unambiguous cohort.
    """
    by=defaultdict(list)
    for x in items:
        sym=x['symbol'];t=x['group'];sec=x['sector']
        d=details.get(sym,{})
        if not d:continue
        f=d.get('fact',{})
        b=m.fund.get(sym,{})
        prod=products.get(sym,{})
        if prod.get('symbol')!=sym or not valid_date(m.asof,prod.get('asOf'),10):prod={}
        co=companies.get(sym,{})
        if co.get('symbol')!=sym or co.get('currency')!=x.get('ccy') or not valid_date(m.asof,co.get('asOf'),10):co={}
        if sym=='0823.HK' and co:prod=co
        rows=[]
        def add(label,weight,value,group,unit='%',up=True,stamp=None,source=None,note=None):
            if not number(value):value=None
            row={'label':label,'value':round(value,7) if value!=None else None,'weight':weight,'unit':unit,
                 'higher':up,'date':stamp,'group':group,'url':source,'note':note,'part':50.,'valid':False}
            rows.append(row)
            if value!=None:by[(label,group)].append((value if up else -value,row))
        def fee(w):
            checked=b.get('feeFetchedAt') or b.get('fetchedAt')
            ok=valid_date(m.asof,checked,100) or valid_date(str(checked)[:10],m.asof,2)
            v=x['fee'] if ok and sym not in ('WEAT','CORN') else None
            add('每年收取的费用',w,v,x['category']+'产品','%',False,(checked or '')[:10],b.get('feeUrl'),
                '费用已从基金里扣过。在此只比较今后的持有成本。' if sym not in ('CORN','WEAT') else '只查到收支平衡费用，无法与普通年费率直接比较。')
        def concentration(w):
            h=b.get('holdings',[])
            ok=len(h)>=10 and valid_date(m.asof,b.get('asOf'),100)
            top=sum(sorted([float(z[2]) for z in h if z[2] and z[2]>0],reverse=True)[:10]) if ok else None
            add('十大持仓占比',w,top if top!=None and top<=100 else None,'股票及地产基金','%',False,b.get('asOf'),b.get('url'),
                '按已披露的前十项持仓相加。集中在少数公司时，一家公司出问题影响更大。')
        def payout(w,group):
            add('过去一年派息占现价',w,prod.get('distribution'),group,'%',True,prod.get('asOf'),prod.get('url'),
                '过去派过的钱与价格相比，不能当作明年的利息，也可能包含退还的本金。')
        def book(w,group):
            okay=valid_date(m.asof,f.get('bookDate'),550) and (not f.get('shareDate') or valid_date(m.asof,f.get('shareDate'),550))
            bps=f.get('bookPerShare')
            from_facts=bool(okay and number(bps) and bps>0 and x.get('close'))
            v=x['close']/bps if from_facts else co.get('pb')
            add('股价是每股净资产的几倍',w,v,group,'倍',False,f.get('bookDate') if from_facts else co.get('asOf'),
                (f.get('bookSource') or f.get('source')) if from_facts else co.get('url'),
                '同样一份账面净资产，价格越低，这项分越高。品牌、技术等价值未必记在账上。')
        annual=valid_date(m.asof,f.get('period'),550) and (not f.get('filing') or f['filing']<=m.asof)
        def fact(name,w,value,group,up=True,desc=''):
            add(name,w,value if annual else None,group,'%',up,f.get('period'),f.get('source'),desc)
        def current(name,key,w,group,note,up=True,unit='%'):
            add(name,w,co.get(key),group,unit,up,co.get('asOf'),co.get('url'),note)
        if (t=='reit' or sym=='0823.HK') and not x['fund']:
            name='房地产信托 · 收入与负债'
            payout(30,'房地产信托')
            ratio=f.get('equity')/f['assets']*100 if f.get('assets') and number(f.get('equity')) else None
            fact('总资产中属于股东的比例',35,ratio,'房地产信托',True,'用股东权益占总资产的比例粗看举债压力。')
            current('价格是每份经营收益的几倍','pffo',35,'房地产信托','用房地产信托常用的 FFO 调整折旧与出售收益的影响。可用于派息的现金还要考虑维修等开支。',False,'倍')
        elif t in ('us','kr','hk'):
            financial=sec=='金融'
            group=sec+'行业'
            name=group+' · 价格与盈利'
            current('每百元市值对应的利润','ep',25 if financial else 15,group,'以最近十二个月净利润与当前价格相比，盈利越多，分数越高。')
            if financial:
                book(35,group)
                fact('每百元股东资金赚到的净利润',40,f.get('roe'),group,True,'金融企业借钱的用途与一般企业不同。统一用最近完整年度净利润除以年初和年末股东资金的平均值。')
            else:
                book(15,group)
                current('每百元市值对应的剩余现金','fcf',15,group,'经营收到的钱扣掉购建设备等支出，再和市值相比。扩建时也可能暂时为负。')
                current('每百元投入资本赚到的回报','roic',15,group,'用税后经营利润与企业经营投入的资本相比。不同公司的资本口径可能有差异。')
                op=f.get('operatingIncome')
                base=(f['assets']+f['priorAssets'])/2 if f.get('assets') and f.get('priorAssets') else None
                val=op/base*100 if base and base>0 and number(op) else None
                fact('每百元资产赚到的营业利润',20,val,group,True,'过去一个财年营业利润除以年初、年末总资产的平均值。')
                ratio=f.get('equity')/f['assets']*100 if f.get('assets') and number(f.get('equity')) else None
                fact('总资产中属于股东的比例',10,ratio,group,True,'股东自己的资金占比越大，越不依赖负债。')
                fact('一年内总资产增幅',10,f.get('growth'),group,False,'相对同行，扩张较慢时此项较高。缩减资产也可能来自经营困难。')
        elif t=='fund':
            name='股票基金 · 价格、分散程度与费用'
            add('股价是年度利润的几倍',45,prod.get('pe'),'股票基金','倍',False,prod.get('asOf'),prod.get('url'),
                '基金所持公司的市盈率。便宜也可能因为公司利润在下滑。不同基金对亏损公司的处理可能有差异。')
            concentration(30);fee(25)
        elif t=='bond':
            name='债券基金 · 派息与利率风险'
            payout(35,'债券基金')
            add('利率升一个百分点时的估计跌幅',25,x.get('duration'),'债券基金','%',False,None,None,
                '按网站设定的近似久期估算。高派息可能伴随违约风险。不是发行方公布的实时久期。')
            add('高息债遇冷时的平均涨跌',20,x.get('creditWeek'),'债券基金','%',True,m.asof,None,
                '过去三年，高息债基金 HYG 相对美债基金 IEI 表现最差的两成周里，这只基金的美元平均周回报。')
            fee(20)
        elif t=='reit':
            name='房地产基金 · 派息、分散程度与费用'
            payout(45,'房地产基金');concentration(30);fee(25)
        elif t=='commodity':
            name='商品 · 持有成本与分散效果'
            fee(35)
            add('物价上涨预期明显升高时的表现',35,x.get('inflationWeek'),'商品产品','%',True,m.asof,'https://fred.stlouisfed.org/series/T10YIE',
                '过去三年，美债市场对通胀的预期升幅排在前两成的周里，产品平均每周的涨跌。债券价格也会受流动性影响。期货到期更换合约的成本计入产品表现，缺少完整报价，无法单独拆开。')
            add('股债同跌时的表现',30,x.get('crossStress'),'商品产品','%',True,m.asof,None,'过去三年全球股票和美国综合债券同跌的周内，产品周涨跌幅的平均值，按所选货币计算。')
        else:
            name='加密资产 · 全天交易与市场风险'
            add('周末与工作日的成交额之比',30,x.get('weekend'),'加密现货','倍',True,m.asof,d.get('source',{}).get('url'),
                '近 90 天周末和工作日的日成交额中位数之比，只代表所用交易场所。')
            add('比特币下跌时的平均涨跌',35,x.get('btcDown'),'加密现货','%',True,m.asof,None,'用过去三年比特币下跌的各周比较，按所选货币计算。')
            add('交易最冷清时的成交额占平常的比例',35,x.get('thinDays'),'加密现货','%',True,m.asof,d.get('source',{}).get('url'),
                '最近 365 天中，成交额最低的一成日子，平均每天的美元成交额除以全期中位数。只能反映这个市场的成交情况。')
        assert sum(r['weight'] for r in rows)==100
        d['basis']={'name':name,'rows':rows,'product':prod,'company':co}
    for pairs in by.values():
        n=len(pairs)
        values=np.asarray([v for v,_ in pairs])
        for v,row in pairs:
            row['n']=n
            if n<5:continue
            raw=100*((values<v).sum()+((values==v).sum()-1)*.5)/(n-1)
            row.update(part=round(float(50+(raw-50)*n/(n+8)),6),valid=True,percentile=round(float(raw),5))
    for x in items:
        d=details.get(x['symbol'],{})
        if 'basis' not in d:continue
        profile=d['basis']
        score=sum(z['part']*z['weight'] for z in profile['rows'])/100
        support=sum(z['weight'] for z in profile['rows'] if z['valid'])
        profile.update(score=round(score,6),support=support)
        x.update(basisScore=profile['score'],basisSupport=support,basisTitle=profile['name'])
        for row in profile['rows']:
            if not row['valid']:
                row['cause']='可比较的记录不足 5 项' if row.get('value')!=None else '缺资料、已过期或不适用'
