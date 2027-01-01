// Exercise personal net comparisons independently of the market scoring tests.
import assert from 'node:assert/strict'
import {preset,taxProfile,validateProfile,regions,sources,marketSources} from '../public/tax-rules.js'
import {treatment,yearOf,exceedsYear} from '../public/tax-math.js'
import {axisContent} from '../public/asset-view.js'
import {extraCards} from '../public/rating.js'
import {prices} from '../public/base.js'
import {cashFlows,cashFlowCSV,spotScenario,embeddedCost,netRanks,netExport,netColumns,netCurve,netStatement,adjustedRisk} from '../public/net-view.js'
import {hurdleAfter,billingMonths,cashContext,compareCash,toDay,fixing,settleAccount,scenarioSpot,optionAccount,optionPosition,optionLeg,optionSettlement,sizeOrder,dealing,tradingLevy} from '../public/cash-ledger.js'
import {netStudy} from '../public/net-study.js'
import {identityDefaults,defaultKinds} from '../public/investor.js'
import {jointSearch,resolveSearch,prepareAllocation,judgeRequest,expandMarket} from '../public/joint.js'
import {entry,expiryResult,assess,resultAt,optionRows,validBook} from '../public/option-analysis.js'
globalThis.ResizeObserver=class {}
const {decisionRows}=await import('../public/plan-view.js')
import {jointAt,optionRisk} from '../public/portfolio-net.js'
const base=process.argv[2]
const get=async key=>{
 const r=await fetch(base+'/api/'+key)
 assert(r.ok,key+' '+r.status)
 return r.json()
}
const close=(x,y,tolerance=1e-7)=>assert(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<tolerance,`${x} != ${y}`)
const sum=values=>values.reduce((n,x)=>n+x,0)
function check(z){
 assert(!z.error,z.error)
 close(z.profit,z.balance-z.amount)
 close(z.gain+z.dividends,z.gross)
 close(z.profit,z.gross-z.costs-z.tax)
 close(z.idle+z.invested+z.opening+z.entry,z.amount)
 close(z.costs,sum(Object.values(z.fees)))
 const t=z.taxes
 close(z.tax,t.withheld+t.prepaid+t.capital+t.dividend)
 close(z.roi,z.profit/z.amount)
 assert(z.idle>=-1e-6&&z.costs>=0&&z.tax>=0)
 assert.equal(netExport(z).length,netColumns().length)
 const all=cashFlows(z)
 close(sum(all.map(line=>line.cost)),z.costs,1e-5)
 close(sum(all.map(line=>line.tax)),z.tax,1e-5)
 close(all.at(-1).balance,z.balance,1e-5)
 close(sum(all.map(line=>line.amount)),z.amount+z.gross,1e-5)
 for(const row of all)if(row.unit)close(row.fx*row.native,row.amount,1e-5)
}
for(const [start,end,n] of [
 ['2024-01-31','2024-02-29',1],['2024-01-31','2024-03-01',2],
 ['2024-01-31','2024-03-31',2],['2024-01-31','2024-04-01',3],
 ['2024-01-01','2025-01-01',12],['2025-01-01','2025-02-01',1],
 ['2024-02-29','2025-02-28',12],['2026-01-01','2026-01-01',0]
])assert.equal(billingMonths(toDay(start),toDay(end)-toDay(start)),n)
const [tape,usd,stat]=await Promise.all([get('settlement'),get('USD'),get('status')])
assert(stat.settlement&&tape.format===1&&tape.updated===usd.updated&&tape.asOf===usd.asOf)
assert.equal(tape.symbols.length,240)
assert.equal(Object.keys(tape.fx).length,10)
assert.equal(tape.coverage.assets,240)
assert.equal(tape.coverage.events,sum(Object.values(tape.assets).map(x=>x.events.length)))
assert(tape.coverage.events>5000)
for(const d of Object.values(tape.assets)){
 assert.equal(d.dates.length,d.close.length)
 assert(d.dates.every((x,i)=>!i||x>d.dates[i-1]))
 assert(d.close.every(v=>v>0))
 assert(d.events.every(([day,per])=>day>=d.dates[0]&&day<=d.dates.at(-1)&&per>0))
}
assert.equal(tape.assets['9988.HK'].events.filter(v=>v[3]==='USD').length,4)
assert(!tape.assets['069500.KS'].events.some(v=>v[0]===toDay('2022-10-27')))
const x={symbol:'T',market:'US',ccy:'USD',price:100,fx:1,lot:1,group:'us'}
const manual=(amount=1000)=>Object.assign(preset('其他地区',amount),{gain:20,div:25,usSource:10,hShare:10,option:15,coin:12,optionCoin:17,credit:'allow'})
const plain=manual()
plain.fees.sec=plain.fees.taf=false
const pay=(a,x,v,move,days=3,start=a.day,per=0,ex=1)=>scenarioSpot(a,x,{quantity:v/100,value:v,days,move,start,
 payouts:per?[{day:start+ex,ccy:'USD',rate:1,value:per,home:1}]:[]})
{
 const t=structuredClone(plain),f=t.fees
 Object.assign(f,{deposit:2,intermediary:1,depositRate:.5,withdraw:3,withdrawRate:.2,monthly:1,annualFixed:3.65,annual:1,borrowed:20,finance:5,other:1.25})
 Object.assign(f.orders.US,{buy:.1,sell:.5,per:.04,min:2,cap:4,fixed:.25,slip:.1,spread:.2,clearing:.01,serviceTax:10,
  buyOther:.05,sellOther:.05,custody:1,custodyPer:.365,income:1,incomeMin:.5,incomeFixed:.15,incomePer:.02})
 const a=cashContext(t,tape),l=pay(a,x,800,.25,365,toDay('2025-02-01'),40)
 const z=settleAccount(a,[l])
 check(z)
 const buy=2.25+.4+1.6+.08+.265,sell=4.25+.5+2+.08+.475
 close(l.entry.total,buy);close(l.exit.total,sell)
 close(z.fees.broker,6);close(z.fees.platform,1.4)
 close(z.fees.interest,8)
 close(z.fees.custody,18+8*.365+12+3.65)
 close(z.fees.collection,.81)
 close(z.fees.funding,8)
 close(z.taxes.withheld,4);close(z.taxes.dividend,6)
 const capital=(200-buy-sell)*.2
 close(z.taxes.capital,capital)
 const cash=1000+240-buy-sell-8-8-18-8*.365-12-3.65-.81-1.25-10-capital
 close(z.balance,cash*.998-3)
 assert.equal(sizeOrder(a,x,800,100,1).quantity,7)
 assert.equal(sizeOrder(a,{...x,lot:10},800,100,1),null)
 assert(!/NaN|undefined|Infinity/.test(netStatement({...z,legs:[{...l,incomes:[]}]})))
 t.overrides.T={buyCharge:5,sellCharge:1}
 const fixed=dealing(cashContext(t,tape),x,'buy',800,8,1)
 close(fixed.total,5+1.6)
 assert.equal(fixed.statutory+fixed.serviceTax+fixed.clearing+fixed.platform,0)
 const h=structuredClone(plain)
 Object.assign(h.fees,{buyFX:.25,fxFixed:2,fxMin:3})
 const v=cashContext(h,tape)
 close(dealing(v,{...x,ccy:'HKD',market:'HK'},'buy',100,10,.125).fx,5)
 close(dealing(v,x,'buy',100,1,1).fx,0)
 assert.equal(validateProfile(t),'')
 t.fees.depositRate=100
 assert(validateProfile(t))
}
{
 const t=manual(),f=t.fees
 close(tradingLevy(f,{market:'HK'},'buy',10000,100,f.orders.HK),10+.27+.02+.57+.42)
 close(tradingLevy(f,{market:'HK',fund:true},'sell',10000,100,f.orders.HK),.27+.02+.57+.42)
 close(tradingLevy(f,{market:'KR'},'sell',1000000,100,f.orders.KR),2000)
 close(tradingLevy(f,x,'sell',10000,100,f.orders.US),.21+.02)
 close(tradingLevy(f,x,'buy',10000,100,f.orders.US),0)
 assert(Number.isNaN(fixing(tape,'HKD',1)))
}
{
 // The ex date belongs to an existing holder. Split-adjusted close and
 // cash must enter once each. A different exit FX can create taxable gain.
 const d=toDay('2025-03-03')
 const f={asOf:'2025-03-05',fx:{CNY:{dates:[d,d+1,d+2],values:[7,7.1,7.7]}},
   assets:{T:{dates:[d,d+1,d+2],close:[100,90,100],events:[[d+1,10,'income']],currency:'USD'}}}
 let a=cashContext(plain,f)
 const z=compareCash(a,x,d,d+2)
 check(z);close(z.balance,1075);close(z.dividends,100);close(z.gain,0)
 close(compareCash(a,x,d+1,d+2).dividends,0)
 a=cashContext({...plain,home:'CNY'},f)
 const y=compareCash(a,x,d,d+2)
 close(y.taxes.capital,700*.2/7.7)
 close(y.taxes.dividend,15)
 close(netCurve(a,x,1,d+2,Infinity,d).values.at(-1),y.balance)
 assert(compareCash(a,x,d-90,d+2).error)
}
{
 const t={...plain,optionSame:true,free:30,losses:10,divFree:10}
 const a=cashContext(t,tape),start=toDay('2025-01-02')
 const u=pay(a,x,300,.5,4,start,20),v=pay(a,{...x,symbol:'U'},200,-.25,4,start,10)
 const z=settleAccount(a,[u,v])
 check(z)
 close(z.taxes.capital,12)
 close(z.taxes.dividend+z.taxes.withheld,5)
 close(settleAccount(a,[v,u]).tax,z.tax)
 close(settleAccount(a,[v]).taxes.capital,0)
 close(settleAccount(a,[u,pay(a,x,200,-.25,4,start+365)]).taxes.capital,22)
 const b=cashContext({...plain,overrides:{T:{saleHold:10,div:5}}},tape)
 const w=settleAccount(b,[pay(b,x,300,.5,1,start,20)])
 check(w);close(w.tax,45+2+1);close(w.taxes.capital,0)
 assert.equal(yearOf(toDay('2026-04-05'),'英国'),2025)
 assert.equal(yearOf(toDay('2026-04-06'),'英国'),2026)
 assert.equal(yearOf(toDay('2026-06-30'),'澳大利亚'),2025)
 assert(!exceedsYear(toDay('2024-02-29'),toDay('2025-02-28')))
 assert(exceedsYear(toDay('2024-02-29'),toDay('2025-03-01')))
 const us=Object.assign(preset('美国'),{gain:30,long:15,div:30,qualified:100,fees:plain.fees})
 const c=cashContext(us,tape)
 for(const [days,expected] of [[60,30],[61,15]]){
  close(settleAccount(c,[pay(c,x,300,0,days,start,100,30)]).tax,expected)
 }
 assert(treatment(c.t,{...x,symbol:'GLD'}).problem)
 // A broker's local top-up is already net of tax credited at source.
 const cn=cashContext({...preset('中国内地'),fees:plain.fees,hkRoute:'connect',overrides:{T:{div:4}}},tape)
 const hk=settleAccount(cn,[pay(cn,{...x,market:'HK'},300,0,15,start,100)])
 close(hk.taxes.withheld,20);close(hk.taxes.dividend,4)
 const kr=cashContext({...preset('韩国'),krIncome:20000000},tape)
 assert(settleAccount(kr,[pay(kr,x,500,.2,10,start,100)]).error)
}

