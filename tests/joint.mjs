import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {GPT,RULE,bounds,goals,expandMarket,prepareAllocation,jointSearch,resolveSearch,judgeRequest,distance,closeEnough,synchronized,moneyStats} from '../public/joint.js'
import {lotsToTest,findOption} from '../public/contracts.js'
import {defaultKinds,identityDefaults} from '../public/investor.js'
import {cap} from '../public/allocation.js'
import {amountDigits,dateNum,mean} from '../public/base.js'
import {expiryResult,DAY} from '../public/option-analysis.js'

globalThis.ResizeObserver=class{}
const {optionDefaults}=await import('../public/derivatives.js')
const {resultsHTML}=await import('../public/portfolio.js')
const {decisionRows}=await import('../public/plan-view.js')
const {screen,setup}=await import('../public/screening.js')
const {reviewersFor,judgeSetup,checkSetup}=await import('../public/model-settings.js')
const past=JSON.parse(readFileSync(new URL('./gpt-fixture.json',import.meta.url),'utf8'))
const url=process.argv[2]||'http://127.0.0.1:4399'
const get=async path=>{
 const r=await fetch(url+'/api/'+path)
 assert.equal(r.status,200,path)
 return r.json()
}
const near=(a,b,t=1e-7)=>assert(Math.abs(a-b)<=t,'Expected '+a+' and '+b+' to match')
const sum=v=>v.reduce((s,x)=>s+x,0)
const clean=html=>assert(!/\b(?:NaN|undefined|Infinity|null)\b/.test(html))
const [holdings,settings]=await Promise.all([get('holdings'),get('gpt-status')])
assert.deepEqual(settings.models,GPT)
assert.equal(settings.version,RULE)
const bag=new Map()
async function market(currency='USD'){
 if(!bag.has(currency)){
  const [data,matrix,pack]=await Promise.all([get(currency),get(currency+'/matrix'),get('joint/'+currency)])
  assert.equal(data.updated,pack.updated)
  const pool=expandMarket({},pack)
  assert(pool.quotes.length&&Object.keys(pool.series).length)
  const asOf=Math.max(...pool.quotes.map(z=>Date.parse(z.fetched)))+1000
  const details={}
  bag.set(currency,{data,matrix,pool,asOf,details})
 }
 return bag.get(currency)
}
const defaults={...identityDefaults,...optionDefaults,goal:'balance',enabled:true,term:'mid',amount:100000,limit:13000,cost:.1,markets:['US','HK','KR'],kinds:[...defaultKinds,'期权'],currency:'USD',skip:[],judge:'double'}
async function run(over={},options={}){
 const p={...defaults,...over}
 const {data,matrix,pool,asOf,details}=await market(p.currency)
 const {quotes,history,series}=options.pool||pool
 const ready=prepareAllocation(p,data,matrix,quotes,history,options.now||asOf,series)
 await Promise.all(ready.symbols.map(async k=>{if(!details[k])details[k]=await get(p.currency+'/'+k)}))
 const result=jointSearch(p,data,ready,details)
 const plan=resolveSearch(result,p)
 const view=out=>{
  const html=resultsHTML(out,p,data,holdings,matrix,details)
  clean(html)
  assert.equal((html.match(/id="planBoard"/g)||[]).length,+!!out.op)
  assert(!html.includes('？'))
  if(out.comparison){
   assert(html.includes('方案对比'))
   assert(decisionRows(out,p).length>out.comparison.dates.length)
  }
  if(out.op){
   assert(html.indexOf('id="planBoard"')<html.indexOf('class="panel padded jointComparison"')||!out.comparison)
   if(out.comparison)assert(html.includes('到期没有收款'))
  }
  return html
 }
 view(plan)
 near(plan.invested+plan.fees+plan.cash,p.amount,.0001)
 assert(plan.cash>=0)
 if(plan.worst)assert(plan.worst.loss<=p.limit+.000001)
 for(const l of plan.lines){
  assert(!p.skip.includes(l.x.symbol))
  assert(!p.only||p.only.includes(l.x.symbol))
  assert(l.value<=cap(l.x)*p.amount+1e-6)
  near(l.quantity/l.x.lot,Math.round(l.quantity/l.x.lot),.00001)
 }
 if(plan.op){
  const {q,cost,quantity}=plan.op
  assert(!p.skip.includes(q.asset)&&(!p.only||p.only.includes(q.asset)))
  assert(cost<=Math.min(.05*p.amount,p.limit)+1e-6)
  assert(quantity<=(q.askSize??1)+1e-6)
  near(quantity/q.min,Math.round(quantity/q.min))
 }
 if(result.plain)return {p,ready,plan,result,view}
 const {stats,dates,train,holdout,slate}=result
 assert(train>=12&&train+holdout===dates.length)
 assert(dates.every(({start,end},i)=>end-start===result.days&&end<=dateNum(data.asOf)&&(!i||start>=dates[i-1].end)))
 assert.equal(stats.compared,stats.coarse+stats.refined)
 assert.equal(stats.compared,stats.withOption+stats.withoutOption)
 assert(slate.length>0&&slate.length<=4)
 for(const {summary:s,plan:alloc} of slate){
  assert(slate.every(row=>closeEnough(s,row.summary,p)))
  near(sum(Object.values(s.weights)),1)
  near(alloc.invested+alloc.cash+alloc.fees,p.amount,.0001)
  near(alloc.worst.loss,s.stress,.5/(10**amountDigits(p.currency))+1e-6)
  near(s.average,mean(s.pnl.slice(0,train)))
  if(holdout)near(s.check,mean(s.pnl.slice(train)))
  near(s.utility,s.robust-s.tail*goals[p.goal][1])
  assert.equal(s.wins+s.losses,s.pnl.slice(0,train).filter(x=>x!==0).length)
  if(s.option){
   const o=alloc.op,q=o.q,paired=s.without
   near(sum(Object.values(paired.weights)),1)
   near(paired.cash-s.cash,o.cost,.0001)
   assert.deepEqual(paired.rows,s.rows)
   near(s.stress-paired.stress,o.cost,.0001)
   if(q.listed){
    const a=series[q.asset],scale=10**amountDigits(p.currency)
    for(const [i,t] of dates.entries()){
     const first=a.dates.findLastIndex(d=>d<=t.start),last=a.dates.findLastIndex(d=>d<=t.start+q.D)
     assert(first>=0&&last>first&&a.dates[last]<=t.end)
     const terminal=q.S*a.native[last]/a.native[first]
     // Independent per-share payable, fees, lot size and foreign currency conversion.
     const receive=Math.max(0,(q.side==='put'?-1:1)*(terminal-q.K)*q.size-q.exerciseFee)
     const fx=q.ccy===p.currency?1:a.fx[last]/a.fx[first]
     near(s.pnl[i]-paired.pnl[i],Math.round(receive*o.rate*o.quantity*fx*scale)/scale-o.cost,.00001)
    }
   }
  }
 }
 return {p,ready,plan,result,view}
}

