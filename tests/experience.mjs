// End-to-end tests against the same read-only HTTP snapshot delivered to the browser.
import assert from 'node:assert/strict'
import {price,contractPrice} from '../public/pricing.js'
import {DAY,expiryResult,outcome,breakEven,entry,assess,shortlist,validBook,replay,quoteProblem,optionRows} from '../public/option-analysis.js'
import {opportunity,optionFacts,expirySection} from '../public/option-view.js'
import {dimensions,fourScores,axisContent,hurdle,monthlyRecord} from '../public/asset-view.js'
import {optionForm,prepareAllocation,finalizeAllocation,findOption,optionPosition} from '../public/derivatives.js'
import {identitySummary,investorScope,optionsAccess,identityDefaults,defaultKinds} from '../public/investor.js'
import {amountDigits,TERM,CUR,dateNum,prices,pct} from '../public/base.js'
globalThis.ResizeObserver=class{}
const {sensitivityHTML}=await import('../public/options.js')
const base=process.argv[2]||'http://127.0.0.1:4399'
async function read(url){
 const r=await fetch(base+'/api/'+url)
 assert.equal(r.status,200,url)
 return r.json()
}
const near=(x,y,d=1e-7)=>assert(Math.abs(x-y)<=d,`${x} vs ${y}`)
const html=s=>{assert(s?.length>25);assert(!/\b(undefined|NaN|Infinity|null)\b/.test(s),s.slice(0,130))}
const [all,history]=await Promise.all([read('options'),read('delivery')])
assert(all.length&&all.every(validBook))
const now=Math.max(...all.map(q=>q.timestamp))
const assets=new Set(all.map(q=>q.asset))
const directions=new Set(all.map(q=>q.side))
assert(assets.has('ETH')&&assets.has('BTC')&&directions.has('call')&&directions.has('put'))
let nEligible=0,scenarios=0
for(const q of all){
 const put=q.side==='put',sign=put?-1:1,h=history[q.asset],calc=contractPrice(q)
 const other=price(q.D,q.sigma,q.S,q.r,q.K,q.S,put?'call':'put')
 near(sign*(calc.C-other.C),q.S-q.K*Math.exp(-q.r*q.D/365))
 near(sign*(calc.delta-other.delta),1)
 near(calc.gamma,other.gamma);near(calc.vega,other.vega)
 assert(sign*calc.delta>=0&&sign*calc.rho>=0)
 const past=replay(q,h)
 assert(past.ready)
 const cutoff=Math.floor((q.timestamp-8*3600000)/DAY)
 assert(past.last<=cutoff)
 assert(past.last>=cutoff-3)
 assert(past.first>=cutoff-1825)
 assert(past.rows.every((v,i)=>v.end-v.start===past.length&&(!i||v.end<=past.rows[i-1].start)))
 assert.deepEqual(past,replay(q,{...h,rows:h.rows.concat([[cutoff+1,1e20]])}))
 assert.equal(replay(q,history[q.asset==='BTC'?'ETH':'BTC']),null)
 assert(!replay(q,{...h,rows:h.rows.slice(-130)})?.ready)
 assert(quoteProblem(q,q.timestamp+DAY+1))
 assert(quoteProblem(q,q.expiry));assert(quoteProblem({...q,retained:true},now))
 assert(quoteProblem({...q,bid:q.ask*.75},now))
 assert(!validBook({...q,bid:0}));assert(!validBook({...q,askSize:q.min*.5}))
 assert(!validBook({...q,settle:'OTHER'}))
 html(sensitivityHTML(q))
 for(const extra of [0,.15]){
  const charged=entry(q,extra),root=breakEven(q,extra)
  near(charged.cost,q.S*(q.ask*(1+extra/100)+Math.min(q.taker,.125*q.ask)))
  near(expiryResult(q,root,extra).profit,0)
  assert(expiryResult(q,root+sign*.01,extra).profit>0)
  assert(expiryResult(q,root-sign*.01,extra).profit<0)
  near(expiryResult(q,q.K,extra).roi,-1)
  for(const move of [-.7,-.2,-.1,-.05,0,.05,.10,.20,.7]){
   const p=outcome(q,move,extra),gross=Math.max(0,sign*(q.S*(1+move)-q.K))
   const fee=q.period==='day'?0:Math.min(gross/8,p.terminal*.00015)
   near(p.received,gross-fee);near(p.coin*p.terminal,p.received);near(p.roi,(gross-fee)/charged.cost-1)
   assert(p.roi>=-1);scenarios++
  }
 }
 for(const move of [.05,.1,.2]){
  const g=shortlist(all,h,q,move,0,now)
  const a=g.rows.find(x=>x.q.id===q.id)
  for(const v of a.scores)assert(v.score===null||v.score>=0&&v.score<=100)
  if(g.pick){
   nEligible++
   assert(!g.pick.problem&&g.pick.merit>0&&g.pick.scenario.profit>0)
   assert(g.rows.every(v=>v.problem||v.merit<=g.pick.merit))
  }
  if(!a.problem)near(a.merit,(1-past.loss)*a.scenario.profit/a.scenario.received)
  html(optionFacts(a,move));html(expirySection(a));html(opportunity(g,a,move))
 }
}
assert(nEligible)
const [columns,...records]=optionRows(all,history,now)
assert.equal(records.length,all.length*3)
for(const row of records){
 assert.equal(row.length,columns.length)
 const selected=all.find(v=>v.id===row[0])
 const result=outcome(selected,row[13]/100)
 near(row[17],result.profit*selected.min)
 near(row[18],100*result.roi)
 near(row[11],row[20])
 if(row[33]==='是')assert(row[18]>0&&row[32]>0)
}
assert(optionRows(all,history,now+DAY+1).slice(1).every(row=>row[33]==='否'))
const original=all[0],tiny={...original,S:100,K:100,ask:.0004,side:'call',period:'week'}
near(entry(tiny).fee,.005);near(expiryResult(tiny,100.01).delivery,.00125)
near(expiryResult({...tiny,period:'day'},108).delivery,0)
assert.equal(breakEven({...tiny,side:'put',ask:2}),null)
assert.throws(()=>expiryResult(tiny,-1))
assert(!shortlist(all,{},original,.20,0,now).pick)
assert(!shortlist(all,history[original.asset],original,.2,0,now+DAY+1).pick)
const older={...original,id:'earlier',timestamp:original.timestamp-300001,D:original.D+300001/DAY}
const aged=shortlist([original,older],history[original.asset],original,.20,0,now)
assert(aged.rows.find(v=>v.q.id==='earlier').problem)
console.log('Verified parity, history cutoffs, fees and',scenarios,'net expiry scenarios on',all.length,'listed options')
const baseCase={...identityDefaults,enabled:true,markets:['US','HK','KR'],kinds:[...defaultKinds,'期权'],skip:[],term:'mid',underlier:'ETH',optionSide:'put',optionId:'',optionExpiry:'',move:10,budget:2,cost:0}
for(const region of ['美国','日本','加拿大'])assert(optionsAccess({...baseCase,region}))
for(const region of ['英国','阿联酋','巴拿马']){
 assert(optionsAccess({...baseCase,region,role:'个人投资者'}))
 assert.equal(optionsAccess({...baseCase,region,role:'专业投资者'}),'')
}
assert(optionsAccess({...baseCase,us:'美国人士'}))
assert(optionsAccess({...baseCase,enabled:false}))
for(const [region,market] of [['美国','US'],['韩国','KR'],['中国香港','HK'],['日本','']]){
 const p={...baseCase,region,account:'当地证券账户'}
 assert.deepEqual(investorScope(p).allowed,market?[market]:[])
 html(identitySummary(p));html(optionForm(p,all))
}
assert(!investorScope(baseCase).allowed.includes('CR'))
assert(investorScope({...baseCase,kinds:['加密资产']}).allowed.includes('CR'))
let tested=0,trials=0,purchased=0,one=0,both=0
for(const cur of Object.keys(CUR)){
 const [data,matrix]=await Promise.all([read(cur),read(cur+'/matrix')])
 const scale=data.method.fx[cur]?.value??1,round=x=>+x.toFixed(amountDigits(cur))
 const p={...baseCase,currency:cur,amount:round(100000*scale),limit:round(13000*scale)}
 const details={}
 for(let offset=0;offset<data.assets.length;offset+=6){
  await Promise.all(data.assets.slice(offset,offset+6).map(async x=>{
   if(x.issue)return
   const d=details[x.symbol]=await read(cur+'/'+x.symbol)
   const record=monthlyRecord(d,data.asOf)
   assert(record.red<=record.n&&record.n<=12)
   for(const [j,r] of record.rows.entries()){
    assert((!j||r.start>=record.rows[j-1].end)&&r.end>r.start&&r.end<=dateNum(data.asOf))
    near(r.ret,d.values[d.dates.indexOf(r.end)]/d.values[d.dates.indexOf(r.start)]-1)
   }
   for(const term of Object.keys(TERM)){
    const y=x.stats[term]
    if(!y.rank)continue
    const z=dimensions(y,data.terms[term][2])
    assert.deepEqual(z.map(v=>v.name),['过去表现','风险控制','未来投资价值','交易便利性'])
    near(z.reduce((s,v)=>s+v.weight*v.score/100,0),y.score,2e-6)
    const rows=fourScores(z,1);html(rows)
    assert.equal((rows.match(/class="axisCell"/g)||[]).length,4)
    for(let i=0;i<4;i++){
     const content=axisContent(x,d,data,term,i)
     html(content)
     const pe=d.basis.company?.forwardPE
     if(i===2&&pe&&x.group!=='reit'&&x.symbol!=='0823.HK')assert(content.includes('盈利预期'))
    }
    const a=hurdle(x,d,data,term)
    if(a){
     near(a.target/x.price+a.income,(1+data.method.rates.pct/100)**a.years)
     if(term==='short')assert(!a.used)
    }
    tested++
   }
  }))
 }
 for(const sample of [{enabled:false},{region:'日本'},{only:[]},{skip:['ETH-USD']},{kinds:defaultKinds},{limit:0},{amount:1,limit:1},{budget:5.01},{optionId:'absent'},{optionExpiry:'1'}]){
  assert(!findOption({...p,...sample},data,all,history,now).op)
 }
 assert(!findOption(p,data,all,history,now+DAY+1).op)
 for(const term of Object.keys(TERM))for(const underlier of assets)for(const optionSide of directions)for(const cost of [0,.15])for(const kinds of [['期权'],p.kinds]){
  const input={...p,term,kinds,underlier,optionSide,cost,move:20}
  const prepared=prepareAllocation(input,data,matrix,all,history,now)
  const plan=finalizeAllocation(input,data,prepared,details)
  trials++
  near(plan.cash+plan.fees+plan.invested,input.amount,1e-4)
  assert(plan.cash>=0)
  if(!plan.op){assert(plan.optionReason);continue}
  purchased++
  const a=plan.op,qty=a.quantity
  if(plan.lines.length)both++
  if(kinds.length===1){assert(!plan.lines.length);one++}
  near(a.cost,a.value+a.fee,1e-5)
  near(a.cost,round(a.scenario.cost*(qty*scale)),1e-5)
  assert(a.cost<=input.limit&&a.cost<=input.amount*input.budget/100+1e-7)
  assert(a.q.side===optionSide&&a.q.asset===underlier)
  near(qty/a.q.min,Math.round(qty/a.q.min));assert(qty<=a.q.askSize)
  assert(plan.cases.length===plan.before.cases.length)
  assert(plan.cases.every(v=>v.loss>=a.cost-1e-6&&v.loss<=input.limit+1e-6))
  near(plan.lines.reduce((s,l)=>s+l.portion,0)+plan.cashPortion+plan.costPortion+a.portion,100)
  const display=optionPosition(plan,input)
  html(display);assert(display.includes(pct(a.scenario.roi*100)))
  const selected=findOption({...input,optionId:a.q.id,optionExpiry:String(a.q.expiry)},data,all,history,now).op
  assert.equal(selected.q.id,a.q.id)
  const x=plan.lines.reduce((s,l)=>s+l.value,0);near(x,plan.spotValue,1e-4)
  if(plan.series)near(plan.series.values[0],plan.spotAmount-(plan.fees-a.fee),1e-4)
 }
 if(cur==='USD'){
  // The previously observed one-cent discrepancy between two views.
  const q={...all.find(x=>x.asset==='ETH'&&x.side==='put'),S:1597.10,K:1700,ask:.105,bid:.104,min:1,askSize:1,period:'month',taker:.0003}
  const k={...p,amount:10000,limit:1300,optionId:q.id}
  const a=findOption(k,data,[q],history,now).op
  near(a.cost,168.17);near(a.profit,94.22);near(a.value+a.fee,a.cost)
  const pos=optionPosition({op:a,amount:10000,lines:[]},k)
  assert(pos.includes(prices(a.cost))&&pos.includes(prices(a.profit)))
  const report=optionFacts(assess(q,history.ETH,.1,0,now),.1)
  assert(report.includes(prices(a.cost))&&report.includes(prices(a.profit)))
 }
}
assert(tested>=3600&&purchased&&one&&both)
console.log('Verified all four detail views for',tested,'scored rows, and',trials,'allocation cases including',one,'options-only and',both,'mixed holdings.')