const personal=(region,amount=10000,ccy='USD')=>{
 const t=preset(region,amount,ccy)
 for(const [key,value] of Object.entries({gain:20,div:20,long:15,marginal:30,otherForeign:0,otherBase:0,regularTax:0,option:11,coin:15,optionCoin:17,hShare:10})){
  if(t[key]==='')t[key]=value
 }
 return t
}
{
 const codes=new Set(marketSources.split(' '))
 assert.equal(Object.keys(regions).length,15)
 for(const r of Object.keys(regions)){
  for(const k of regions[r].refs.split(' '))if(k)codes.add(k)
  const t=personal(r),a=cashContext(t,tape)
  const v=compareCash(a,usd.assets.find(v=>v.symbol==='AAPL'),a.day-365,a.day)
  check(v)
  assert(!treatment(a.t,x).problem)
  assert(validateProfile({...t,usSource:-1}))
  assert(validateProfile({...t,amount:Infinity}))
  assert(validateProfile({...t,overrides:{X:{buyCharge:-1}}}))
  assert(validateProfile({...t,overrides:{X:{gain:101}}}))
 }
 for(const k of codes)assert(sources[k]?.[0]&&sources[k][1].startsWith('https://'),k)
 assert.equal(taxProfile(personal('加拿大')).gain,15)
 assert.equal(taxProfile(personal('澳大利亚')).long,15)
 assert(treatment(taxProfile(preset('韩国')),{...x,market:'CR',symbol:'BTC-USD'},true).problem)
 const k=taxProfile(preset('韩国'))
 assert.equal(treatment(k,{...x,market:'KR'}).rate,0)
 assert.equal(treatment(k,x,true).rate,.11)
 assert.equal(treatment(k,x).rate,.22)
 const h=treatment({...taxProfile(preset('中国内地')),hkRoute:'connect'},{...x,market:'HK'})
 close(h.rate,0);close(h.withholding,.2)
 // Incremental minimum tax over the household threshold.
 const tw={...personal('中国台湾'),otherForeign:999999,otherBase:7100000,regularTax:50000,fees:plain.fees}
 const a=cashContext(tw,tape)
 const z=settleAccount(a,[pay(a,x,300,.2)])
 close(z.taxes.capital,((7100000+999999+60*a.home-7500000)*.2-50000)/a.home)
}
let ranks=0,periods=0
for(const c of ['USD','CNY','HKD','JPY','KRW','EUR']){
 const data=c==='USD'?usd:await get(c)
 const by=Object.fromEntries(data.assets.map(x=>[x.symbol,x]))
 const t=manual(2e5)
 t.overrides.ACN={withholding:18}
 const a=cashContext(t,tape,c)
 const s={data,account:a}
 for(const key of ['short','mid','long']){
  const v=netRanks(s,key)
  assert.equal(v.n,240,v.missing.map(x=>x.symbol+' '+x.error).join(', '))
  for(const [i,row] of v.qualified.entries()){
   assert(i===0||row.ret<=v.qualified[i-1].ret)
   assert(row.rank>0&&row.rank<=i+1)
   check(row);ranks++
  }
 }
 const report=netRanks(s,'mid').by.SCHD
 const [fields,...events]=cashFlowCSV(report)
 assert(events.every(row=>row.length===fields.length&&row.every(v=>typeof v==='string'||Number.isFinite(v))))
 assert(events.length>4)
 close(events.at(-1)[11],report.balance,1e-5)
 assert(netStatement(report,'SCHD').includes('导出资金流水'))
 const raw=by.SCHD.stats.mid
 const path=netCurve(a,by.SCHD,12,a.day,Infinity,toDay(raw.start))
 close(path.values.at(-1),netRanks(s,'mid').by.SCHD.balance)
 assert(adjustedRisk(a,by.SCHD,12).dd<=0)
 for(const study of data.study){
  const result=netStudy(a,by,study)
  assert(result.n>0)
  for(const p of result.points){
   periods++
   assert.equal(p.methods.length,12)
   for(const m of p.methods)if(m&&!m.error){
    close(m.profit,m.gross-m.costs-m.tax)
    close(m.balance,m.profit+a.amount)
    close(m.ret,100*m.profit/a.amount)
   }
  }
 }
}
console.log('Validated',ranks,'net rankings,',periods,'dated comparison windows, all regions and transaction ledgers')
{
 // Physical exercise versus cash settlement, non-exercise, and an
 // out-of-the-money put. At no point use a mid-price or a second spread.
 const t=structuredClone(plain)
 Object.assign(t.fees.orders.USO,{per:.65,exercise:2,spread:9})
 Object.assign(t.fees.orders.US,{buy:.2,sell:.1})
 const a=cashContext(t,tape)
 const q={asset:'T',listed:true,market:'US',ccy:'USD',side:'call',date:'2026-12-31',S:100,K:100,D:30,size:100,min:1,ask:2,fees:.2,exerciseFee:.1}
 const p=optionPosition(a,q,entry(q))
 close(p.standalone,200.85)
 close(p.entry.impact,0)
 const z=optionSettlement(p,expiryResult(q,110))
 check(z)
 close(z.legs[0].exit.total,2.1+11)
 assert(!netStatement(z,q.asset).includes('含分红预扣'))
 close(z.profit,(1000-13.1-200.85)*.85)
 close(optionSettlement(p,expiryResult(q,100)).roi,-1)
 close(optionSettlement(p,expiryResult(q,100.01)).roi,-1)
 const put={...q,side:'put'}
 const b=optionPosition(a,put,entry(put))
 close(optionLeg(b,expiryResult(put,90)).exit.total,2.1+18)
 close(optionSettlement(b,expiryResult(put,110)).roi,-1)
 const kr={...q,asset:'T.KS',ccy:'KRW',market:'KR',size:10}
 const c=optionPosition(a,kr,entry(kr),1,1)
 close(optionLeg(c,expiryResult(kr,110)).exit.total,.1)
 const cheaper=structuredClone(t)
 cheaper.overrides.T={optionBuy:5,optionSell:6}
 const d=optionPosition(cashContext(cheaper,tape),q,entry(q))
 close(d.standalone,205)
 close(optionLeg(d,expiryResult(q,110)).exit.total,17)
 close(optionLeg(d,expiryResult(q,110),{fx:.9}).proceeds,900)
}

