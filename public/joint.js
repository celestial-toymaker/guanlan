import {amountDigits,prices,dateNum,mean,clamp,lookup} from './base.js'
import {selectAssets,makePlan,percentages,proportions,cap} from './allocation.js'
import {portfolioImpact,riskWeights} from './risk-model.js'
import {investorScope} from './investor.js'
import {findOption} from './contracts.js'
import {expiryResult,DAY} from './option-analysis.js'
import {contractPrice} from './pricing.js'
import {spotHistory,expandChain} from './listed-analysis.js'

import {compareCash,toDay,projectedMove,accountChange,optionLeg} from './cash-ledger.js'
import {optionRisk,netReplay,replaySummary,annotateOption} from './portfolio-net.js'
import {treatment} from './tax-math.js'

function combine(p,model,choice,spot,position,details,reason){
 const op=position?{...position}:null
 const core=makePlan(model,choice,spot,details)
 if(!op)return {...core,optionReason:reason,spotValue:core.invested,spotAmount:p.amount}
 const money=x=>p.net?x:+x.toFixed(amountDigits(p.currency))
 const lines=core.lines.map(l=>({...l,weight:l.value/p.amount}))
 const fees=money(core.fees+op.fee),invested=money(core.invested+op.value)
 const portions=percentages([...lines.map(l=>l.value),op.value,core.cash,fees])
 lines.forEach((l,i)=>l.portion=portions[i]);op.portion=portions.at(-3)
 const impact=portfolioImpact(choice.model,choice.selected,lines)
 // The full premium and both entry fees are reserved once. No diversification credit.
 const stressed=result=>{
  const flat=p.net?(result?.cases?.at(-1)?.flatLoss??result?.worst?.loss??0):(result?.fees||0)
  const cases=[{key:'option',title:'只有期权亏完，其他价格不变',loss:money(optionRisk(op)+flat)}]
  for(const row of result?.cases||[])cases.push({...row,title:row.title+'，期权也亏完',loss:money(optionRisk(op)+row.loss)})
  return {cases,worst:cases.reduce((a,b)=>a.loss>=b.loss?a:b)}
 }
 const final=stressed(core)
 const before=stressed(lines.length?core.before:p.net?core:null)
 if(final.worst.loss>p.limit+1e-7||core.cash<0||Math.abs(fees+invested+core.cash-p.amount)>Math.max(1e-4,p.amount*1e-13))throw Error('金额复核未通过')
 const summary=(p.net?'买期权和计入持有成本共需 ':'期权连同费用共用去 ')+prices(optionRisk(op),p.currency)+'。'+
  (lines.length?'假设这笔钱全亏了，其他持仓也遇到表中最差的情况，合计亏损约 '+prices(final.worst.loss,p.currency)+'。你能接受的亏损是 '+prices(p.limit,p.currency)+'，实际损失可能更大。':
  '如果到期没有收款，就亏掉这笔钱。余款保留为现金。'+(p.kinds.length>1?'其他资产没有通过本次筛选。':''))
 return annotateOption({...core,...final,op,before,impact,lines,fees,invested,amount:p.amount,summary,note:null,
  spotValue:core.invested,spotAmount:core.amount,cashPortion:portions.at(-2),costPortion:portions.at(-1)},p)
}

export const RULE='GL-J2.2'
export const GPT=['gpt-6.3-astra','gpt-6.2-astra']
export const goals={balance:['兼顾收益和风险',.15],safe:['优先少亏',.30],growth:['更看重收益',.05]}
export const weightNames={risk:'分散波动',equal:'平均分配',score:'高分多配',tilt:'微调金额'}
export const judgeAxes=['收益能否持续','下跌时的余地','持仓质量','买卖成本']
export const judgeWeights=[.30,.30,.25,.15]
export const bounds={scoreBp:8,capital:.05,stress:.0075,tail:.005,delta:.10,option:.005}
const sorted=(a,b)=>a<b?-1:a>b?1:0
const byKey=(a,b)=>sorted(a.key,b.key)
const sum=arr=>arr.reduce((s,v)=>s+v,0)
const number=x=>Math.round(x*1e8)/1e8
const ratio=x=>+x.toFixed(2)
const code=q=>q.listed?q.asset:q.asset+'-USD'
const metric=(y,i)=>y?.dimensions?.[i]?.score??50
const order=(a,b)=>b.utility-a.utility||a.tail-b.tail||a.stress-b.stress||a.fees-b.fees||a.debit-b.debit||byKey(a,b)

