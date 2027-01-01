// Generate every admissible debit. Nothing here chooses the best contract.
// A manual selection pins the ID, never the quantity, budget or score.
import {amountDigits,prices} from './base.js'
import {assess,quoteProblem,validBook,DAY} from './option-analysis.js'
import {isCoin,listedProblem,listedBook,modelReady,defaultListedExpiry} from './listed-analysis.js'
import {fxBetween} from './listed-position.js'
import {optionsAccess} from './investor.js'

import {optionAccount,optionPosition,accountEntry,overhead} from './cash-ledger.js'
export const eligibleContracts=(all,p,now=Date.now())=>all.filter(q=>
 (q.listed?listedBook(q,true)&&modelReady(q):validBook(q))&&q.expiry>now&&
 (p.underlier==='AUTO'?q.listed:q.asset===p.underlier)&&(p.optionSide==='both'||q.side===p.optionSide))
export const optionBudget=p=>Math.min(p.amount*Math.max(0,Math.min(5,p.budget))/100,p.limit)
export function lotsToTest(n){
 if(!Number.isSafeInteger(n)||n<1)return []
 if(n<=12)return Array.from({length:n},(_,i)=>i+1)
 return [...new Set([1,2,...Array.from({length:10},(_,i)=>Math.floor((i+1)*n/10))])].sort((a,b)=>a-b)
}
export function findOption(p,model,all,history,now=Date.now()){
 const choices=[],rejected={},auto=p.underlier==='AUTO',manual=!!p.optionId,round=v=>+v.toFixed(amountDigits(p.currency))
 const stats={seen:0,qualified:0,contracts:0,underliers:0,rejected}
 const skip=reason=>({choices,reason,stats})
 const reject=label=>{rejected[label]=(rejected[label]||0)+1}
 if(!p.kinds.includes('期权'))return skip('')
 const deny=optionsAccess(p)
 if(deny)return skip(deny)
 if(!(p.amount>0&&p.limit>0&&p.budget>0&&p.budget<=5))return skip('没有分给期权的亏损额度。')
 if(p.only&&!p.only.length)return skip('自选名单为空。')
 if(auto&&manual)return skip('手选合约需要明确标的。')
 const account=optionAccount(p.net)
 const cap=optionBudget(p),books=eligibleContracts(all,p,now)
 const preferred=auto?0:Number(p.optionExpiry)||books.find(q=>q.id===p.optionId)?.expiry||
   (isCoin(p.underlier)?Math.min(...books.map(q=>q.expiry)):defaultListedExpiry(books,now,p.term==='short'))
 const maxDays=auto&&p.term!=='short'&&[31,62,93].includes(+p.opWindow)?+p.opWindow:31
 const dated=books.filter(q=>auto?q.D>=Math.max(14,maxDays-30)&&q.D<=maxDays:q.expiry===preferred&&(!manual||p.optionId===q.id))
 if(!dated.length)return skip('当前范围没有有效的合约报价。可以换一个到期日或标的。')
 let min=Infinity
 const assets=new Set(),latest=new Map(),seen=new Set()
 const bucket=q=>[q.asset,q.expiry,q.side].join('/')
 for(const q of dated)latest.set(bucket(q),Math.max(latest.get(bucket(q))||0,q.timestamp))
 for(const q of dated.slice().sort((x,y)=>x.id<y.id?-1:x.id>y.id?1:0)){
  if(seen.has(q.id))continue
  seen.add(q.id)
  stats.seen++
  const ticker=q.listed?q.asset:q.asset+'-USD'
  let problem=optionsAccess({...p,underlier:q.asset})||
    (p.skip.includes(ticker)?'已排除关联标的':'')||(p.only&&!p.only.includes(ticker)?'标的不在自选中':'')||
    (p.term==='short'&&q.expiry-now>31*DAY?'到期日超过短期计划的 31 天':'')||
    (q.listed?listedProblem(q,now,!manual):quoteProblem(q,now))||
    (!manual&&latest.get(bucket(q))-q.timestamp>300000?'同组报价时间相差超过 5 分钟':'')
  if(problem){reject(problem);continue}
  const rate=fxBetween(model,q.ccy||'USD',p.currency)
  if(!(rate>0)){reject('缺少换汇价格');continue}
  const a=assess(q,history[q.asset],Number(p.move)/100,p.cost,now)
  // A protective put need not make money in one arbitrary target scenario.
  if(!manual&&!a.hist?.ready){reject('标的历史不足 12 段或记录过期');continue}
  const {scenario}=a
  const position=k=>optionPosition(account,q,scenario,+(q.min*k).toFixed(9),rate,{extra:p.cost})
  const first=account?position(1):null
  if(first?.error){reject(first.error);continue}
  const lotCost=first?first.cost+first.carry:q.min*scenario.cost*rate
  if(!(lotCost>0&&Number.isFinite(lotCost))){reject('成本无法核实');continue}
  stats.qualified++
  min=Math.min(min,lotCost)
  let lots=Math.floor(Math.min((cap+1e-9)/lotCost,((q.askSize??1)+1e-9)/q.min))
  if(account){
   // A fixed minimum is charged once per order, not once per contract.
   const fixed=accountEntry(account,p.amount)+overhead(account,Math.max(first.days,{short:31,mid:365,long:1095}[p.term]))+
    (account.fee.other+account.fee.withdraw)*account.scaleFee+p.amount*account.fee.withdrawRate/100
   const ceiling=Math.min(cap,p.limit-fixed,p.amount-fixed)
   let lo=0,hi=Math.floor(Math.min((ceiling+1e-9)/(first.value),((q.askSize??1)+1e-9)/q.min))+1
   while(hi-lo>1){
    const mid=Math.floor((lo+hi)/2),pos=position(mid)
    if(pos.cost+pos.carry<=ceiling+1e-8)lo=mid
    else hi=mid
   }
   lots=lo
  }
  const start=choices.length
  for(const k of lotsToTest(lots)){
   const quantity=+(q.min*k).toFixed(9),scale=quantity*rate
   const pos=account?position(k):null
   const cost=pos?pos.cost:round(scenario.cost*scale),value=pos?pos.value:round(scenario.premium*scale),fee=pos?pos.entry.total:round(cost-value)
   if(value<=0||fee<0||cost>cap+1e-8||quantity>(q.askSize??1)+1e-8)continue
   const payout=round(scenario.received*scale)
   const profit=q.listed?round(payout-cost):round(scenario.profit*scale)
   const note=manual&&q.listed&&listedProblem(q,now)?'这份合约不满足自动筛选的交易条件。':''
   choices.push({...a,value,fee,cost,quantity,payout,profit,rate,cap,weight:value/p.amount,extra:p.cost,manual,note,...(pos?{position:pos}:{})})
  }
  if(choices.length===start){reject('可用金额不够买入最小单位');continue}
  stats.contracts++
  assets.add(q.asset)
 }
 stats.underliers=assets.size
 if(choices.length)return {choices,stats,op:manual?choices.at(-1):undefined,days:auto?maxDays:Math.max(1,Math.round(choices[0].q.D))}
 if(min>cap&&Number.isFinite(min))return skip('期权最多可用 '+prices(cap,p.currency)+'，这组最少要用 '+prices(min,p.currency)+'。')
 const why=Object.entries(rejected).sort((a,b)=>b[1]-a[1])[0]?.[0]
 return skip((why||'没有符合交易条件的合约')+'。')
}
