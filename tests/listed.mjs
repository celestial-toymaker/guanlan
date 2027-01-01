// Live routes, option mathematics, allocations, CSV and historical replay.
import assert from 'node:assert/strict'
import {expandChain,spotHistory,symbolFromId,modelReady,listedBook,listedProblem,defaultListedExpiry} from '../public/listed-analysis.js'
import {listedRows,listedHeader} from '../public/listed-export.js'
import {shortlist,assess,expiryResult,outcome,breakEven,replay,entry,DAY} from '../public/option-analysis.js'
import {compareListed,quotePanel,comparison,listedRisk,listedGreeks} from '../public/listed-view.js'
import {accountGreeks,fxBetween} from '../public/listed-position.js'
import {prepareAllocation,finalizeAllocation,findOption,optionForm,optionPosition,contractSummary} from '../public/derivatives.js'
import {makePlan} from '../public/allocation.js'
import {defaultKinds,identityDefaults,optionsAccess} from '../public/investor.js'
import {amountDigits,prices,CUR} from '../public/base.js'
import {contractPrice,sliderSpecs,changeSlider,boardTrial,paths,batch} from '../public/pricing.js'
const host=process.argv[2]||'http://127.0.0.1:4399'
const get=async key=>{
 const r=await fetch(host+'/api/'+key)
 assert.equal(r.status,200,key)
 return r.json()
}
const near=(a,b,err=1e-7)=>assert(Number.isFinite(a)&&Math.abs(a-b)<=err,`${a} != ${b} tol ${err}`)
const html=s=>{assert(s.length>24);assert(!/\b(undefined|NaN|Infinity|null)\b/.test(s),s.slice(0,100))}
const {items}=await get('listed')
assert.equal(items.length,230)
assert.equal(new Set(items.map(t=>t.asset)).size,230)
assert.deepEqual(new Set(items.map(t=>t.market)),new Set(['US','HK','KR']))
const lookup=s=>items.find(v=>v.asset===s)
assert.equal(lookup('SPY').kind,'ETF')
assert.equal(lookup('AAPL').kind,'股票')
for(const s of ['SPY','AAPL','QQQ','TLT','GLD','BRK-B','0700.HK','1211.HK'])assert(lookup(s).models>0,s)
const kr=await get('kr-series/005930.KS')
assert(kr.rows.length>0&&kr.rows.every(x=>x.K>0&&x.asset==='005930.KS'))
const history={},chains={},chosen={}
const nowOf=q=>Date.parse(q.fetched)+50
const active=(q,now=nowOf(q))=>!listedProblem(q,now,false)
let n=0,available=0,mid=0,offer=0,safety=0,points=0
for(const sym of ['AAPL','SPY','QQQ','BRK-B','SCHD','GLD','BND','TLT','0700.HK','1211.HK','3988.HK','0016.HK']){
 const [pack,series]=await Promise.all([get('chain/'+sym),get('USD/'+sym)])
 const books=chains[sym]=expandChain(pack)
 const h=history[sym]=spotHistory(sym,series)
 assert.equal(books.length,lookup(sym).count)
 assert.equal(books.filter(modelReady).length,lookup(sym).models)
 assert.equal(books.filter(q=>listedBook(q)).length,lookup(sym).books)
 assert(books.length)
 for(const q of books){
  n++
  assert.equal(symbolFromId(q.id),sym)
  const sign=q.side==='call'?1:-1
  if(!q.ask||q.ask<q.bid){assert(!active(q));continue}
  const z=entry(q,.2)
  near(z.cost,q.size*q.ask*1.002+q.fees)
  const even=breakEven(q,.2)
  if(even!=null)near(expiryResult(q,even,.2).profit,0,1e-6)
  near(expiryResult(q,q.K,.2).roi,-1)
  for(const move of [-.2,0,.2]){
   const result=outcome(q,move,.2)
   const value=Math.max(0,(q.S*(1+move)-q.K)*sign*q.size-q.exerciseFee)
   near(result.profit,value-z.cost)
   near(result.roi,value/z.cost-1,1e-6)
   assert(result.roi>=-1)
   points++
  }
  if(!modelReady(q)){assert(!active(q));continue}
  available++
  const target=q.basis==='mid'?(q.ask+q.bid)/2:q.ask
  near(q.model.C,target,Math.max(.00001,q.S*1e-7))
  if(q.basis==='ask'){
   offer++
   assert(!listedBook(q)&&listedProblem(q,nowOf(q)))
   if(!(q.volume>0))assert(!active(q))
  }else{mid++;assert(listedBook(q))}
  assert(!active(q,q.validUntil))
  assert(!active({...q,retained:true}))
  assert(!listedBook({...q,size:0},true))
  assert(!listedBook({...q,side:sign>0?'put':'call'},true))
  assert(!listedBook({...q,bid:q.ask+1},true))
  if(!active(q))continue
  if(q.featured===false)assert(listedProblem(q,nowOf(q)))
  safety++
 }
 for(const side of ['call','put']){
  const sidebooks=books.filter(q=>q.side===side&&active(q))
  if(!sidebooks.length)continue
  const now=nowOf(sidebooks[0])
  const expiry=defaultListedExpiry(sidebooks,now)
  const b=sidebooks.filter(q=>q.expiry===expiry)
  const q=b.slice().sort((a,b)=>Math.abs(a.S-a.K)-Math.abs(b.S-b.K))[0]
  const group=compareListed(books,h,q,10,now,q.id)
  const a=group.rows.find(r=>r.q.id===q.id)
  html(quotePanel(a,group.pick,10));html(comparison(group,a,10));html(listedRisk(a));html(listedGreeks(q))
  assert(quotePanel(a,group.pick,10).includes('¥')||quotePanel(a,group.pick,10).includes('$')||q.ccy==='KRW')
  assert(!group.pick||(!group.pick.problem&&group.pick.q.featured!==false&&group.pick.scenario.roi>0))
  if(group.all.length>group.rows.length){
   const full=compareListed(books,h,q,10,now,q.id,true)
   assert.equal(group.all.length,full.rows.length)
   assert.equal(group.pick?.q.id,full.pick?.q.id)
   const other=full.rows.find(v=>v.q.featured===false&&v.q.id!==q.id)
   if(other)assert(compareListed(books,h,q,10,now,other.q.id).rows.some(v=>v.q.id===other.q.id))
  }
  const replayed=replay(q,h)
  assert(replayed.n>1&&replayed.rows.every((z,i)=>z.end-z.start>=q.D&&(!i||z.end<=replayed.rows[i-1].start)))
  assert.equal(replay(q,{...h,symbol:'wrong'}),null)
  assert.deepEqual(replayed,replay(q,{...h,rows:h.rows.concat([[Math.floor(Date.parse(q.date)/DAY)+1,1.e30]])}))
  const p=contractPrice(q),opposite=contractPrice(q,{side:side==='call'?'put':'call'}),eta=side==='call'?1:-1
  near(eta*(p.C-opposite.C),p.S*Math.exp(-q.dividend*q.D/365)-p.K*Math.exp(-q.r*q.D/365))
  near(eta*(p.delta-opposite.delta),Math.exp(-q.dividend*q.D/365))
  near(p.gamma,opposite.gamma)
  const dx=q.S*1.e-4
  const fn=over=>contractPrice(q,over).C
  near(p.delta,(fn({S:q.S+dx})-fn({S:q.S-dx}))/(2*dx),4e-5)
  near(p.gamma,(fn({S:q.S+dx})+fn({S:q.S-dx})-2*p.C)/dx**2,1e-4)
  near(p.theta,(fn({D:q.D-.0001})-fn({D:q.D+.0001}))/.0002,1e-6)
  near(p.vega,(fn({sigma:q.sigma+.00001})-fn({sigma:q.sigma-.00001}))/.002,1e-6)
  near(p.rho,(fn({r:q.r+.00001})-fn({r:q.r-.00001}))/.002,1e-6)
  const specs=sliderSpecs(q)
  assert.equal(specs.length,6)
  for(const spec of specs){
   const changes=changeSlider(q,{},spec.key,spec.high)
   const trial=boardTrial(q,changes)
   assert.deepEqual(Object.keys(changes),[spec.key])
   near(trial.C,contractPrice(q,changes).C)
   assert(Number.isFinite(trial.dayChange))
  }
  const short=contractPrice(q,{D:q.D/4,sigma:2*q.sigma})
  near(p.m,short.m)
  const walks=paths(Math.ceil(p.m))
  assert.deepEqual(batch(p,walks).bins,batch(short,walks).bins)
  const testCSV=listedRows(group.all,h,now)
  assert.equal(testCSV.length,1+3*group.all.length)
  assert(testCSV.every(z=>z.length===listedHeader.length))
  const row=testCSV.find(z=>z[1]===q.id&&z[18]===10*eta)
  near(row[21],a.scenario.profit);near(row[22],100*a.scenario.roi)
  near(row[42],q.size*q.model.delta)
  assert.equal(row[52],q.basis==='mid'?'买卖中间价':'仅卖价')
  assert.equal(row[65],q.analytic?'解析公式':'美式有限差分')
  assert(row.at(-1).endsWith('/#options/'+q.id+'/10'))
  if(['AAPL','SPY','0700.HK','1211.HK','3988.HK'].includes(sym))chosen[q.id]=q
 }
}
console.log('Checked',n,'US, fund and HK contracts,',points,'payoffs,',mid,'two-sided IVs,',offer,'offer IVs,',safety,'available for manual trial.')
assert(mid&&offer&&available&&safety)
let trials=0,withSpot=0,optionsOnly=0
for(const c of Object.keys(CUR)){
 const [model,matrix]=await Promise.all([get(c),get(c+'/matrix')])
 const round=x=>+x.toFixed(amountDigits(c))
 const fxCode=k=>k==='USD'?1:model.method.fx[k].value
 const amount=round(300000*fxCode(c)),limit=round(.19*amount)
 const ash=Object.fromEntries(model.assets.map(x=>[x.symbol,x]))
 const details={}
 for(const q of Object.values(chosen)){
  const now=nowOf(q),books=chains[q.asset]
  const fx=fxCode(c)/fxCode(q.ccy)
  near(fxBetween(model,q.ccy,c),fx)
  const basic={...identityDefaults,amount,limit,term:'mid',currency:c,markets:['US','HK','KR'],kinds:['期权'],skip:[],cost:.2,budget:2,enabled:true,underlier:q.asset,optionExpiry:String(q.expiry),optionId:q.id,optionSide:q.side,move:10}
  const denied={...basic,markets:basic.markets.filter(m=>m!==q.market)}
  assert(optionsAccess(denied))
  assert(!optionsAccess({...basic,us:'美国人士'}))
  html(optionForm(basic,books,items,k=>ash[k]))
  const preview=contractSummary(basic,model,books,now)
  html(preview)
  assert(preview.includes(q.asset)&&preview.includes(q.expiryDay)&&preview.includes('查看期权设置'))
  assert(contractSummary({...basic,limit:0},model,books,now).includes('还不够买一张'))
  assert(contractSummary({...basic,enabled:false},model,books,now).includes('确认交易权限'))
  assert.equal(contractSummary({...basic,kinds:defaultKinds},model,books),'')
  for(const change of [{enabled:false},{markets:denied.markets},{budget:0},{amount:1,limit:1},{budget:6},{limit:0},{skip:[q.asset]},{optionId:'missing'},{optionExpiry:'123'},{only:[]},{region:'韩国',account:'当地证券账户'}]){
   assert(!findOption({...basic,...change},model,[q],history,now).op)
  }
  assert(!findOption(basic,model,[q],history,q.validUntil).op)
  assert(!findOption(basic,model,[{...q,retained:true}],history,now).op)
  assert(!findOption(basic,model,[{...q,model:null}],history,now).op)
  for(const cost of [0,.2])for(const kinds of [['期权'],[...defaultKinds,'期权']]){
   const p={...basic,cost,kinds}
   const ready=prepareAllocation(p,model,matrix,books,history,now)
   assert(ready.op,ready.reason)
   await Promise.all(ready.choice.selected.map(async x=>{if(!details[x.symbol])details[x.symbol]=await get(c+'/'+x.symbol)}))
   const plan=finalizeAllocation(p,model,ready,details),op=plan.op
   near(plan.cash+plan.fees+plan.invested,p.amount,.0001)
   near(op.cost,round((q.ask*q.size*(1+cost/100)+q.fees)*fx))
   near(op.cost,op.value+op.fee)
   assert.equal(op.quantity,1)
   assert.equal(op.q.id,q.id)
   assert(op.cost<=plan.worst.loss&&plan.worst.loss<=limit+.0001)
   assert(plan.cash>=0)
   near(plan.lines.reduce((a,x)=>a+x.portion,0)+op.portion+plan.cashPortion+plan.costPortion,100)
   const g=accountGreeks(op,17)
   near(g.delta,fx*(q.size*q.model.delta+17))
   for(const k of ['gamma','theta','vega','rho','dayChange'])near(g[k],fx*q.size*q.model[k])
   const panel=optionPosition(plan,p)
   html(panel)
   assert(panel.includes('Gamma')&&panel.includes('Rho')&&panel.includes('Theta')&&panel.includes(prices(op.cost,c,amountDigits(c))))
   if(kinds.length>1){assert(plan.lines.length>0,[q.id,c,cost,ready.choice.selected.map(x=>x.symbol),makePlan(model,ready.choice,ready.spot,details).note].join(' '));withSpot++}
   else{assert.equal(plan.lines.length,0);optionsOnly++}
   trials++
  }
 }
}
console.log('Verified',trials,'listed plans in six currencies,',optionsOnly,'with cash only and',withSpot,'with spot holdings.')
assert(withSpot&&optionsOnly)