const [pool,matrix,holdings,coins,delivery]=await Promise.all([get('joint/USD'),get('USD/matrix'),get('holdings'),get('options'),get('delivery')])
const {quotes,history,series}=expandMarket({},pool)
const sample=personal('韩国',100000)
Object.assign(sample,{usSource:15})
Object.assign(sample.fees,{deposit:8,withdraw:12,buyFX:.1,sellFX:.15,monthly:1,annual:.2})
Object.assign(sample.fees.orders.US,{buy:.02,sell:.03,fixed:1})
Object.assign(sample.fees.orders.USO,{per:.65})
const net=cashContext(sample,tape)
{
 // Compare the numerical shocks and the actual investor-facing risk text.
 const by=Object.fromEntries(usd.assets.map(x=>[x.symbol,x]))
 const s={by,term:'mid',cur:'USD',data:usd,account:net}
 // Applying a minimum per receipt to one averaged annual payment would
 // overstate the result. Use actual events and their original currencies.
 const invoice=structuredClone(sample)
 invoice.fees.fxFixed=3
 invoice.fees.orders.US.incomeMin=1
 invoice.fees.orders.US.income=1
 const ac=cashContext(invoice,tape)
 for(const symbol of ['SCHD','9988.HK','AAPL','TLT']){
  const x=by[symbol],d=tape.assets[symbol]
  const z=hurdleAfter(ac,x,{years:1,cash:.04})
  assert(!z.error,z.error)
  const events=d.events.filter(e=>e[0]>ac.day-365&&e[0]<=ac.day)
  assert.equal(z.payments,events.length)
  assert(z.payments>0)
  close(z.income,sum(events.map(e=>e[1]*z.quantity)))
  close(z.zero.fees.fx,symbol==='9988.HK'?6+z.zero.legs[0].entry.execution*.001+z.zero.invested*.001+(z.zero.invested-z.zero.legs[0].exit.execution)*.0015:0)
  if(symbol==='SCHD')close(z.zero.fees.collection,sum(events.map(e=>Math.max(1,e[1]*z.quantity*.01))))
  close(z.net,ac.amount*(1+.04*(1-invoice.interest/100)),1e-5)
  close(hurdleAfter(ac,x,{years:3,cash:0}).payments,3*z.payments)
  close(hurdleAfter(ac,x,{years:1/12,cash:0}).income,0)
 }
 const blocks=await Promise.all(['SCHD','TLT'].map(symbol=>get('USD/'+symbol)))
 for(const [i,symbol] of ['SCHD','TLT'].entries()){
  const d=blocks[i],x=by[symbol]
  const risk=axisContent(x,d,usd,'mid',1,s)
  const other=axisContent(x,d,usd,'mid',2,s)+extraCards(usd,x,'mid',d,s)
  assert(!/(?<![.,0-9])1 万|NaN|undefined|Infinity/.test(risk+other),symbol)
  const position=spotScenario(net,x,7)
  const shock=i?x.duration:d.basis.rows.find(r=>r.label==='十大持仓占比').value*.2
  assert(shock>0)
  const difference=position.base.balance-position.run(-shock/100).balance
  assert(risk.includes(prices(difference,'USD')),symbol+' risk amount '+difference)
  const text=embeddedCost(net,x)
  assert(text.includes(prices(position.pos.value*x.fee/100,'USD')))
  assert((risk+other).includes(text),symbol+' expense ratio')
 }
}
const now=Math.max(...quotes.map(q=>Date.parse(q.fetched)))+1000
const cryptoNow=Math.max(...coins.map(q=>q.timestamp))+1000
const coinBook=coins.filter(validBook)
for(const q of coinBook){
 const a=assess(q,delivery[q.asset],.1,0,cryptoNow,optionAccount(net))
 check(a.scenario.cash)
 if(a.even>0)close(resultAt(a,a.even/q.S-1).cash.profit,0,1e-5)
 if(a.hist?.n)for(const r of a.hist.rows)close(r.balance,(1+r.roi)*a.position.standalone)
}
for(const row of optionRows(coins,delivery,cryptoNow,net))assert.equal(row.length,53)
const few=quotes.filter(q=>q.asset==='AAPL'&&q.ask>0&&q.model&&q.D>5&&q.D<120)
assert(few.length>0)
for(const q of few.slice(0,10)){
 const a=assess(q,history[q.asset],.1,0,now,optionAccount(net))
 check(a.scenario.cash)
 if(a.even>0)close(resultAt(a,a.even/q.S-1).cash.profit,0,1e-5)
}
const {resultsHTML}=await import('../public/portfolio.js')
const ds={}
const search=async overrides=>{
 const p={...identityDefaults,region:'韩国',underlier:'AAPL',optionSide:'both',optionId:'',optionExpiry:'',budget:2,
  optionRule:'require',opWindow:31,move:10,goal:'balance',enabled:true,term:'mid',amount:100000,limit:13000,cost:0,
  markets:['US','HK','KR'],kinds:[...defaultKinds,'期权'],currency:'USD',skip:[],judge:'double',net,...overrides}
 const crypto=p.underlier==='BTC'
 const ready=prepareAllocation(p,usd,matrix,crypto?coins:quotes,crypto?delivery:history,crypto?cryptoNow:now,crypto?{}:series)
 await Promise.all(ready.symbols.map(async s=>ds[s]??=await get('USD/'+s)))
 const result=jointSearch(p,usd,ready,ds)
 const plan=resolveSearch(result,p)
 const html=resultsHTML(plan,p,usd,holdings,matrix,ds)
 assert(!/NaN|Infinity|undefined|>null</.test(html))
 const report=decisionRows(plan,p)
 assert(report.length>0)
 if(p.limit===0){
  close(plan.cash,p.amount);close(plan.fees,0);return
 }
 assert(plan.comparison)
 if(p.kinds.includes('期权')){
  assert(plan.op)
  if(p.kinds.length>1)assert(plan.lines.length>0)
  check(plan.op.netExample)
  const flat=jointAt(plan,p,0)
  close(flat.both.profit-flat.base.profit,flat.add)
  close(plan.op.netPath[3].profit,flat.add)
  if(plan.lines.length){
   const flatLoss=plan.cases[0].loss-optionRisk(plan.op)
   assert(flatLoss>plan.fees-plan.op.fee)
  }
 }
 const request=judgeRequest(result,p)
 if(request){
  assert.deepEqual(Object.keys(request).sort(),['evidence','goal','model','term','version'])
  for(const item of request.evidence)assert(Object.keys(item).length===14&&Object.values(item).every(Number.isFinite))
 }
 for(const {summary:s} of [...result.slate,...result.refs]){
  close(s.average,s.net.gross-s.net.costs-s.net.tax)
  close(s.net.balance,p.amount+s.average)
  close(s.net.fees.funding,8)
  for(const [i,v] of s.net.records.entries()){
   close(v.balance,p.amount+s.pnl[i])
   close(v.gross-v.tax-v.costs,s.pnl[i])
   close(v.costs,sum(Object.values(v.fees)))
   close(v.tax,v.withheld+v.prepaid+v.capital+v.dividend)
   close(v.fees.funding,8)
   close(v.fees.withdrawal,12)
  }
 }
 close(plan.fees+plan.invested+plan.cash,p.amount)
 if(plan.lines.length||plan.op)assert(plan.worst.loss<=p.limit+1e-7)
 else assert(result.cash&&plan.cash===p.amount&&plan.fees===0)
 for(const row of result.slate)assert(row.plan.worst.loss<=p.limit+1e-7)
 console.log('After-tax search',result.stats.compared,'variants,',plan.lines.length,'spot,',plan.op?.q.id||'no option')
}
await search({kinds:defaultKinds})
await search({kinds:defaultKinds,goal:'growth'})
await search({kinds:['期权']})
await search({})
await search({underlier:'BTC'})
await search({limit:0})
console.log('Verified tax years, partial exemptions, historical FX, physical and cash delivery, options, aggregate portfolio tax, exports, cash-only fallback.')