const a=moneyStats([-100,-40,0,0,1,2,3,4,5,6,7,8,9,10,2000],.15)
near(a.tail,80)
near(a.cappedMean,(-100-40+55+10)/15)
near(a.utility,a.robust-.15*80)
assert.equal(moneyStats([1,2,3,4],.3).tail,0)
assert.throws(()=>moneyStats([],1))
assert.throws(()=>moneyStats([3,NaN],1))
assert.deepEqual(lotsToTest(4),[1,2,3,4])
assert.equal(lotsToTest(201).at(-1),201)
assert(lotsToTest(5000).length<=12)

const params=[{},{amount:10000,limit:1000,goal:'safe',term:'short'},{amount:10000,limit:1000,cost:0,kinds:defaultKinds},{term:'long',opWindow:'93',optionRule:'require'},{goal:'growth',amount:35000,limit:10000}]
const {data,matrix,pool,asOf,details}=await market()
let verified=0,changed=0,consistent=0,maxTurnover=0
for(const [i,test] of params.entries()){
 const {p,result,plan,view}=await run(test)
 assert(!result.plain)
 const ask=judgeRequest(result,p)
 assert.equal(judgeRequest(result,{...p,judge:'rules'}),null)
 assert.equal(judgeRequest(result,{...p,judge:'unknown'}),null)
 if(!ask)continue
 const reversed=judgeRequest(result,p,true)
 assert.deepEqual(reversed.evidence,ask.evidence.slice().reverse())
 assert.deepEqual(Object.keys(ask).sort(),['evidence','goal','model','term','version'])
 assert(ask.evidence.every(row=>Object.values(row).every(Number.isFinite)))
 assert.equal(plan.comparison.active,false)
 const answers=past[i].replies
 if(JSON.stringify(ask)===JSON.stringify(past[i].request)){
  const selected=resolveSearch(result,p,answers)
  const c=selected.comparison
  assert(c.active)
  const html=view(selected)
  assert(html.includes('GPT 对入围方案的判断')&&html.includes('首选加分')&&html.includes('14 项匿名数据'))
  const rows=decisionRows(selected,p)
  const last=rows.slice(-14)
  assert(last.every(r=>r.length===c.ratings.length+2&&r.slice(2).every(Number.isFinite)))
  for(const [i,r] of c.ratings.entries()){
   assert.deepEqual(last.map(row=>row[i+2]).sort((a,b)=>a-b),Object.values(r.summary.evidence).sort((a,b)=>a-b))
  }
  const single=resolveSearch(result,{...p,judge:GPT[0]},[answers[0]])
  assert(single.comparison.active&&single.comparison.trials.length===1)
  assert(view(single).includes('模型选中再加 2 分'))
  assert.equal(c.trials.length,2)
  verified++
  const variance=distance(...c.trials.map(v=>c.ratings.find(t=>t.label===v.label).summary),p).capital
  if(variance<1e-9)consistent++
  if(c.gap.capital>1e-9)changed++
  maxTurnover=Math.max(variance,maxTurnover)
  assert(variance<=bounds.capital+1e-9)
  assert.equal(c.winner.overall,Math.round((c.winner.utilityBp+c.winner.bonus)*1e8)/1e8)
  const conflict=structuredClone(answers)
  conflict[0].grades[conflict[0].choice]=[0,0,0,0]
  for(const bad of [conflict,[answers[0]], [answers[0],{ok:false}], [...answers].reverse(),
    [answers[0],{...answers[1],choice:99}], [answers[0],{...answers[1],grades:[]}],
    [answers[0],{...answers[1],factor:'anything'}], [answers[0],{...answers[1],version:'old'}]]){
    const fallback=resolveSearch(result,p,bad).comparison
    assert(!fallback.active&&fallback.winner.summary.key===result.champion)
  }
 }
 // Even a maximal conflict cannot break pairwise limits or expand the approved universe.
 const extremes=result.slate.map((row,i)=>resolveSearch(result,{...p,judge:GPT[0]},[{
  model:GPT[0],ok:true,version:RULE,choice:i,factor:2,grades:result.slate.map((_,j)=>Array(4).fill(i===j?4:0))
 }]).comparison)
 for(const x of extremes)for(const y of extremes){
  assert(x.active&&y.active)
  assert(closeEnough(x.winner.summary,y.winner.summary,p))
 }
 const spoof=structuredClone(result)
 spoof.slate[0].summary.weights.cash+=.2
 assert.throws(()=>resolveSearch(spoof,p),/差距/)
}
if(data.updated==='2027-01-01T08:15:10+00:00'&&asOf===1798793737000){
 assert.equal(verified,5)
 assert.equal(consistent,4)
 assert.equal(changed,2)
 near(maxTurnover,.0473,.00005)
}
console.log('Joint trials matched',verified,'recorded GPT pairs.',consistent,'identical decisions,',changed,'different from rules. Max turnover',(maxTurnover*100).toFixed(2)+'%.')

