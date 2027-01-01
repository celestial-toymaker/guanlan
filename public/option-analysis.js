import {listedBook,listedEntry,listedExpiry,listedEven,listedProblem,listedReplay} from './listed-analysis.js'
import {personalOption,cashOutcome,optionColumns,optionValues,optionAccount} from './option-net.js'
// Deribit BTC/ETH USD wealth convention: acquire the premium
// at the quoted index, convert the expiry proceeds at the delivery index.
export const DAY=86400000
export const QUOTE_LIFE=DAY
export const direction=q=>q.side==='put'?-1:1
export const sideName=q=>q.side==='put'?'看跌':'看涨'
export const spread=q=>2*(q.ask-q.bid)/(q.ask+q.bid)
export const quoteTime=t=>new Date(t).toISOString().slice(0,19).replace('T',' ')+' UTC'
export const contractLink=q=>'#options/'+encodeURIComponent(q.id)
export const rules='https://support.deribit.com/hc/en-us/articles/31424939096093-Inverse-Options'
export const feesPage='https://support.deribit.com/hc/en-us/articles/25944746248989-Fees'
export const restrictions='https://support.deribit.com/hc/en-us/articles/25944487427741-Restricted-Jurisdictions'
export function validBook(q){
 if(q?.listed)return listedBook(q)
 return q&&['BTC','ETH'].includes(q.asset)&&q.asset===q.settle&&['put','call'].includes(q.side)&&
  q.size===1&&[q.S,q.K,q.F,q.sigma,q.D,q.mark,q.bid,q.ask,q.min,q.expiry,q.timestamp,q.askSize,q.bidSize,q.openInterest].every(x=>Number.isFinite(x)&&x>0)&&
  Number.isFinite(q.r)&&Number.isFinite(q.taker)&&q.taker>=0&&q.taker<=.003&&
  q.bid<=q.ask&&Math.min(q.bidSize,q.askSize)>=q.min&&q.expiry>q.timestamp&&
  Math.abs((q.expiry-q.timestamp)/DAY-q.D)<1e-5&&Array.isArray(q.daily)
}
export function quoteProblem(q,now=Date.now()){
 if(q?.listed)return listedProblem(q,now)
 if(!validBook(q))return '缺少可核实的双边报价或合约条款'
 if(now>=q.expiry)return '已经到期'
 if(q.retained||now-q.timestamp>QUOTE_LIFE||q.timestamp>now+60000)return '报价已过期或更新未成功'
 if(spread(q)>.08)return '买卖差价超过中间价的 8%'
 return ''
}
export function entry(q,extra=0){
 if(q.listed)return listedEntry(q,extra)
 // Fees in coin, converted to dollars only after applying the premium cap.
 const premium=q.S*q.ask,fee=q.S*Math.min(q.taker,.125*q.ask),addon=premium*extra/100
 return {premium,fee,addon,cost:premium+fee+addon}
}
export function expiryResult(q,terminal,extra=0){
 if(q.listed)return listedExpiry(q,terminal,extra)
 if(!Number.isFinite(terminal)||terminal<=0)throw RangeError('到期结算价应大于零')
 const e=entry(q,extra)
 const gross=Math.max(0,direction(q)*(terminal-q.K))
 const delivery=q.period==='day'?0:Math.min(terminal*.00015,gross*.125)
 const received=gross-delivery,profit=received-e.cost
 return {...e,terminal,gross,delivery,received,coin:received/terminal,profit,roi:profit/e.cost,move:terminal/q.S-1}
}
export const outcome=(q,move,extra=0)=>expiryResult(q,q.S*(1+move),extra)
export function breakEven(q,extra=0){
 if(q.listed)return listedEven(q,extra)
 const e=entry(q,extra),put=direction(q)<0
 if(put&&e.cost>=q.K)return null
 // Compute the root in distance from the strike, including the fee-cap kink.
 let lo=0,hi=put?q.K:q.K+2*e.cost
 for(let i=0;i<70;i++){
  const step=(lo+hi)/2,terminal=q.K+direction(q)*step
  if(terminal<=0||expiryResult(q,terminal,extra).profit>=0)hi=step
  else lo=step
 }
 return q.K+direction(q)*hi
}
const med=values=>{
 const a=values.slice().sort((a,b)=>a-b),j=Math.floor(a.length/2)
 return a.length%2?a[j]:(a[j-1]+a[j])/2
}
export function replay(q,history,extra=0){
 if(q.listed)return listedReplay(q,history,extra)
 if(!history?.rows?.length||history.index!==q.asset.toLowerCase()+'_usd')return null
 const cutoff=Math.floor((q.timestamp-8*3600000)/DAY),length=Math.max(1,Math.round(q.D))
 const index=new Map(history.rows.filter(([d,v])=>Number.isInteger(d)&&d<=cutoff&&d>=cutoff-1825&&v>0&&Number.isFinite(v)))
 if(!index.size)return null
 const last=Math.max(...index.keys()),first=Math.min(...index.keys()),rows=[]
 // Align each pair to the same 08:00 UTC delivery and never reuse a return.
 for(let end=last;end-length>=first;end-=length){
  const start=end-length
  if(!index.has(start)||!index.has(end))continue
  const move=index.get(end)/index.get(start)-1
  const x=outcome(q,move,extra)
  rows.push({start,end,move,roi:x.roi,lost:x.gross===0,from:index.get(start),to:index.get(end)})
 }
 const n=rows.length
 if(!n)return null
 const mean=fn=>rows.reduce((sum,x)=>sum+fn(x),0)/n
 const max=rows.reduce((a,b)=>a.roi>b.roi?a:b)
 return {rows,n,length,first:rows.at(-1).start,last:rows[0].end,
  median:med(rows.map(r=>r.roi)),average:mean(x=>x.roi),loss:mean(x=>Math.max(0,-x.roi)),
  worst:Math.min(...rows.map(x=>x.roi)),best:max.roi,withoutBest:n>1?(mean(x=>x.roi)*n-max.roi)/(n-1):null,
  wins:rows.filter(r=>r.roi>0).length,zeros:rows.filter(r=>r.lost).length,
  ready:n>=12&&cutoff-last<=3,url:history.url}
}
export function quoteScores(q,scenario,hist){
 if(q.listed)return [
  {name:'过去表现',score:hist?.ready?100*hist.wins/hist.n:null},
  {name:'风险控制',score:hist?.ready?100*(1-hist.loss):null},
  {name:'未来投资价值',score:100*scenario.received/(scenario.received+scenario.cost)},
  {name:'交易便利性',score:validBook(q)?100/(1+spread(q)/.02):null}]
 const last=Math.floor(q.timestamp/DAY)
 const days=q.daily.slice(1).filter(([t],i)=>t>=last-90&&t<last&&q.daily[i][0]===t-1&&q.daily[i][1]>0)
 const prev=new Map(q.daily)
 const up=days.filter(([t,v])=>v>prev.get(t-1)).length
 const n=days.length
 return [{name:'过去表现',score:n>=10?100*up/n:null,n,up},
  {name:'风险控制',score:hist?.ready?100*(1-hist.loss):null},
  {name:'未来投资价值',score:100*scenario.received/(scenario.received+scenario.cost)},
  {name:'交易便利性',score:100/(1+spread(q)/.02)}]
}
export function resultAt(a,move){
 const raw=outcome(a.q,move,a.position?.extra||0)
 return cashOutcome(a.position,raw)
}
const memo=new WeakMap()
function replayOnce(q,history,extra){
 if(!history)return null
 let cache=memo.get(history)
 if(!cache){cache=new WeakMap();memo.set(history,cache)}
 let item=cache.get(q)
 if(!item||item.extra!==extra){item={extra,result:replay(q,history,extra)};cache.set(q,item)}
 return item.result
}
export function assess(q,history,magnitude,extra=0,now=Date.now(),account=null){
 let scenario=outcome(q,direction(q)*magnitude,extra)
 let hist=account?replayOnce(q,history,extra):replay(q,history,extra),even=null,position=null,overBudget=false
 if(account){
  const net=personalOption(account,q,hist,price=>expiryResult(q,price,extra),scenario,extra)
  if(net.error)return {q,scenario:null,hist:null,even:null,problem:net.error,netIssue:net.error,spread:spread(q),
   scores:quoteScores(q,{received:0,cost:1},null).map((s,i)=>i===3?s:{...s,score:null})}
  ;({position,scenario,hist,even,overBudget}=net)
 }else even=breakEven(q,extra)
 const problem=quoteProblem(q,now)||(overBudget?'最小一笔已超过账户本金':'')||(!hist?.ready?(q.listed?'标的历史不足 12 段或已过期':'结算记录不足 12 段或已过期'):'')||
  (even==null||scenario.profit<=0?'按这次涨跌幅不能盈利':'')
 const scores=quoteScores(q,scenario,hist)
 if(account){
  scores[0]={name:'过去表现',score:hist?.ready?100*hist.wins/hist.n:null}
  const received=Math.max(0,scenario.received)
  scores[2].score=100*received/(received+scenario.cost)
 }
 return {q,scenario,hist,even,problem,spread:spread(q),scores,...(account?{position,overBudget}:{})}
}
export function shortlist(quotes,history,base,magnitude,extra=0,now=Date.now(),account=null){
 const profile=optionAccount(account)
 const rows=quotes.filter(q=>validBook(q)&&q.asset===base.asset&&q.side===base.side&&q.expiry===base.expiry)
  .map(q=>assess(q,history,magnitude,extra,now,profile))
 const latest=Math.max(...rows.map(x=>x.q.timestamp))
 for(const item of rows)if(latest-item.q.timestamp>300000&&!item.problem)item.problem='与同组最新报价相差超过 5 分钟'
 // Avoid rewarding an extreme quoted return for a contract with very little
 // history in the money. No historical drift is extrapolated.
 const score=a=>a.scenario.roi/(1+a.scenario.roi)*(1-a.hist.loss)
 for(const a of rows)a.merit=a.problem?null:score(a)
 rows.sort((a,b)=>(b.merit??-1)-(a.merit??-1)||a.spread-b.spread||a.q.K-b.q.K)
 return {rows,pick:rows.find(a=>a.merit>0)||null}
}

