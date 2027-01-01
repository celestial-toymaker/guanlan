// Quoted prices are per share / coin in listing currency. A personal outcome
// is a whole-ticket ledger in account currency, converted back to a per-contract
// equivalent only for tables whose headings use the listing currency.
import {optionPosition,optionSettlement,optionAccount,accountChange} from './cash-ledger.js'
export {optionAccount}

export function cashOutcome(p,raw,fx){
 if(!p)return raw
 const cash=optionSettlement(p,raw,fx)
 if(cash.error)return {error:cash.error,move:raw.move,terminal:raw.terminal,roi:null}
 const norm=p.quantity*p.rate
 return {...raw,cash,profit:cash.profit/norm,cost:cash.amount/norm,received:cash.balance/norm,roi:cash.roi}
}

function rerunHistory(p,h,run){
 if(!h)return null
 const rows=[]
 for(const r of h.rows){
  const rates=accountChange(p.a,r.start,r.end,p.x.ccy)
  if(!rates)continue
  const v=run(r.move,rates)
  if(!Number.isFinite(v.roi))continue
  rows.push({...r,roi:v.roi,lost:v.cash.balance<=1e-8,fx:rates.fx,
   costs:v.cash.costs,tax:v.cash.tax,balance:v.cash.balance})
 }
 if(!rows.length)return null
 const n=rows.length,seq=rows.map(x=>x.roi).sort((a,b)=>a-b)
 const total=seq.reduce((s,v)=>s+v,0),k=Math.max(1,Math.ceil(.1*n))
 return {...h,rows,n,first:rows.at(-1).start,last:rows[0].end,skipped:h.rows.length-n,
  ready:h.ready&&n>=12&&rows[0].end===h.last,median:(seq[Math.floor((n-1)/2)]+seq[Math.floor(n/2)])/2,
  average:total/n,tail:seq.slice(0,k).reduce((s,v)=>s+v,0)/k,
  loss:seq.reduce((s,v)=>s+Math.min(1,Math.max(0,-v)),0)/n,
  worst:seq[0],best:seq.at(-1),withoutBest:n>1?(total-seq.at(-1))/(n-1):null,
  wins:seq.filter(v=>v>0).length,zeros:rows.filter(v=>v.lost).length}
}

function breakAfter(p,rawAt){
 const {q}=p,put=q.side==='put',sign=put?-1:1
 const profitable=step=>{
  const price=Math.max(q.K*1e-10,q.K+sign*step)
  return cashOutcome(p,rawAt(price)).profit>=-1e-10
 }
 let lo=0,hi=put?q.K:Math.max(q.S*.04,2*p.standalone/p.quantity/p.rate/q.size)
 if(!put)for(let i=0;i<16&&!profitable(hi);i++)hi*=2
 if(!profitable(hi))return null
 for(let i=0;i<45;i++){
  const mid=(lo+hi)/2
  if(profitable(mid))hi=mid
  else lo=mid
 }
 return q.K+sign*hi
}
const cache=new WeakMap()
export function personalOption(account,q,h,rawAt,raw,extra){
 const a=optionAccount(account)
 let rows=cache.get(a)
 if(!rows){rows=new WeakMap();cache.set(a,rows)}
 let item=rows.get(q)
 if(!item||item.extra!==extra||item.source!==h){
  const position=optionPosition(a,q,raw,q.min,null,{extra})
  if(position.error)return {error:position.error}
  const run=(m,rates)=>cashOutcome(position,rawAt(q.S*(1+m)),rates)
  const hist=rerunHistory(position,h,run),even=breakAfter(position,rawAt)
  position.extra=extra
  item={position,hist,even,extra,source:h}
  rows.set(q,item)
 }
 const scenario=cashOutcome(item.position,raw)
 if(scenario.error)return {error:scenario.error}
 return {position:item.position,hist:item.hist,even:item.even,scenario,
  overBudget:item.position.standalone>a.amount+1e-6}
}
export const optionColumns=['账户币种','数量','买入价款','开仓费用含换汇','入金费用','持有费用含固定费与利息','到期费用含交收和换汇','出金费用','其他费用','过程费用合计','税款','税后可取','税后净盈亏','税后净回报%','税后试算说明']
export function optionValues(a){
 const z=a?.scenario?.cash
 if(!z)return [...Array(optionColumns.length-1).fill(''),a?.netIssue||a?.problem||'没有卖方报价']
 return [z.currency,z.legs[0].quantity,z.invested,z.opening,z.entry,z.fees.custody+z.fees.interest,z.legs[0].exit.total,
  z.fees.withdrawal,z.fees.other,z.costs,z.tax,z.balance,z.profit,100*z.roi,a.overBudget?'超过账户本金':'按最小交易数量，目标情景固定汇率，历史段按当时汇率变化']
}