export function expandMarket(p,pool){
 const quotes=[],history={}
 for(const pack of pool.packs){
  const sym=pack.meta.asset
  const s=pool.history[sym]
  if(!s)continue
  const arr=expandChain(pack)
  quotes.push(...arr)
  history[sym]=spotHistory(sym,s)
 }
 return {quotes,history,series:pool.history}
}

export function baskets(p,model,matrix){
 const scope=investorScope(p)
 const spot={...p,markets:scope.allowed}
 const choices=[],seen=new Set()
 const after={}
 if(p.net){
  spot.netExclude={}
  const a=p.net
  for(const x of model.assets){
   const tax=treatment(a.t,x),d=a.tape.assets[x.symbol],y=x.stats[p.term]
   const why=tax.problem||(!d?'尚无价格与分配记录':tax.note&&d.events.length?tax.note:'')
   if(why){spot.netExclude[x.symbol]=why;continue}
   const z=y?.rank?compareCash(a,x,toDay(y.start),a.day):null
   if(z?.error)spot.netExclude[x.symbol]=z.error
   if(z&&!z.error)after[x.symbol]=-z.roi
  }
 }
 const style=(name,over={})=>{
  const result=selectAssets(model,matrix,{...spot,...over})
  const key=result.selected.map(x=>x.symbol).sort().join('|')
  if(seen.has(key)||!key&&choices.length)return result
  seen.add(key)
  const risk=result.model&&riskWeights(result.model.matrix)
  const defaults=risk||result.selected.map(x=>1/x.stats[p.term].vol)
  const methods=result.selected.length<2?['risk']:['risk','equal','score']
  for(const method of methods){
   let budgets=defaults
   if(method==='equal')budgets=defaults.map(()=>1)
   if(method==='score')budgets=result.selected.map(x=>(x.stats[p.term].score/50)**2)
   choices.push({...result,method,name,budgets,hasRisk:!!risk})
  }
  return result
 }
 const base=style('综合排名')
 if(base.selected.length){
  if(p.net)style('看重税后净回报',{priority:after})
  const priority=i=>Object.fromEntries(model.assets.map(x=>{
   const y=x.stats[p.term]
   return [x.symbol,-(.5*(y?.score??0)+.5*metric(y,i))]
  }))
  style('看重风险控制',{priority:priority(1)})
  style('看重投资价值',{priority:priority(2)})
  for(const x of base.selected)style('替换 '+x.symbol,{replace:x.symbol})
 }
 return {variants:choices,choice:choices[0],spot,symbols:[...new Set(choices.flatMap(c=>c.selected.map(x=>x.symbol)))].sort()}
}

export function prepareAllocation(p,model,matrix,quotes=[],history={},now=Date.now(),series={}){
 const {choices,reason,op,stats,days}=findOption(p,model,quotes,history,now)
 return {...baskets(p,model,matrix),options:choices,reason,op,stats,days:days||31,history,series,now}
}