const normal=await run({move:5})
const changedIllustration=await run({move:20})
assert.equal(normal.result.champion,changedIllustration.result.champion)
assert(normal.result.stats.withOption>0&&normal.result.stats.withoutOption>0)
const ordered=await run({move:10},{pool:{...pool,quotes:pool.quotes.slice().reverse()}})
assert.equal(normal.result.champion,ordered.result.champion)
const first=normal.ready.options[0].q
const manual={optionId:first.id,optionExpiry:first.expiry,underlier:first.asset,optionSide:first.side}
const pinned=await run(manual)
assert.equal(pinned.plan.op.q.id,first.id)
const banned=await run({...manual,skip:[first.asset]})
assert(!banned.plan.op&&banned.plan.comparison.stats.blocked)
const denied=await run({enabled:false})
assert(!denied.plan.op&&denied.plan.optionReason)
const older=await run({},{now:asOf+90*DAY})
assert(!older.plan.op&&older.plan.optionReason)
const none=await run({limit:0})
assert(!none.plan.op&&!none.plan.lines.length&&none.plan.cash===none.p.amount)
const exclusive=await run({kinds:['期权'],optionSide:'put'})
assert(exclusive.plan.op?.q.side==='put'&&!exclusive.plan.lines.length)
const forced=await run({optionRule:'require',amount:2,limit:1})
assert(!forced.plan.op)
const domestic=await run({account:'当地证券账户',region:'韩国',markets:['HK','US','KR']})
assert(domestic.plan.lines.every(l=>l.x.market==='KR'))
assert(!domestic.plan.op||domestic.plan.op.q.market==='KR')
const manualLack=prepareAllocation({...defaults,...manual},data,matrix,pool.quotes,{},asOf,{})
const unranked=resolveSearch(jointSearch({...defaults,...manual},data,manualLack,details),{...defaults,...manual})
assert(!unranked.op||unranked.comparisonNote)
for(const currency of ['EUR','JPY','CNY','KRW','HKD']){
 const amount=Math.round(data.method.fx[currency].value*65000)
 const {result}=await run({currency,amount,limit:Math.round(amount*.16),markets:['US'],opWindow:'62',optionRule:'require'})
 assert(result.stats.withOption>0&&result.stats.withoutOption>0)
}

