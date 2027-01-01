// All personal inputs stay in this module and the browser. No network I/O.
import {TERM,compareParts,amountDigits,fmt,pct,day,dateNum,lookup,minus,prices,std,clamp,CUR} from './base.js'
import {covariance,riskWeights,portfolioImpact} from './risk-model.js'
import {stressCases,uninvested,orderPlan,netSeries} from './portfolio-net.js'
import {sizeOrder,accountEntry} from './cash-ledger.js'
export const CAP={stock:.1,fund:.4,crypto:.05,commodity:.15}
// Exact clique partition. At most 8 holdings, so enumeration stays inexpensive.
export function chartGroups(items,matrix){
 const sorted=items.slice().sort((x,y)=>x.symbol.localeCompare(y.symbol))
 const assoc=(x,y)=>{
  const r=compareParts(x,y,matrix).corr
  return Number.isFinite(r)&&Math.abs(r)<=1&&Math.abs(r)>.5?Math.abs(r):0
 }
 let best=null,affinity=-1
 const parts=[]
 function visit(i,score){
  if(best&&parts.length>best.length)return
  if(i===sorted.length){
   if(!best||parts.length<best.length||score>affinity+1e-10){
    best=parts.map(a=>a.slice());affinity=score
   }
   return
  }
  const x=sorted[i]
  for(const group of parts){
   const edges=group.map(y=>assoc(x,y))
   if(!edges.every(v=>v>0))continue
   group.push(x);visit(i+1,score+edges.reduce((s,v)=>s+v,0));group.pop()
  }
  parts.push([x]);visit(i+1,score);parts.pop()
 }
 visit(0,0)
 return best||[]
}
export function cap(x){
 return x.market==='CR'?CAP.crypto:!x.fund?CAP.stock:x.category==='商品'?CAP.commodity:CAP.fund
}
const isStock=x=>!x.fund&&x.market!=='CR'
const minTrade=(x,data)=>Math.max(x.price*x.lot,x.minUSD*(data.method.fx[data.currency]?.value||1))
const assetClass=x=>x.symbol==='0823.HK'?'房地产':x.category
function group(x){return isStock(x)?assetClass(x)+' · '+x.sector:assetClass(x)}
export function selectAssets(data,matrix,input){
 const {term,amount,markets,skip=[],only=null}=input,fee=(input.cost||0)/100
 const order=x=>input.priority?.[x.symbol]??x.stats[term]?.rank??999
 const sorted=data.assets.slice().sort((a,b)=>order(a)-order(b)||(a.symbol<b.symbol?-1:a.symbol>b.symbol?1:0))
 const eligible=[],removed=[],selected=[]
 for(const x of sorted){
  const y=x.stats[term]
  let why=''
  if(skip.includes(x.symbol))why='已手动排除'
  else if(x.symbol===input.replace)why='在这组替换方案中，换成下一项后，整个账户的比较结果更好'
  else if(only&&!only.includes(x.symbol))why='不在本次自选范围内'
  else if(input.kinds&&!input.kinds.includes(assetClass(x)))why='未选择这类资产'
  else if(!markets.includes(x.market))why='不在可买市场内'
  else if(!y?.rank||x.issue||!(y.vol>0)||!x.pairReady||!Number.isFinite(x.price))why='缺少有效行情或两年共同记录'
  else if(!(x.lot>0))why='交易单位未核实'
  else if(input.net&&input.netExclude?.[x.symbol])why=input.netExclude[x.symbol]
  else if(input.net&&!sizeOrder(input.net,x,(amount-accountEntry(input.net,amount))*cap(x),x.price,x.fx,input.cost))why='扣掉费用后，最小交易单位超过单项上限'
  else if(minTrade(x,data)*(1+fee)>amount*cap(x))why='买入最小单位会超过单项上限'
  else if(x.fund&&x.fee==null)why='费用未核实'
  else if(!only&&y.lagging)why='两个区间都没跑赢利息，多数买入时间也没跑赢'
  else if(!only&&y.support<75)why='已有资料覆盖的分值不足四分之三'
  else if(y.score<45&&!only)why='综合分不足 45'
  if(why)removed.push({x,why})
  else eligible.push(x)
 }
 // First round takes at most one from each group. No new correlated alias is counted as diversification.
 const buckets=['股票基金','债券','股票','商品','房地产','加密资产']
 const seen=new Set(),reasons=new Map()
 function attempt(x){
  if(seen.has(x.symbol))return false
  seen.add(x.symbol)
  let why=''
  for(const other of selected){
   const {corr,common}=compareParts(x,other,matrix)
   if(x.family===other.family){why='与 '+other.symbol+' 的主要投资方向相同';break}
   if(x.market==='CR'&&other.market==='CR'){why='加密资产只保留一项';break}
   if(isStock(x)&&isStock(other)&&x.sector===other.sector){why='与 '+other.symbol+' 属于同一行业';break}
   if(common>=(x.fund&&other.fund?25:4)){why='与 '+other.symbol+' 已知持仓重合 '+pct(common,1,false);break}
   if(corr<-1){why='与 '+other.symbol+' 缺少足够的共同交易记录';break}
   if(corr>=.8){why='与 '+other.symbol+' 经常同涨同跌，周回报相关系数 '+fmt(corr,2);break}
  }
  if(!why&&selected.filter(y=>assetClass(y)===assetClass(x)).length>=2)why='同一类别已选两项'
  if(!why&&selected.length>=8)why='已选出八个较合适的候选'
  if(why){reasons.set(x.symbol,why);return false}
  selected.push(x);return true
 }
 for(const category of buckets)eligible.filter(x=>assetClass(x)===category).some(attempt)
 for(const x of eligible)attempt(x)
 for(const x of eligible)if(reasons.has(x.symbol))removed.push({x,why:reasons.get(x.symbol)})
 removed.sort((a,b)=>(a.x.stats[term]?.rank||999)-(b.x.stats[term]?.rank||999))
 const model=covariance(selected,term,matrix.weeks)
 return {selected,removed,model}
}
export function proportions(items,term,budgets=null){
 const raw=budgets||items.map(x=>1/x.stats[term].vol),p=raw.map(()=>0)
 let remain=1,live=items.map((_,i)=>i)
 while(live.length&&remain>1e-12){
  const sum=live.reduce((a,i)=>a+raw[i],0)
  const high=live.filter(i=>remain*raw[i]/sum>cap(items[i]))
  if(!high.length){live.forEach(i=>p[i]=remain*raw[i]/sum);break}
  high.forEach(i=>{p[i]=cap(items[i]);remain-=p[i]})
  live=live.filter(i=>!high.includes(i))
 }
 return p
}
const shocks=[
 ['equity','股市下跌 25%'],['currency','外币贬值 10%'],['rate','利率上升（比如从 3% 到 4%）'],['other','商品跌 20%，加密资产跌 50%'],['joint','以上情况同时发生']
]
export function effects(x,currency){
 const drop=['股票','股票基金','房地产'].includes(x.category)?.25:0
 const fx=x.ccy===currency?0:.1,rate=(x.duration||0)/100
 const other=x.category==='商品'?.2:x.market==='CR'?.50:0
 return [drop,fx,rate,other,1-(1-drop)*(1-fx)*(1-rate)*(1-other)]
}
function composition(items,weights,data,input,scale){
 if(input.net)return orderPlan(items,weights,input,scale,effects)
 const {amount,currency}=input,bps=(input.cost||0)/100
 const unit=10**amountDigits(currency),money=n=>Math.round(n*unit)/unit
 let spend=0,fees=0,lines=[]
 for(let j=0;j<items.length;j++){
  const x=items[j],target=amount*weights[j]*scale/(1+bps),perLot=x.lot*x.price
  let lots=Math.floor((target+1e-10)/perLot)
  if(!Number.isSafeInteger(lots))lots=Math.floor(target/x.price/x.lot)
  let value=money(lots*perLot),fee=money(value*bps)
  if(value+fee>amount-spend-fees+1e-7){
   const room=Math.max(0,amount-spend-fees-1.1/unit)
   lots=Math.floor(room/(perLot*(1+bps)));value=money(lots*perLot);fee=money(value*bps)
  }
  if(!(lots>0&&value>0&&value>=minTrade(x,data)-.5/unit))continue
  if(value>cap(x)*amount+1e-7){lots--;value=money(lots*perLot);fee=money(value*bps)}
  if(lots<1||value<=0||value<minTrade(x,data)-.5/unit)continue
  const quantity=+(x.lot*lots).toFixed(9)
  lines.push({x,value,quantity,fee,weight:value/amount,target,fx:x.ccy!==currency,shocks:effects(x,currency)})
  spend=money(spend+value);fees=money(fees+fee)
 }
 return {lines,fees,invested:spend,cash:money(amount-spend-fees),amount,currency}
}
// Reuse the calendar and relative prices, never an account value or risk result.
const calendars=new WeakMap()
function commonCloses(lines,details,data,profile){
 const date=dateNum(data.asOf),start=minus(date,TERM[profile.term][5])
 const sets=lines.map(l=>details[l.x.symbol])
 if(sets.some(d=>!d?.dates.length||d.dates[0]>start))throw Error('组合缺少完整的计算区间')
 let cache=calendars.get(details)
 if(!cache){cache=new Map();calendars.set(details,cache)}
 const key=[date,start,...lines.map(l=>l.x.symbol)].join('|')
 if(cache.has(key)&&sets.every((s,i)=>s===cache.get(key).sets[i]))return cache.get(key)
 // Only dates on which every component has a quote are used. No artificial zero returns.
 const indexed=sets.map(d=>new Map(d.dates.map((day,i)=>[day,d.values[i]])))
 const dates=sets[0].dates.filter(t=>t<=date&&indexed.every(m=>m.has(t)))
 const first=dates.findIndex(t=>t>start)
 if(first<1||dates.length-first<40||start-dates[first-1]>14||date-dates.at(-1)>14)throw Error('共同交易日不足')
 dates.splice(0,first-1)
 const bases=indexed.map(m=>m.get(dates[0]))
 const arr=indexed.map((m,i)=>Float64Array.from(dates,t=>m.get(t)/bases[i]))
 const view={sets,arr,dates}
 cache.set(key,view)
 return view
}
function historical(lines,details,data,profile,cash,trial){
 if(!lines.length)return {loss:0,dates:[],values:[],sigma:0,peak:null,trough:null,rate:0}
 const {dates,arr}=commonCloses(lines,details,data,profile)
 const values=new Float64Array(dates.length).fill(cash)
 for(let j=0;j<lines.length;j++){
  const k=lines[j].value,t=arr[j]
  for(let i=0;i<t.length;i++)values[i]+=k*t[i]
 }
 let high=0,loss=profile.amount-values[0],peak=0,trough=0,rate=0
 for(let i=0;i<values.length;i++){
  if(values[i]>values[high])high=i
  // Include entry costs as a deduction at the start, never charge them twice.
  const startValue=Math.max(values[high],profile.amount)
  if(startValue-values[i]>loss){loss=startValue-values[i];peak=values[high]>profile.amount?high:0;trough=i}
  rate=Math.max(rate,1-values[i]/startValue)
 }
 if(trial)return {loss:Math.max(0,loss)}
 const log=values.slice(1).map((v,i)=>Math.log(v/values[i]))
 return {loss:Math.max(0,loss),dates,values:Array.from(values),peak:day(dates[peak]),trough:day(dates[trough]),rate,sigma:std(log)*Math.sqrt((dates.length-1)*365/(dates.at(-1)-dates[0]))}
}
function evaluate(positions,data,input,details){
 const {lines,fees,cash}=positions
 const series=historical(lines,details,data,input,cash+(input.net?fees:0),input.trial)
 if(input.net){
  const cases=stressCases(input,lines,shocks,series)
  const worst=cases.reduce((a,v)=>v.loss>a.loss?v:a)
  return {...positions,cases,worst,series}
 }
 const cases=shocks.map(([key,title],i)=>({key,title,loss:fees+lines.reduce((a,l)=>a+l.shocks[i]*l.value,0)}))
 cases.push({key:'past',title:'过去跌得最多的一段',loss:series.loss})
 const worst=cases.reduce((a,v)=>v.loss>a.loss?v:a)
 return {...positions,cases,worst,series}
}
export function percentages(values){
 const sum=values.reduce((a,b)=>a+b,0)
 if(!(sum>0))return values.map(()=>0)
 const raw=values.map(x=>10000*x/sum),ints=raw.map(Math.floor)
 let left=10000-ints.reduce((a,b)=>a+b,0)
 const order=ints.map((v,i)=>i).sort((a,b)=>(raw[b]-ints[b])-(raw[a]-ints[a]))
 for(let i=0;i<left;i++)ints[order[i]]++
 return ints.map(v=>v/100)
}
export function makePlan(data,choice,input,details){
 const {selected,removed}=choice,{amount,limit,currency}=input
 const empty=(note,before=null)=>({note,amount,cash:amount,currency,lines:[],fees:0,invested:0,removed,selected,before,...uninvested(input)})
 if(!Number.isFinite(amount)||amount<=0||!Number.isFinite(limit)||limit<0||limit>amount||currency!==data.currency)throw Error('金额、币种或亏损范围不正确')
 if(limit===0)return empty('你填的可接受亏损是零，所有资金都先留作现金。')
 if(selected.length<2&&!input.kinds)return empty('按所选市场和单项上限，找不到两项可以分散持有的投资。')
 if(!selected.length)return empty('没有符合市场、类别、价格和风险条件的投资，先保留现金。')
 const budgets=choice.budgets??(choice.model&&riskWeights(choice.model.matrix))
 const weights=proportions(selected,input.term,budgets)
 const calculate=scale=>evaluate(composition(selected,weights,data,input,scale),data,input,details)
 let before,plan
 try{before=plan=calculate(1)}catch(err){return empty(err.message+'，本次不分配资金。')}
 let scale=1
 for(let n=0;plan.worst.loss>limit+1e-8&&n<24;n++){
  scale*=Math.min(.99999,limit/plan.worst.loss)
  plan=calculate(scale)
 }
 // Discrete lots can leave the risk estimate just above the budget over a
 // wide interval of scales. Bracket a smaller, actually tested allocation.
 if(plan.worst.loss>limit+1e-8||plan.cash<0){
  let lo=0,hi=scale
  plan=calculate(0)
  for(let i=0;i<32;i++){
   const mid=(lo+hi)/2,attempt=calculate(mid)
   if(attempt.worst.loss<=limit+1e-8&&attempt.cash>=0){plan=attempt;lo=mid}
   else hi=mid
  }
  scale=lo
 }
 const allowSingle=input.kinds&&(input.kinds.filter(k=>k!=='期权').length===1||input.optionReserved)
 if(plan.worst.loss>limit+1e-8||plan.cash<0||!plan.lines.length||(!allowSingle&&new Set(plan.lines.map(l=>group(l.x))).size<2)){
  return empty('按可接受的亏损减少投入并按交易单位向下取整后，剩下的资金不足以分散到两个方向。',before)
 }
 if(input.trial)return plan
 if(input.net)plan.series=netSeries(input,plan.lines,plan.series)
 const extra=selected.filter(x=>!plan.lines.some(l=>l.x===x)).map(x=>({x,why:'调整金额后买不到最小交易单位'}))
 const portions=percentages([...plan.lines.map(x=>x.value),plan.cash,plan.fees])
 plan.lines.forEach((v,i)=>v.portion=portions[i])
 const impact=portfolioImpact(choice.model,selected,plan.lines)
 return {...plan,impact,budgeted:!!budgets,method:choice.method,scale,before,removed:[...extra,...removed],selected,cashPortion:portions.at(-2),costPortion:portions.at(-1),single:plan.lines.length===1}
}
export function adjustment(plan,profile){
 const f=n=>fmt(n,amountDigits(profile.currency))+' '+CUR[profile.currency]
 if(!plan.before)return plan.note
 const first=plan.before.worst,over=first.loss-profile.limit
 const describe=(a,positions)=>{
  if(a.key==='past')return profile.net?'重现历史市值跌幅，再付往返税费':'再遇上过去跌得最多的那一段'
  if(a.key!=='joint')return a.title
  const words=['股票和房地产跌 25%','外币贬值 10%','利率上升（比如从 3% 到 4%）','商品跌 20%','加密资产跌 50%']
  const yes=[0,1,2].map(i=>positions.lines.some(l=>l.shocks[i]>0))
  yes.push(positions.lines.some(l=>l.x.category==='商品'),positions.lines.some(l=>l.x.market==='CR'))
  const list=words.filter((v,i)=>yes[i])
  return (list.length>1?'这几件事赶在一起，':'')+list.join('、')
 }
 const text=over>0?`按原来的买法，如果${describe(first,plan.before)}，估计会亏 ${f(first.loss)}，超过了你能接受的 ${f(profile.limit)}。`:''
 if(plan.note)return text+plan.note
 const now=`${over>0?'少买一些后，':''}用 ${f(plan.invested)}买入，${plan.fees?'另付 '+f(plan.fees)+'费用，':''}留下 ${f(plan.cash)}现金。`
 const same=over>0&&first.key===plan.worst.key&&describe(first,plan.before)===describe(plan.worst,plan)
 return text+now+(same?'再遇到同样的情况':'如果'+describe(plan.worst,plan))+'，估计会亏 '+f(plan.worst.loss)+'。这是试算里亏得最多的一种情况。真遇到大跌，亏的钱可能超过你能接受的金额。'
}