// A single common calendar. Each quote may look back only a few days to an
// observed close, never forward. Cash received before the window ends earns 0.
function point(d,target,lag){
 const i=lookup(d,target)
 return d.dates[i]<=target&&target-d.dates[i]<=lag?i:-1
}
function pricePoints(dates,d,period){
 const lag=Math.min(5,Math.max(0,Math.floor(period/4)))
 return dates.map(t=>{
  const i=point(d,t.start,lag),j=point(d,t.start+period,lag)
  return i>=0&&j>i?[i,j]:null
 })
}
export function synchronized(model,p,ready,ds){
 const {symbols,options,series,history}=ready
 const days=Math.max(1,ready.days||31)
 const cutoff=Math.min(dateNum(model.asOf),...options.map(o=>o.q.listed?dateNum(o.q.date):Math.floor((o.q.timestamp-28800000)/DAY)))
 const dates=[]
 for(let end=cutoff;end-days>=cutoff-1825;end-=days)dates.unshift({start:end-days,end})
 let valid=dates.map((_,i)=>i)
 const raw={},paths=new Map(),expiry=new Map()
 const net=p.net?{account:p.net,options:new Map(),spot:{},legs:new Map(),errors:new Set()}:null
 const by=net?Object.fromEntries(model.assets.map(x=>[x.symbol,x])):null
 for(const sym of symbols){
  const d=ds[sym]
  if(!d?.dates?.length)continue
  const values=pricePoints(dates,d,days).map(row=>row&&d.values[row[0]]>0&&d.values[row[1]]>0?d.values[row[1]]/d.values[row[0]]-1:null)
  if(net){
   net.spot[sym]=dates.map((t,i)=>{
    const path=Number.isFinite(values[i])?projectedMove(p.net,by[sym],t.start,t.end):null
    if(!path)values[i]=null
    return path
   })
  }
  const count=values.filter(Number.isFinite).length
  if(count<Math.min(12,Math.floor(.65*dates.length))){if(net)delete net.spot[sym];continue}
  raw[sym]=values
  valid=valid.filter(i=>Number.isFinite(values[i]))
 }
 const key=q=>q.asset+'/'+Math.max(1,Math.round(q.D))
 for(const op of options){
  const {q}=op,k=key(q)
  if(expiry.has(k))continue
  const h=history[q.asset],s=series[q.asset]||ds[code(q)]
  const d=q.listed&&s?.native?s:{dates:h?.rows?.map(r=>r[0]),native:h?.rows?.map(r=>r[1])}
  if(!d.dates?.length||!d.native?.length)continue
  const period=Math.max(1,Math.round(q.D))
  const rate=i=>d.fx?.[i]??(d.adjusted?.[i]>0?d.values[i]/d.adjusted[i]:1)
  const points=pricePoints(dates,d,period).map(row=>{
   if(!row)return null
   const [i,j]=row
   if(!(d.native[i]>0&&d.native[j]>0))return null
   const change=net?accountChange(p.net,d.dates[i],d.dates[j],q.ccy||'USD'):null
   if(net&&!change)return null
   const fx=net?change.fx:q.listed&&q.ccy!==p.currency?rate(j)/rate(i):1
   if(!(fx>0&&Number.isFinite(fx)))return null
   return {to:d.native[j]/d.native[i],fx,exitHome:change?.exitHome,from:d.dates[i],end:d.dates[j]}
  })
  expiry.set(k,points)
 }
 // Exclude sparse histories before intersecting calendars, in a stable order.
 // Never splice a candidate's individually favorable dates into another run.
 const active=new Set(),floor=Math.min(valid.length,Math.max(12,Math.floor(valid.length*.70)))
 for(const k of [...expiry.keys()].sort()){
  const points=expiry.get(k)
  const subset=valid.filter(i=>points[i])
  if(subset.length>=floor){active.add(k);valid=subset}
 }
 const spot=Object.fromEntries(Object.entries(raw).map(([sym,returns])=>[sym,valid.map(i=>returns[i])]))
 for(const o of options){
  const {q}=o,k=key(q)
  if(!active.has(k))continue
  const points=expiry.get(k)
  if(net){
   const legs=valid.map(i=>{
    const x=points[i],raw=expiryResult(q,q.S*x.to,p.cost)
    return optionLeg(o.position,raw,x)
   })
   if(legs.some(l=>l.error))continue
   net.options.set(o,legs)
   paths.set(o,legs.map(l=>l.proceeds-l.exit.total-o.cost))
   continue
  }
  const flows=valid.map(i=>{
   const x=points[i],amount=expiryResult(q,q.S*x.to,p.cost).received*o.quantity*o.rate*x.fx
   return +amount.toFixed(amountDigits(p.currency))-o.cost
  })
  paths.set(o,flows)
 }
 if(net)for(const sym of Object.keys(net.spot))net.spot[sym]=valid.map(i=>net.spot[sym][i])
 const count=valid.length
 const holdout=count>=20?Math.floor(count/5):0
 return {dates:valid.map(i=>dates[i]),spot,paths,days,holdout,train:count-holdout,cutoff,net}
}

