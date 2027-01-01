// Matched scenarios are re-settled before scoring. A portfolio is one
// account: fixed charges and allowances must not be multiplied by its size.
import {day,mean,std} from './base.js'
import {accountEntry,overhead,optionLeg,scenarioSpot,projectHolding,projectedMove,settleAccount,sizeOrder} from './cash-ledger.js'
import {expiryResult} from './option-analysis.js'
export const termDays=p=>Math.max(p.testDays||0,({short:31,mid:365,long:1095})[p.term]||31)
export const optionRisk=o=>o?o.cost+(o.position?.carry||0):0
export function uninvested(p){
 if(!p.net||!p.optionReserved)return {}
 const a=p.net,d=termDays(p)
 const fees=accountEntry(a,a.amount)
 const fixed=fees+overhead(a,d)+a.scaleFee*(a.fee.other+a.fee.withdraw)+a.amount*a.fee.withdrawRate/100
 return {fees,cash:p.amount-fees,worst:{key:'expenses',title:'账户费用',loss:fixed},cases:[]}
}
export function orderPlan(items,weights,p,scale,effects){
 const {amount,currency,net:a}=p
 const capital=amount-accountEntry(a,a.amount)
 let fees=amount-capital,invested=0
 const lines=[]
 for(const [i,x] of items.entries()){
  const target=capital*scale*weights[i]
  const o=sizeOrder(a,x,Math.min(target,amount-fees-invested),x.price,x.fx,p.cost)
  if(!o)continue
  const {value,quantity,entry}=o
  lines.push({x,quantity,value,fee:entry.total,entry,target,weight:value/amount,fx:x.ccy!==currency,shocks:effects(x,currency)})
  invested+=value;fees+=entry.total
 }
 const left=amount-invested-fees
 return {lines,fees,invested,cash:Math.abs(left)<1e-7?0:left,amount,currency}
}
const stressLegs=new WeakMap()
function stresses(a,l,days){
 let cache=stressLegs.get(a)
 if(!cache){cache=new Map();stressLegs.set(a,cache)}
 const key=[l.x.symbol,l.quantity,l.entry.total,days].join('|')
 if(!cache.has(key)){
  const legs=[...l.shocks,0].map((loss,i)=>{
   const fx=1-([1,4].includes(i)?l.shocks[1]:0)
   const move=(1-loss)/fx-1
   // A uniform weakening of all foreign currencies also changes the
   // account-currency value of the local tax unit.
   const exitHome=a.home/([1,4].includes(i)&&a.t.home!==a.currency?.9:1)
   return scenarioSpot(a,l.x,{value:l.value,quantity:l.quantity,entry:l.entry,days,move,fx,exitHome})
  })
  if(cache.size>=5500)cache.clear()
  cache.set(key,legs)
 }
 return cache.get(key)
}
export function stressCases(p,lines,shocks,market){
 const a=p.net,d=termDays(p)
 if(!lines.length)return [{key:'empty',title:'未买入',loss:0}]
 const legs=lines.map(l=>stresses(a,l,d))
 const run=i=>settleAccount(a,legs.map(v=>v[i]),a.amount,{days:d})
 const cases=shocks.map(([key,title],i)=>{
  const z=run(i)
  if(z.error)throw Error(z.error)
  return {key,title,loss:Math.max(0,-z.profit),tax:z.tax,costs:z.costs}
 })
 const flat=run(5)
 if(flat.error)throw Error(flat.error)
 // Extra risk guard: do not rely on a potential reduction in tax when
 // markets fall. Include the actual round-trip charges exactly once.
 const loss=Math.max(0,market.loss)+flat.costs+flat.tax
 cases.push({key:'past',title:'历史市值跌幅加往返税费',loss,costs:flat.costs,tax:flat.tax,flatLoss:Math.max(0,-flat.profit)})
 return cases
}
const dailyCache=new WeakMap()
export function netSeries(p,lines,market){
 // On an option portfolio the history chart isolates the remaining cash
 // and spot sleeve. The actual joint results are the matched scenarios.
 const {net:a,amount}=p,{dates}=market
 let cache=dailyCache.get(a)
 if(!cache){cache=new Map();dailyCache.set(a,cache)}
 const values=[],costs=[],taxes=[]
 const map=lines.map(l=>{
  const key=l.x.symbol+'|'+dates[0]
  if(!cache.has(key))cache.set(key,new Map())
  return cache.get(key)
 })
 let high=amount,top=0,low=0,loss=0,peak=0,rate=0
 for(const [i,d] of dates.entries()){
  const legs=lines.map((l,j)=>{
   const memo=map[j]
   if(!memo.has(d))memo.set(d,projectedMove(a,l.x,dates[0],d))
   return projectHolding(a,l,memo.get(d))
  })
  // Full account deposit is a single shared charge even when the
  // premium has been reserved outside the spot sleeve.
  const z=settleAccount(a,legs,a.amount,{days:d-dates[0]})
  if(z.error)return {error:z.error,dates}
  const v=amount+z.profit
  if(v>=high){high=v;top=i}
  if(high-v>loss){loss=high-v;peak=top;low=i}
  rate=Math.max(rate,1-v/high)
  values.push(v);taxes.push(z.tax);costs.push(z.costs)
 }
 const log=values.slice(1).map((v,i)=>v>0&&values[i]>0?Math.log(v/values[i]):0)
 const sigma=std(log)*Math.sqrt((dates.length-1)*365/(dates.at(-1)-dates[0]))
 return {dates,values,costs,taxes,loss,peak:day(dates[peak]),trough:day(dates[low]),rate,sigma,marketLoss:market.loss}
}
export function cachedScenarios(common,l){
 const k=[l.x.symbol,l.quantity,l.entry.total].join('|')
 const c=common.net
 if(c.legs.has(k))return c.legs.get(k)
 const a=c.account
 const paths=c.spot[l.x.symbol]
 if(!paths)return null
 const legs=paths.map(item=>projectHolding(a,l,item))
 if(c.legs.size>1700)c.legs.clear()
 c.legs.set(k,legs)
 return legs
}
export function netReplay(core,o,common,withRows=false){
 const c=common.net,a=c.account,n=common.dates.length
 const parts=core.lines.map(l=>cachedScenarios(common,l))
 if(o)parts.push(c.options.get(o))
 if(parts.some(v=>!v))return null
 const results=[],rows=[]
 for(let i=0;i<n;i++){
  const z=settleAccount(a,parts.map(u=>u[i]),a.amount,{days:common.days})
  if(z.error){c.errors.add(z.error);return null}
  if(withRows)rows.push({gross:z.gross,tax:z.tax,costs:z.costs,balance:z.balance,fees:z.fees,dividends:z.dividends||0,
    withheld:z.taxes?.withheld||0,prepaid:z.taxes?.prepaid||0,capital:z.taxes?.capital||0,dividend:z.taxes?.dividend||0})
  results.push(z.profit)
 }
 return withRows?rows:results
}
export function replaySummary(core,o,common){
 const records=netReplay(core,o,common,true)
 if(!records)return null
 const training=records.slice(0,common.train)
 const avg=k=>mean(training.map(r=>r[k]))
 const keys=Object.keys(training[0].fees)
 return {records,withheld:avg('withheld'),prepaid:avg('prepaid'),capital:avg('capital'),dividend:avg('dividend'),gross:avg('gross'),tax:avg('tax'),costs:avg('costs'),balance:avg('balance'),dividends:avg('dividends'),
  fees:Object.fromEntries(keys.map(k=>[k,mean(training.map(r=>r.fees[k]))]))}
}
export function spotScenarioAccount(a,lines,{days=1,change=()=>({})}={}){
 return settleAccount(a,lines.map(l=>scenarioSpot(a,l.x,{...l,days,move:0,fx:1,...change(l)})),a.amount,{days})
}
export function jointAt(plan,p,move){
 const a=p.net,o=plan.op,q=o.q,days=o.position.days
 const legs=plan.lines.map(l=>scenarioSpot(a,l.x,{...l,days,fx:1,start:o.position.start,move:l.x.symbol===o.position.x.symbol?move:0}))
 const option=optionLeg(o.position,expiryResult(q,q.S*(1+move),p.cost))
 const both=settleAccount(a,[...legs,option],p.amount,{days})
 const base=settleAccount(a,legs,p.amount,{days})
 if(both.error||base.error)throw Error(both.error||base.error)
 const add=both.profit-base.profit
 return {both,base,add,roi:add/o.cost,move,extraTax:both.tax-base.tax,extraFees:both.costs-base.costs,option}
}
export function annotateOption(plan,p){
 if(!plan.op||!p.net)return plan
 const o=plan.op,q=o.q,put=q.side==='put'
 const move=(put?-1:1)*Number(p.move)/100
 const example=jointAt(plan,p,move)
 const path=[-.2,-.1,-.05,0,.05,.1,.2].map(m=>{
  const v=jointAt(plan,p,m)
  return {move:m,profit:v.add,roi:v.roi,total:v.both.profit,balance:v.both.balance,tax:v.both.tax,costs:v.both.costs}
 })
 // Resolve break-even at the portfolio's actual quantity, including
 // loss offset restrictions and only incremental account-level charges.
 let lo=0,hi=put?q.K:Math.max(q.K*.1,2*o.cost/o.quantity/o.rate/q.size)
 const candidate=step=>jointAt(plan,p,Math.max(1e-10,(q.K+(put?-1:1)*step)/q.S)-1).add>=0
 if(!put)for(let k=0;k<12&&!candidate(hi);k++)hi*=2
 let even=null
 if(candidate(hi)){
  for(let i=0;i<43;i++){
   const v=(hi+lo)/2
   if(candidate(v))hi=v
   else lo=v
  }
  even=q.K+(put?-1:1)*hi
 }
 o.netPath=path;o.netExample=example.both
 o.profit=example.add;o.payout=o.cost+example.add;o.even=even
 o.scenario={...o.scenario,move,roi:example.roi}
 return plan
}