// Check all securities at their own quote times. An available entry is
// not assumed to be a recommendation, and a listing is not a quote.
let included=0,trialSymbols=0,trialContracts=0,allContracts=0,models=0,defaultViews=0
for(const item of items){
 const sym=item.asset
 if(!item.count){
  assert(item.note&&item.books===0&&item.models===0)
  continue
 }
 included++
 const [pack,series]=await Promise.all([get('chain/'+sym),get('USD/'+sym)])
 const q=expandChain(pack),h=spotHistory(sym,series)
 const date=nowOf(q[0]),modelsHere=q.filter(v=>modelReady(v))
 const can=q.filter(v=>active(v,date))
 assert.equal(q.length,item.count)
 assert.equal(modelsHere.length,item.models)
 assert.equal(q.filter(v=>listedBook(v)).length,item.books)
 assert.equal(q.filter(v=>v.featured!==false).length,item.featured)
 assert.equal(q.filter(v=>v.ask>0).length,item.offers)
 assert(can.every(v=>modelReady(v)&&v.ask>0&&v.expiry>date&&v.validUntil>date))
 assert(modelsHere.every(v=>Number.isFinite(v.model.C)&&Math.abs(v.model.delta)<=1))
 if(can.length)trialSymbols++
 trialContracts+=can.length
 allContracts+=q.length
 models+=modelsHere.length
 for(const side of ['put','call']){
  const contracts=q.filter(v=>v.side===side)
  if(!contracts.length)continue
  const ex=defaultListedExpiry(contracts,date)
  const base=contracts.find(v=>v.expiry===ex)
  const g=compareListed(q,h,base,10,date)
  assert(g.rows.length>0)
  const selected=g.pick||g.rows.find(v=>!listedProblem(v.q,date,false))||g.rows.find(v=>modelReady(v.q))||g.rows[0]
  if(contracts.some(v=>!listedProblem(v,date,false)))assert(!listedProblem(selected.q,date,false),sym+' '+side)
  if(g.pick){
   assert(g.pick.q.bid>0&&g.pick.q.ask>=g.pick.q.bid&&g.pick.scenario.profit>0)
   assert(g.pick.q.featured!==false&&g.pick.hist.ready)
   assert(!listedProblem(g.pick.q,date))
  }
  html(quotePanel(selected,g.pick,10));html(comparison(g,selected,10))
  if(selected.scenario)html(listedRisk(selected))
  if(modelReady(selected.q))html(listedGreeks(selected.q))
  defaultViews++
 }
}
console.log('All underlying pages:',included,'symbols,',allContracts,'contracts and',models,'models.',defaultViews,'default directions.',trialSymbols,'symbols and',trialContracts,'contracts eligible for manual trials at snapshot time.')