// Tail mean of nonnegative losses with fractional mass at the empirical quantile.
export function moneyStats(pnl,penalty){
 if(!pnl.length||pnl.some(v=>!Number.isFinite(v)))throw Error('盈亏样本不完整')
 const a=pnl.slice().sort((x,y)=>x-y),n=a.length,mass=n*.1
 let tail=0,total=0,capped=0
 const cap=a[Math.max(0,n-1-Math.ceil(n*.05))]
 for(let i=0;i<n;i++){
  if(i<mass)tail+=Math.max(0,-a[i])*Math.min(1,mass-i)
  total+=a[i];capped+=Math.min(cap,a[i])
 }
 const half=Math.floor(n/2)
 const early=half?mean(pnl.slice(0,half)):total/n,late=mean(pnl.slice(half))
 const cappedMean=capped/n
 const robust=.5*(cappedMean+Math.min(cappedMean,early,late))
 tail/=mass
 return {average:total/n,cappedMean,early,late,robust,tail,worst:Math.min(0,a[0]),utility:number(robust-penalty*tail)}
}
const keyOf=(plan,op)=>plan.lines.map(l=>l.x.symbol+'*'+l.quantity).sort().join('|')+(op?'@'+op.q.id+'*'+op.quantity:'')
function spotInput(p,ready,o,trial){
 const debit=o?.cost||0,round=v=>+(v-debit).toFixed(amountDigits(p.currency))
 if(p.net)return {...ready.spot,amount:p.amount-debit,limit:Math.max(0,p.limit-optionRisk(o)),optionReserved:!!o,testDays:ready.days,trial}
 return {...ready.spot,amount:round(p.amount),limit:round(p.limit),optionReserved:!!o,trial}
}
function replayAccount(core,o,common){
 if(common.net)return netReplay(core,o,common)
 const parts=core.lines.map(l=>[l.value,common.spot[l.x.symbol]])
 if(parts.some(x=>!x[1]))return null
 const path=o?common.paths.get(o):null
 const results=new Array(common.dates.length)
 for(let i=0;i<results.length;i++){
  let value=(path?.[i]??0)-core.fees
  for(let j=0;j<parts.length;j++)value+=parts[j][0]*parts[j][1][i]
  results[i]=value
 }
 return results
}
function resolution(candidates,p,common){
 const {train}=common,blocks=common.dates.length
 const penalty=goals[p.goal]?.[1]??goals.balance[1]
 return (choice,core,o)=>{
  const key=keyOf(core,o)
  if(!key||candidates.has(key))return
  const pnl=replayAccount(core,o,common)
  if(!pnl||!blocks)return
  const training=pnl.slice(0,train),metrics=moneyStats(training,penalty)
  const stress=(core.worst?.loss||0)+optionRisk(o),fees=core.fees+(o?.fee||0),debit=o?.cost||0
  if(stress>p.limit+1e-7||core.cash<0||Math.abs(core.invested+core.fees+core.cash+debit-p.amount)>Math.max(1e-4,p.amount*1e-13))return
  candidates.set(key,{...metrics,key,choice,o,stress,fees,debit,cash:core.cash})
 }
}
const exposureKey=o=>o?.q?code(o.q):''
function holdings(c,p){
 const amounts=Object.fromEntries(c.core.lines.map(l=>[l.x.symbol,l.value/p.amount]))
 if(c.o)amounts[c.o.q.id]=c.o.value/p.amount
 amounts.cash=c.cash/p.amount
 amounts.fees=c.fees/p.amount
 return amounts
}
function riskUnits(c,p){
 const {o}=c
 if(!o)return {}
 const {q}=o,delta=q.listed?q.model.delta:contractPrice(q).delta
 return {[exposureKey(o)]:delta*q.S*o.quantity*q.size*o.rate/p.amount}
}
function difference(a,b){
 let v=0
 for(const s of new Set([...Object.keys(a),...Object.keys(b)]))v+=Math.abs((a[s]||0)-(b[s]||0))
 return v
}
export function distance(a,b,p){
 return {capital:difference(a.weights,b.weights)/2,delta:difference(a.exposure,b.exposure),
  stress:Math.abs(a.stress-b.stress)/p.amount,tail:Math.abs(a.tail-b.tail)/p.amount,option:Math.abs(a.debit-b.debit)/p.amount,
  scoreBp:Math.abs(a.utility-b.utility)/p.amount*10000}
}
export function closeEnough(a,b,p){
 const gaps=distance(a,b,p)
 return Object.entries(bounds).every(([k,max])=>gaps[k]<=max+1e-10)
}
function normalized(c,common,p){
 const {core,o}=c,lines=core.lines,n=common.train
 const training=c.pnl.slice(0,n),half=Math.floor(n/2)
 const bp=v=>ratio(10000*v/p.amount)
 const spot=core.invested
 const avg=(k,def=50)=>spot>0?sum(lines.map(l=>k(l.x.stats[p.term])*l.value))/spot:def
 const share=lines.map(l=>l.value)
 if(o)share.push(o.value)
 const impacts=lines.map(l=>l.shocks[4]*l.value+l.fee)
 if(o)impacts.push(optionRisk(o))
 const paid=sum(share)
 const losses=sum(impacts)
 const path=o?common.paths.get(o):null
 const without=(sum(training)-Math.max(...training))/Math.max(1,n-1)
 return {
  profitablePct:ratio(100*training.filter(v=>v>0).length/n),
  withoutBestBp:bp(without),weakerHalfBp:bp(Math.min(mean(training.slice(0,half)),mean(training.slice(half)))),
  stressUsedPct:ratio(100*c.stress/p.limit),badLossBp:bp(c.tail),
  mainRiskPct:ratio(losses?100*Math.max(...impacts)/losses:0),
  forwardScore:ratio(avg(y=>metric(y,2))),evidencePct:ratio(avg(y=>y.support??0,0)),
  effectiveBets:ratio(paid**2/sum(share.map(v=>v*v))),
  feeBp:bp(c.net?.costs??c.fees),spreadPct:ratio(o?.spread*100||0),optionBp:bp(o?.cost||0),
  optionZeroPct:ratio(o?100*path.slice(0,n).filter(v=>v<=-o.cost+1e-9).length/n:0),
  liquidityScore:ratio(avg(y=>metric(y,3)))}
}