// Exercise the browser's request flow without a network model client.
const requests=[]
const ctx={
 api:async(k,body)=>{
  if(k==='gpt-status')return {configured:true,source:'memory'}
  if(k.startsWith('joint/'))throw Error('unavailable')
  assert.equal(k,'portfolio-judge')
  requests.push(body)
  return {ok:false,message:'受控的连接失败'}
 },
 detail:async s=>details[s]||get('USD/'+s)
}
await setup(ctx)
const execute=(profile,submitted)=>screen(ctx,profile,data,matrix,[],{},()=>true,()=>{},submitted)
const input={...defaults,...params[2],region:'韩国',role:'个人投资者'}
assert((await execute(input,false)).plan.comparison)
assert.equal(requests.length,0)
await execute({...input,judge:'rules'},true)
assert.equal(requests.length,0)
const network=await execute(input,true)
assert(!network.plan.comparison.active&&network.plan.comparison.why.includes('连接失败'))
assert.equal(requests.length,1)
assert(!JSON.stringify(requests[0]).includes('韩国'))
const fallback=await execute({...defaults,judge:'rules'},true)
assert(!fallback.plan.op&&fallback.plan.optionReason.includes('读取'))
console.log('Matched dates, FX and fees, fixed spot counterfactual, manual and automatic contracts, no-key fallback and all six currencies passed.')

