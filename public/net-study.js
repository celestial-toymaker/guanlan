// Apply today's account restrictions to the portfolios actually selected at
// each historical signal. An unavailable position stays in cash, never replaced
// by a security chosen with knowledge of the subsequent period.
import {accountEntry,spotLeg,settleAccount,toDay,cashReturn} from './cash-ledger.js'

export const netMethods=['新规则前十','旧规则前十','全榜平分','全球股票 VT','更看重少跌','最高分组','第二组','第三组','第四组','最低分组','加入年报前','加入年报后']
export function netPeriod(a,assets,from,to,symbols,withRisk=false){
 if(!symbols?.length)return null
 const {amount}=a,available=amount-accountEntry(a,amount),budget=available/symbols.length
 const skipped=[],legs=[]
 for(const s of symbols){
  const x=assets[s]
  const leg=x&&spotLeg(a,x,from,to,budget,{next:true})
  if(!leg||leg.error)skipped.push({s,reason:leg?.error||'无交易记录'})
  else legs.push(leg)
 }
 if(!legs.length)return {skipped,error:skipped[0]?.reason||'没有可交易的项目'}
 const final=settleAccount(a,legs,amount,{days:to-from})
 if(final.error)return {skipped,error:final.error}
 let high=amount,dd=0
 if(withRisk){
  for(let d=from+7;d<to;d+=7){
   const then=legs.filter(l=>l.start<=d).map(l=>spotLeg(a,l.x,l.start,d,amount,{quantity:l.quantity}))
   if(!then.length)continue
   const r=settleAccount(a,then,amount,{days:d-from})
   if(r.error){dd=null;break}
   high=Math.max(high,r.balance)
   dd=Math.min(dd,r.balance/high-1)
  }
  if(dd!==null)dd=Math.min(dd,final.balance/high-1)*100
 }
 return {skipped,n:legs.length,ratio:final.invested/amount,gross:final.gross,costs:final.costs,tax:final.tax,profit:final.profit,
  balance:final.balance,ret:100*final.roi,dd:withRisk?dd:null,names:legs.map(l=>l.x.symbol)}
}
export function netStudy(a,assets,study){
 const {symbols,baskets}=a.tape
 const points=study.points.map(p=>{
  const b=baskets[a.currency]?.[[study.term,study.period,p.signal].join('/')]
  if(!b||b.order.length!==p.n||b.order.slice(0,10).some((i,j)=>symbols[i]!==p.picks[j]))throw Error('当期名单和榜单日期不一致，请更新数据')
  const order=b.order.map(i=>symbols[i]),n=order.length
  const groups=Array.from({length:5},(_,i)=>order.slice(Math.floor(n/5)*i+Math.min(i,n%5),Math.floor(n/5)*(i+1)+Math.min(i+1,n%5)))
  const lists=[p.picks,p.oldPicks,order,['VT'],b.defensive.map(i=>symbols[i]),...groups,p.filing?.other,p.filing?.codes]
  const from=toDay(p.signal),to=toDay(p.until),interest=cashReturn(a,p.cash/100)
  return {from:p.signal,to:p.until,market:p.returns[3],interest:interest==null?null:100*interest,
   filing:p.filing?.source,methods:lists.map((ls,i)=>netPeriod(a,assets,from,to,ls,i<2))}
 })
 const pairs=points.filter(p=>[0,1].every(i=>Number.isFinite(p.methods[i]?.ret)))
 const avg=(arr,fn)=>arr.length?arr.reduce((s,x)=>s+fn(x),0)/arr.length:null
 const stats=netMethods.map((name,i)=>{
  const good=(i<2?pairs:points).map(p=>p.methods[i]).filter(v=>Number.isFinite(v?.ret))
  return {name,n:good.length,ret:avg(good,x=>x.ret),costs:avg(good,x=>x.costs),tax:avg(good,x=>x.tax),
   dd:avg(good.filter(x=>x.dd!=null),x=>x.dd),ratio:avg(good,x=>x.ratio),skipped:good.reduce((s,x)=>s+x.skipped.length,0)}
 })
 const spread=avg(pairs,p=>p.methods[0].profit-p.methods[1].profit)
 const beats=pairs.filter(p=>p.methods[0].ret>p.methods[1].ret).length
 return {points,stats,spread,beats,n:pairs.length,currency:a.currency,period:study.period,amount:a.amount,interest:avg(points.filter(p=>p.interest!=null),p=>p.interest)}
}