function buildSummary(c,p,common){
 const {o,choice,core,stress,tail,average,robust,utility,fees,key,cash,debit,pnl,worst,weights,exposure}=c
 const train=pnl.slice(0,common.train),test=pnl.slice(common.train)
 const option=o?{id:o.q.id,asset:o.q.asset,quantity:o.quantity,side:o.q.side,K:o.q.K,
  expiry:o.q.expiry,ccy:o.q.ccy||'USD',time:o.q.timestamp,value:o.value,fee:o.fee,per:o.q.ask,rate:o.rate}:null
 const rows=core.lines.map(l=>({symbol:l.x.symbol,quantity:l.quantity,value:l.value,fee:l.fee}))
 const ordered=train.slice().sort((a,b)=>a-b)
 const median=(ordered[Math.floor((train.length-1)/2)]+ordered[Math.floor(train.length/2)])/2
 if(common.net&&!c.net)c.net=replaySummary(core,o,common)
 const summary={key,option,rows,fees,cash,debit,pnl,...(c.net?{net:c.net}:{}),stress,tail,average,median,robust,utility,worst,weights,exposure,
  early:c.early,late:c.late,cappedMean:c.cappedMean,tweak:choice.tweak,
  wins:train.filter(v=>v>0).length,losses:train.filter(v=>v<0).length,check:test.length?mean(test):null,
  label:core.lines.length?choice.name+' · '+weightNames[choice.method]:o?'期权与现金':'全部留现金',
  method:choice.method,basket:choice.name,evidence:train.length>=2&&(o||core.lines.length)?normalized(c,common,p):null}
 if(o){
  // Hold the shares constant to isolate the option's contribution. This
  // diagnostic is not a new finalist or a re-optimized no-option basket.
  const plain=replayAccount(core,null,common)
  const without={...moneyStats(plain.slice(0,common.train),goals[p.goal]?.[1]??goals.balance[1]),
    choice,core,o:null,cash:cash+debit,fees:core.fees,debit:0,pnl:plain,stress:core.worst?.loss||0,
    key:keyOf(core,null)||'cash',exposure:{}}
  if(common.net&&!core.lines.length){
   without.cash=p.amount;without.fees=0;without.stress=0
  }
  without.weights=holdings(without,p)
  summary.without=buildSummary(without,p,common)
  summary.without.label=rows.length?'现货数量不变，期权成本留作现金':'保留现金'
 }
 return summary
}
function scatterSample(ranked,amount){
 // Keep at most 400 actual points (not averages) for responsive rendering.
 const k=Math.max(1,Math.ceil(ranked.length/399))
 return ranked.filter((v,i)=>i%k===0||i===ranked.length-1).map(v=>[v.tail/amount*100,v.robust/amount*100,!!v.o])
}