// Use synthetic scores so this test never sends evidence outside the process.
const connected=structuredClone(settings)
for(const [id,s] of Object.entries(connected.providers)){
 s.configured=true
 s.source='memory'
 if(id==='compatible'){s.base='http://127.0.0.1:5000/v1';s.model='sample/chat:7b'}
 if(id==='openrouter')s.model='example/one'
}
let served=connected,failAt=0
const requestsSent=[]
function fakeRating(body){
 const {version,model,revision,provider,evidence}=body
 const chosen=evidence.reduce((best,row,i)=>row.badLossBp<evidence[best].badLossBp?i:best,0)
 return {ok:true,version,model,provider,requested:model,revision,choice:chosen,factor:1,
  grades:evidence.map((a,i)=>[2,i===chosen?4:1,3,3])}
}
ctx.api=async(k,body)=>{
 if(k==='gpt-status')return served
 assert.equal(k,'portfolio-judge')
 assert.deepEqual(Object.keys(body).sort(),['evidence','goal','model','provider','revision','term','version'])
 assert(body.evidence.every(row=>Object.keys(row).length===14&&Object.values(row).every(Number.isFinite)))
 assert(!JSON.stringify(body).includes('127.0.0.1'))
 requestsSent.push(body)
 return failAt===requestsSent.length?{ok:false,message:'模拟无法连接'}:fakeRating(body)
}
await setup(ctx)
const selected=(judge,primary,secondary)=>{
 const p={...input,judge,primary,secondary}
 return {...p,reviewers:reviewersFor(p)}
}
const duo=selected('double','deepseek','claude')
const ui=judgeSetup(duo)
clean(ui)
for(const word of ['DeepSeek','Claude','Gemini','OpenRouter','OpenAI 兼容','两个模型各选一次','模型与密钥'])assert(ui.includes(word))
assert(!ui.includes('？'))
assert.equal(checkSetup(duo,connected),'')
const mixed=await execute(duo,true)
assert.equal(requestsSent.length,2)
assert.deepEqual(requestsSent.map(x=>x.provider),['deepseek','claude'])
assert.deepEqual(requestsSent[0].evidence,requestsSent[1].evidence.slice().reverse())
assert(mixed.plan.comparison.active)
const html=resultsHTML(mixed.plan,duo,data,holdings,matrix,mixed.ds)
clean(html)
assert(html.includes('DeepSeek · ')&&html.includes('Claude · ')&&html.includes('模型对入围方案的判断'))
assert(!html.includes('GPT 对入围'))
const exported=decisionRows(mixed.plan,duo)
assert(exported.some(row=>row[0]==='DeepSeek')&&exported.some(row=>row[0]==='Claude'))
assert(!JSON.stringify(exported).includes(duo.reviewers[0].revision))
requestsSent.length=0
const rulesOnly=async(p,submitted=true)=>{
 const {plan}=await execute(p,submitted)
 const c=plan.comparison
 assert(c&&!c.active&&c.winner.summary.key===c.champion&&c.ratings.every(v=>v.bonus===0))
 assert(c.why)
 return c.why
}
await rulesOnly(duo,false)
await rulesOnly(selected('double','gemini','gemini'))
served=structuredClone(connected)
served.providers.claude.configured=false
assert((await rulesOnly(duo)).includes('Claude'))
served.providers.claude.configured=true
served.providers.claude.revision='changed'
assert((await rulesOnly(duo)).includes('设置已更改'))
assert.equal(requestsSent.length,0)
served=connected
failAt=2
assert((await rulesOnly(duo)).includes('模拟无法连接'))
assert.equal(requestsSent.length,2)
failAt=0
const arr=[...GPT,'deepseek','gemini','claude','openrouter','compatible']
let pairs=0
const {result:slate}=await run(input)
assert(slate.slate.length>1)
for(const a of arr){
 const one=selected(a)
 const req=judgeRequest(slate,one)
 assert(req)
 assert(resolveSearch(slate,one,[fakeRating(req)]).comparison.active)
 for(const b of arr){
  if(a===b)continue
  const p=selected('double',a,b)
  const answers=[false,true].map(reverse=>fakeRating(judgeRequest(slate,p,reverse)))
  const test=resolveSearch(slate,p,answers).comparison
  assert(test.active&&test.trials.length===2)
  assert(test.gap.capital<=bounds.capital+1e-8)
  for(const bad of [{provider:'bad'},{requested:'wrong'},{revision:'old'},{model:'<bad>'}]){
   assert(!resolveSearch(slate,p,[answers[0],{...answers[1],...bad}]).comparison.active)
  }
  pairs++
 }
}
console.log('Verified',pairs,'ordered pairs and',arr.length,'single-model settings with synthetic ratings. Invalid or missing second model restores rules.')