// One calculation path for the live comparison, browser export and portable snapshot.
export function optionRows(books,history,now=Date.now(),account=null){
 account=optionAccount(account)
 const valid=books.filter(q=>!q.listed&&validBook(q))
 const rows=[['合约','方向','报价时间 UTC','到期时间 UTC','标的现价 USD','行权价 USD','卖价（标的币）','买价（标的币）','卖方数量','最小份数','买入交易费 USD','最小一笔总成本 USD','回本结算价 USD','假设标的涨跌%','到期结算价 USD','交割费 USD','到期收款 USD','净盈亏 USD','净收益率%（不年化）','标的不动时净收益率%','最多损失 USD','每段天数','历史段数','盈利段数','全损段数','历史试算中位数%','历史试算均值%','删去最好一段均值%','过去表现分','风险控制分','未来投资价值分','交易便利性分','组内比较值','同组优先','未入选或限制','报价来源','合约规格','指数结算记录']]
 if(account){
  rows[0]=rows[0].map(k=>k.replace('最小一笔总成本','最小一笔需准备').replace('到期收款','税后收款').replace('净盈亏','税后净盈亏').replace('净收益率','税后净收益率').replace('最多损失','到期无收款时损失'))
  rows[0].push(...optionColumns)
 }
 const number=v=>Number.isFinite(v)?+v.toFixed(8):''
 const pc=v=>Number.isFinite(v)?number(100*v):''
 const groups=new Map(valid.map(q=>[[q.asset,q.side,q.expiry].join('/'),q]))
 for(const q of groups.values())for(const target of [.05,.10,.20]){
  const {rows:choices,pick}=shortlist(valid,history[q.asset],q,target,0,now,account)
  for(const a of choices){
   const {q:v,scenario,hist:h,even}=a,m=v.min,s=scenario||{...entry(v),cost:null,move:target*direction(v),terminal:v.S*(1+target*direction(v))}
   rows.push([v.id,sideName(v),quoteTime(v.timestamp),quoteTime(v.expiry),v.S,v.K,v.ask,v.bid,v.askSize,m,number(m*s.fee),scenario?number(m*s.cost):'',number(even),pc(s.move),number(s.terminal),number(m*s.delivery),number(m*s.received),number(m*s.profit),pc(s.roi),scenario?pc(resultAt(a,0).roi):'',scenario?number(m*s.cost):'',h?.length,h?.n,h?.wins,h?.zeros,pc(h?.median),pc(h?.average),pc(h?.withoutBest),...a.scores.map(x=>number(x.score)),number(a.merit),pick===a?'是':'否',a.problem||(!a.merit?'历史样本未留住本金':pick===a?'':'组内有更合适的合约'),v.url,v.spec,h?.url,...(account?optionValues(a):[])])
  }
 }
 return rows
}