function baseline(prepared,p,model,ds,reason){
 const use=prepared.op
 const spot=spotInput(p,prepared,use,false)
 const result=combine(p,model,prepared.choice,spot,use,ds,use?'':reason)
 if(use?.q.listed&&prepared.series[use.q.asset])result.optionSeries=prepared.series[use.q.asset]
 return {...result,comparisonNote:'共同记录不足 12 段，无法可靠地比较方案。这里只列出按交易单位和风险额度算出的分配。'}
}
export function jointSearch(p,model,ready,details){
 const {choice,variants,options}=ready
 if(!p.limit||!choice.selected.length&&!options.length){
  return {plain:combine(p,model,choice,ready.spot,null,details,ready.reason)}
 }
 const common=synchronized(model,p,ready,details)
 if(common.train<12){
  return {plain:baseline(ready,p,model,details,ready.reason||'共同记录不够，本次不自动选择合约。')}
 }
 const candidates=new Map(),consider=resolution(candidates,p,common)
 const optionCount=new Set(),underliers=new Set()
 const cursor=[null,...options.filter(o=>common.paths.has(o))]
 for(const o of cursor){
  if(o){optionCount.add(o.q.id);underliers.add(o.q.asset)}
  const spot=spotInput(p,ready,o,true)
  for(const v of variants){
   const core=makePlan(model,v,spot,details)
   if(!core.lines.length&&!o)continue
   if(!core.lines.length&&choice.selected.length&&!core.before&&spot.limit>0)continue
   consider(v,core,o)
  }
 }
 // One local search around the strongest joint solutions, including the
 // best no-option basket. Keep the same lot, concentration and loss checks.
 const coarse=[...candidates.values()].sort(order)
 const seeds=[...new Set([...coarse.filter(c=>!c.o).slice(0,3),...coarse.filter(c=>c.o).slice(0,3)])]
 for(const seed of seeds){
  const {choice:v,o}=seed,items=v.selected
  if(items.length<2)continue
  const spot=spotInput(p,ready,o,true)
  const weights=proportions(items,p.term,v.budgets)
  if(sum(weights)<1-1e-8)continue
  for(let i=0;i<items.length;i++)for(let j=0;j<items.length;j++){
   if(i===j)continue
   const available=Math.min(weights[i]*.5,cap(items[j])-weights[j])
   for(const step of new Set([.0125,.025,.05].map(d=>Math.min(available,d)))){
    if(step<.0025)continue
    const budgets=weights.slice()
    budgets[i]-=step;budgets[j]+=step
    const tweak={from:items[i].symbol,to:items[j].symbol,step,method:v.method}
    const variant={...v,budgets,tweak,method:'tilt'}
    const core=makePlan(model,variant,spot,details)
    if(!core.lines.length)continue
    consider(variant,core,o)
   }
  }
 }
 const list=[...candidates.values()].sort(order)
 if(!list.length&&common.net?.errors.size)return {plain:{amount:p.amount,invested:0,fees:0,cash:p.amount,currency:p.currency,lines:[],removed:choice.removed,selected:[],note:[...common.net.errors].join('、')}}
 if(!list.length)return {plain:baseline(ready,p,model,details,ready.reason||'没有合约通过共同记录和额度检查。')}
 const required=!!(p.kinds.includes('期权')&&(p.optionId||p.optionRule==='require'||p.kinds.length===1))
 const eligible=required&&list.some(c=>c.o)?list.filter(c=>c.o):list
 const champion=eligible[0]
 const compile=c=>{
  if(!c||c.core)return c
  const t=spotInput(p,ready,c.o,true)
  c.core=makePlan(model,c.choice,t,details)
  c.pnl=replayAccount(c.core,c.o,common)
  if(common.net)c.net=replaySummary(c.core,c.o,common)
  c.weights=holdings(c,p);c.exposure=riskUnits(c,p)
  return c
 }
 const finalists=[compile(champion)]
 // Pairwise checks, not just distances to the top score. Otherwise
 // two alternatives on opposite sides of it could be twice as far apart.
 for(const c of eligible.slice(1)){
  if(finalists.length>=4||champion.utility-c.utility>p.amount*bounds.scoreBp/10000+1e-8)break
  if(c.utility<=0&&champion.utility>0)continue
  compile(c)
  if(!finalists.every(a=>closeEnough(a,c,p)))continue
  const identical=finalists.some(a=>JSON.stringify(normalized(a,common,p))===JSON.stringify(normalized(c,common,p)))
  if(!identical)finalists.push(c)
 }
 finalists.sort(byKey)
 const label=c=>String.fromCharCode(65+finalists.indexOf(c))
 const stats={...ready.stats,coarse:coarse.length,refined:list.length-coarse.length,qualifiedContracts:optionCount.size,qualifiedAssets:underliers.size,
   baskets:new Set(variants.map(c=>c.name)).size,styles:variants.length,compared:list.length,eligible:eligible.length,
   withOption:list.filter(c=>!!c.o).length,withoutOption:list.filter(c=>!c.o).length,required,blocked:required&&!champion.o}
 const include=!!p.kinds.includes('期权')
 const why=include?(ready.reason||(!stats.withOption?'没有合约同时符合报价、交易单位和共同日期的要求。':
   '用同一笔钱比较后，保留现货和现金的方案排在前面。下方列出了含期权的最佳备选。')):''
 const summaries=new Map()
 const summary=c=>{
  if(!summaries.has(c.key))summaries.set(c.key,buildSummary(compile(c),p,common))
  return summaries.get(c.key)
 }
 const slate=finalists.map(c=>{
  const spot=spotInput(p,ready,c.o,false)
  const plan=combine(p,model,c.choice,spot,c.o,details,c.o?'':why)
  if(keyOf(plan,c.o)!==c.key||plan.worst.loss>p.limit+1e-7)throw Error('最终持仓复核未通过')
  if(c.o&&c.o.q.listed&&ready.series[c.o.q.asset])plan.optionSeries=ready.series[c.o.q.asset]
  plan.strategy=c.choice
  return {label:label(c),plan,summary:summary(c)}
 })
 const references=[]
 function ref(name,c){
  if(!c)return
  const found=references.find(x=>x.summary.key===c.key)
  if(found){found.names.push(name);return}
  references.push({names:[name],summary:summary(c)})
 }
 ref('规则首选',champion)
 ref('第二名',eligible[1])
 if(p.net)ref('看重税后净回报',list.find(c=>c.choice.name==='看重税后净回报'))
 if(include){ref('不买期权',list.find(c=>!c.o));ref('买期权',list.find(c=>c.o))}
 ref('分散波动',list.find(c=>!c.o&&c.choice.name==='综合排名'&&c.choice.method==='risk'))
 ref('平均分配',list.find(c=>!c.o&&c.choice.name==='综合排名'&&c.choice.method==='equal'))
 ref('坏行情亏得最少',eligible.reduce((a,b)=>b.tail<a.tail?b:a))
 ref('平均盈亏最高',eligible.reduce((a,b)=>b.average>a.average?b:a))
 ref('换一组现货',eligible.find(c=>c.choice.name!==champion.choice.name))
 if(champion.o)ref('换一份合约',eligible.find(c=>c.o&&c.o.q.id!==champion.o.q.id))
 const cashPreferred=champion.utility<=0&&!(required&&champion.o)
 const cash=cashPreferred?{amount:p.amount,currency:p.currency,invested:0,fees:0,cash:p.amount,lines:[],optionReason:include?(ready.reason||'含期权的方案没能超过现金。'):'',
  selected:[],removed:model.assets.map(x=>({x,why:'没有找到扣费且考虑风险后胜过现金的方案'})),note:'按本次费用和风险偏好，入选范围内的方案都没能超过保留现金。'}:null
 return {rule:RULE,asOf:model.asOf,updated:model.updated,goal:p.goal||'balance',stats,slate,champion:champion.key,refs:references,
  points:scatterSample(list,p.amount),dates:common.dates,train:common.train,days:common.days,holdout:common.holdout,cash}
}

export const providers={openai:'OpenAI',deepseek:'DeepSeek',gemini:'Gemini',claude:'Claude',openrouter:'OpenRouter',compatible:'自定义接口'}
const modelName=name=>typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9._/+:~-]{0,159}$/.test(name)
export function judgeRequest(result,p,reverse=false){
 if(p.judge==='rules'||result.plain||result.cash||result.slate.length<2)return null
 const evidence=result.slate.map(x=>x.summary.evidence)
 let dest
 if(p.reviewers){
  const slot=p.reviewers[+reverse]
  if(!slot||!Object.hasOwn(providers,slot.provider))return null
  const {provider,model,revision}=slot
  dest={provider,model,revision}
 }else{
  const model=p.judge==='double'?GPT[+reverse]:p.judge
  if(!GPT.includes(model))return null
  dest={model}
 }
 return {version:RULE,...dest,term:p.term,goal:p.goal||'balance',evidence:reverse?evidence.reverse():evidence}
}
function validReply(reply,n){
 const valid=reply?.ok===true&&reply.version===RULE&&modelName(reply.model)&&Array.isArray(reply.grades)&&
 Number.isInteger(reply.choice)&&reply.choice>=0&&reply.choice<n&&Number.isInteger(reply.factor)&&reply.factor>=0&&reply.factor<4&&
 reply.grades.length===n&&reply.grades.every(row=>Array.isArray(row)&&row.length===4&&row.every(v=>Number.isInteger(v)&&v>=0&&v<=4))
 if(!valid)return false
 const totals=reply.grades.map(row=>sum(row.map((grade,i)=>grade*Math.round(judgeWeights[i]*100))))
 return totals[reply.choice]===Math.max(...totals)
}
export function resolveSearch(result,p,answers=[]){
 if(result.plain)return result.plain
 const {slate,stats,refs}=result
 const base=slate.find(row=>row.summary.key===result.champion)
 if(!base||!slate.every(a=>slate.every(b=>closeEnough(a.summary,b.summary,p))))throw Error('候选间的差距超出统一标准')
 const wanted=p.judge!=='rules'&&(!!p.reviewers||GPT.includes(p.judge)||p.judge==='double')
 const needed=p.judge==='double'?2:1
 const distinct=!p.reviewers||p.reviewers.length===needed&&new Set(p.reviewers.map(v=>v.provider+'|'+v.model)).size===needed
 const active=wanted&&distinct&&!result.cash&&slate.length>1&&answers.length===needed&&answers.every((r,i)=>{
  const target=judgeRequest(result,p,!!i)
  if(!target||!validReply(r,slate.length))return false
  if(target.provider)return r.provider===target.provider&&r.requested===target.model&&r.revision===target.revision
  return r.model===target.model||r.model.startsWith(target.model+'-')
 })
 const rounds=active?answers.map((r,i)=>({provider:r.provider||'openai',requested:r.requested||judgeRequest(result,p,!!i).model,model:r.model,grades:i?r.grades.slice().reverse():r.grades,
   pick:slate[i?slate.length-1-r.choice:r.choice].label,factor:r.factor})):[]
 const ratings=slate.map(({label,summary},i)=>{
  const grades=rounds.map(r=>r.grades[i])
  const totals=grades.map(arr=>sum(arr.map((v,k)=>v*judgeWeights[k]))*25)
  const grade=active?mean(totals):null,utilityBp=summary.utility/p.amount*10000
  const votes=rounds.map(r=>Number(r.pick===label))
  const bonus=active?grade/100*6+mean(votes)*2:0
  return {label,summary,grade,bonus,utilityBp,overall:number(utilityBp+bonus),grades,totals,votes}
 })
 const rank=(a,b)=>b.overall-a.overall||order(a.summary,b.summary)
 ratings.sort(rank)
 const winner=ratings[0],pick=slate.find(row=>row.label===winner.label)
 const trials=rounds.map((r,i)=>{
  const best=ratings.map(v=>({...v,overall:number(v.utilityBp+v.totals[i]*.06+2*v.votes[i])})).sort(rank)[0]
  return {provider:r.provider,model:r.model,requested:r.requested,label:best.label,key:best.summary.key,pick:r.pick,factor:r.factor}
 })
 const gap=distance(base.summary,winner.summary,p)
 const shown=[]
 const add=(name,summary)=>{
  if(summary.key===winner.summary.key&&!result.cash)return
  const prev=shown.find(x=>x.summary.key===summary.key)
  if(prev){if(!prev.names.includes(name))prev.names.push(name)}
  else shown.push({summary,names:[name]})
 }
 if(active&&gap.capital>0)add('只按规则',base.summary)
 if(active&&ratings.length>1)add('综合第二名',ratings[1].summary)
 if(p.kinds.includes('期权')){
  const other=refs.find(x=>x.names.includes(winner.summary.option?'不买期权':'买期权'))
  if(other)add(winner.summary.option?'不买期权':'买期权',other.summary)
 }
 if(!result.cash&&winner.summary.without)add(winner.summary.rows.length?'现货不变，去掉期权':'保留现金',winner.summary.without)
 for(const r of refs)for(const n of r.names)add(n==='第二名'?'规则第二名':n,r.summary)
 const why=!wanted?'只按统一规则筛选。':result.cash?'所有方案的规则分都没超过现金。':slate.length===1?'只有一份方案符合入围条件，无需再让模型评分。':!active?'模型未返回完整有效的分数，已采用统一规则。':''
 const comparison={...result,slate:undefined,refs:undefined,active,ratings,trials,why,gap,winner,others:shown,base:base.summary}
 return {...(result.cash||pick.plan),comparison}
}
export function finalizeAllocation(p,model,prepared,details){
 return resolveSearch(jointSearch(p,model,prepared,details),p)
}
