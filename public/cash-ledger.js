// The investor's cash account. All layer boundaries use currency amounts,
// except where an input is explicitly a percent, a native charge or an FX rate.
import {currencyOf,filled,scale,taxProfile} from './tax-rules.js'
import {assessTax,treatment} from './tax-math.js'

const DAY=86400000
export const toDay=s=>typeof s==='number'?s:Math.floor(Date.parse(s)/DAY)
const fromDay=d=>new Date(d*DAY).toISOString().slice(0,10)
export function lastAt(days,d){
 let lo=0,hi=days.length
 while(lo<hi){
  const mid=(lo+hi)>>>1
  if(days[mid]>d)hi=mid
  else lo=mid+1
 }
 return lo-1
}
const fxMemo=new WeakMap()
export function fixing(tape,ccy,date){
 if(ccy==='USD')return 1
 if(!tape?.fx?.[ccy])return NaN
 let cache=fxMemo.get(tape)
 if(!cache){cache=Object.create(null);fxMemo.set(tape,cache)}
 const day=Math.min(date,toDay(tape.asOf)),v=cache[ccy]||(cache[ccy]=[])
 if(v[day]!==undefined)return v[day]
 const {dates,values}=tape.fx[ccy],i=lastAt(dates,day)
 return v[day]=i>=0&&day-dates[i]<=(ccy==='TWD'?14:7)&&values[i]>0?values[i]:NaN
}
export function exchange(tape,from,to,date){
 return from===to?1:fixing(tape,to,date)/fixing(tape,from,date)
}
export function cashContext(profile,tape,currency=profile.currency){
 const t=taxProfile(profile),day=toDay(tape.asOf)
 const scaleFee=exchange(tape,t.currency,currency,day)
 if(!(scaleFee>0&&Number.isFinite(scaleFee)))throw RangeError('本金换算汇率暂缺')
 const amount=t.amount*scaleFee
 const home=exchange(tape,currency,t.home,day)
 if(!(home>0&&Number.isFinite(home)))throw RangeError('计税币种的汇率暂缺，请更新数据或使用账单税率')
 return {t,tape,day,currency,scaleFee,home,amount,fee:t.fees}
}
export const accountEntry=(ctx,amount)=>ctx.scaleFee*(ctx.fee.deposit+ctx.fee.intermediary)+amount*ctx.fee.depositRate/100
// Bill each started period from the purchase anniversary. A short month
// ends on its last day when the original day of the month does not exist.
export function billingMonths(start,days){
 if(!(days>0))return 0
 if(days<=28)return 1
 const a=new Date(start*DAY),b=new Date((start+days)*DAY)
 const year=b.getUTCFullYear(),month=b.getUTCMonth()
 const count=(year-a.getUTCFullYear())*12+month-a.getUTCMonth()
 const anniversary=Math.min(a.getUTCDate(),new Date(Date.UTC(year,month+1,0)).getUTCDate())
 return count+Number(b.getUTCDate()>anniversary)
}
export const overhead=(ctx,days,start=ctx.day)=>ctx.scaleFee*((ctx.fee.monthly?ctx.fee.monthly*billingMonths(start,days):0)+ctx.fee.annualFixed*days/365)
const cap=(v,min,max)=>Math.min(max>0?max:Infinity,Math.max(min,v))
const penny=v=>Math.round(v*100+1e-9)/100
const upCent=v=>Math.ceil(v*100-1e-9)/100
export function tradingLevy(f,x,side,native,qty,order){
 if(!(native>0))return 0
 const manual=side==='buy'?order.stampBuy:order.stampSell
 if(filled(manual))return native*manual/100
 if(x.market==='HK'){
  const stamp=x.fund?0:Math.ceil(native/1000-1e-9)
  return stamp+penny(native*.000027)+penny(native*.0000015)+penny(native*.0000565)+(f.hkClearing?penny(native*.000042):0)
 }
 if(side==='buy')return 0
 if(x.market==='KR'&&!x.fund)return Math.floor(native*.0005+1e-8)+Math.floor(native*.0015+1e-8)
 if(x.market==='US'){
  const sec=f.sec?upCent(native*20.60/1e6):0
  const taf=f.taf&&native>=qty*.000195?upCent(Math.min(9.79,qty*.000195)):0
  return sec+taf
 }
 return 0
}
function conversion(ctx,amount,ccy,leg){
 const f=ctx.fee
 if(!f.chargeFX||ccy===ctx.currency||!(amount>0))return 0
 return ctx.scaleFee*f.fxFixed+Math.max(f.fxMin*ctx.scaleFee,amount*f[leg]/100)
}
// "rate" converts a listing currency unit into account currency. Exchange
// costs on options come from the quote's actual terms, never from a stock tariff.
export function dealing(ctx,x,side,value,quantity,rate,{option=false,exchangeFee=0,extra=0,convert=true,quoted=option}={}){
 const buy=side==='buy',f=ctx.fee,ccy=x.ccy||currencyOf(x.market)
 const schedule=f.orders[x.market+(option?'O':'')]
 const override=ctx.t.overrides[x.symbol]||{}
 const manual=override[option?(buy?'optionBuy':'optionSell'):(buy?'buyCharge':'sellCharge')]
 const native=value/rate
 const supplied=filled(manual)
 const commission=supplied?manual*rate:rate*cap(native*schedule[side]/100+quantity*schedule.per,schedule.min,schedule.cap)
 const platform=rate*schedule.fixed+(buy?schedule.buyOther:schedule.sellOther)*value/100
 const statutory=supplied?0:option?exchangeFee:rate*tradingLevy(f,x,side,native,quantity,schedule)
 const clearing=supplied?0:quantity*rate*scale(schedule.clearing)
 const serviceTax=supplied?0:(commission+platform)*scale(schedule.serviceTax)/100
 const impact=value*((quoted?0:schedule.spread/2)+schedule.slip)/100
 const addon=value*extra/100
 const execution=commission+statutory+impact+addon+(supplied?0:platform)+clearing+serviceTax
 const fx=convert?conversion(ctx,buy?value+execution:value-execution,ccy,buy?'buyFX':'sellFX'):0
 return {commission,clearing,serviceTax,platform:supplied?0:platform,statutory,impact,addon,fx,total:execution+fx,execution,supplied}
}
const zero=()=>({commission:0,platform:0,clearing:0,serviceTax:0,statutory:0,impact:0,addon:0,fx:0,total:0,execution:0})
const combine=(a,b)=>{
 const c=zero()
 for(const k of Object.keys(c))c[k]=a[k]+b[k]
 return c
}
function holding(ctx,x,tax,value,mean,days,option,quantity,fx){
 const f=ctx.fee
 const o=f.orders[x.market+(option?'O':'')]
 const charge=o.custody
 const perYear=scale(option?null:ctx.t.overrides[x.symbol]?.unitYear,scale(o.custodyPer))
 const venue=tax.via&&f.channel?.008:0
 const custody=(mean*(f.annual+charge+venue+tax.extra*100)/100+quantity*fx*perYear)*days/365
 const interest=value*f.borrowed*f.finance*days/3650000
 return {custody,interest}
}
function receipts(ctx,x,tax,events,quantity){
 const f=ctx.fee.orders[x.market]
 let gross=0,paymentTax=0,collection=0,fx=0
 const incomes=[]
 for(const item of events){
  const {value,day,ccy,rate,home}=item
  const w=value*tax.withholding
  const unitCharge=scale(ctx.t.overrides[x.symbol]?.unitIncome,scale(f.incomePer))
  const feeRate=item.feeRate??rate
  const charge=feeRate*(cap(value/feeRate*f.income/100,f.incomeMin,f.incomeMax)+f.incomeFixed+unitCharge*quantity)
  const convert=conversion(ctx,value-w-charge,ccy,'payoutFX')
  gross+=value;paymentTax+=w;collection+=charge;fx+=convert
  incomes.push({...item,gross:value,withheld:w,charge,fx:convert})
 }
 return {gross,paymentTax,collection,fx,incomes}
}
function assemble(ctx,x,tax,args){
 const {value,proceeds,start,end,entry,exit,quantity,events=[],option=false,mean=(value+proceeds)/2}=args
 const {t,tape,currency}=ctx
 const enterHome=args.enterHome??exchange(tape,currency,t.home,start)
 const exitHome=args.exitHome??exchange(tape,currency,t.home,end)
 if(!(enterHome>0&&exitHome>0&&value>0&&proceeds>=0))return {error:'计税所需的价格或汇率暂缺'}
 const payments=receipts(ctx,x,tax,events,quantity)
 const {custody,interest}=holding(ctx,x,tax,value,mean,Math.max(0,end-start),option,quantity,args.feeRate??x.fx??1)
 const costs=entry.total+exit.total+payments.collection+payments.fx+custody+interest
 const gain=proceeds-value
 const gross=gain+payments.gross
 const saleTax=tax.sourceSale*proceeds
 // Only direct trading costs and execution prices enter the tax basis.
 const deductible=k=>ctx.fee.includeTradeCosts?k.execution:k.impact
 const taxGain=(proceeds-deductible(exit))*exitHome-(value+deductible(entry))*enterHome
 const error=tax.problem||(tax.note&&payments.incomes.length?tax.note:'')||
  (t.mode==='standard'&&events.some(e=>e.kind&&e.kind!=='income')&&!(tax.divOverride&&filled(t.overrides[x.symbol]?.withholding))?'含特殊现金分配，请核对该项预扣和补缴税率':'')||
  (![taxGain,costs,gross,saleTax,payments.paymentTax].every(Number.isFinite)?'缺少汇率或派息税率':'')
 return {error,x,tax,value,proceeds,entry,exit,quantity,gain,gross,dividends:payments.gross,collection:payments.collection,
  payoutFX:payments.fx,paymentTax:payments.paymentTax,incomes:payments.incomes,saleTax,costs,custody,interest,
  start,end,taxGain,enterHome,exitHome,option,buyRate:args.feeRate??x.fx,sellRate:args.sellRate??args.feeRate??x.fx}
}
const sum=(arr,f)=>arr.reduce((a,l)=>a+f(l),0)
export function settleAccount(ctx,legs,amount=ctx.amount,{days,transfer=true,fixed=true,strict=true}={}){
 if(!legs.length)return {amount,balance:amount,profit:0,roi:0,legs,costs:0,tax:0,invested:0,fees:{},gross:0,idle:amount,entry:0}
 const bad=legs.find(v=>v.error)
 if(bad)return {error:bad.error,symbol:bad.x?.symbol}
 const tax=assessTax(ctx.t,legs)
 if(tax.error)return {error:tax.error}
 const invested=sum(legs,l=>l.value),opening=sum(legs,l=>l.entry.total)
 const first=Math.min(...legs.map(l=>l.start))
 const duration=days??(Math.max(...legs.map(l=>l.end))-first)
 const entry=transfer?accountEntry(ctx,amount):0
 const idle=amount-invested-opening-entry
 if(strict&&idle<-Math.max(.000001,amount*1e-10))return {error:'本金不够支付买入费用'}
 const gross=sum(legs,l=>l.gross)
 const recurring=fixed?overhead(ctx,duration,first):0
 const other=transfer?ctx.fee.other*ctx.scaleFee:0
 const beforeExit=amount+gross-sum(legs,l=>l.costs)-entry-recurring-other-tax.total
 const withdrawal=transfer&&beforeExit>1e-8?ctx.fee.withdraw*ctx.scaleFee+beforeExit*ctx.fee.withdrawRate/100:0
 const fees={funding:entry,broker:sum(legs,l=>l.entry.commission+l.exit.commission),
  clearing:sum(legs,l=>l.entry.clearing+l.exit.clearing),serviceTax:sum(legs,l=>l.entry.serviceTax+l.exit.serviceTax),
  platform:sum(legs,l=>l.entry.platform+l.exit.platform+l.entry.addon+l.exit.addon),
  levies:sum(legs,l=>l.entry.statutory+l.exit.statutory),
  impact:sum(legs,l=>l.entry.impact+l.exit.impact),
  fx:sum(legs,l=>l.entry.fx+l.exit.fx+l.payoutFX),custody:sum(legs,l=>l.custody)+recurring,
  interest:sum(legs,l=>l.interest),collection:sum(legs,l=>l.collection),other,withdrawal}
 const costs=sum(Object.values(fees),v=>v)
 const profit=gross-costs-tax.total,balance=amount+profit
 if(!(amount>0)||!Number.isFinite(balance))return {error:'这笔投资缺少可用的结算数据'}
 return {amount,legs,invested,opening,entry,recurring,idle:Math.abs(idle)<1e-8?0:idle,fees,costs,tax:tax.total,taxes:tax,
  dividends:sum(legs,l=>l.dividends),gain:sum(legs,l=>l.gain),gross,balance,profit,roi:profit/amount,days:duration,currency:ctx.currency}
}

// Size actual whole lots after the minimum fee and entry FX. This also works
// for nonlinear fees and crypto's fractional minimum increments.
export function sizeOrder(ctx,x,maximum,price,rate,extra=0){
 const lot=x.lot,unit=price*lot
 if(!(unit>0&&maximum>0&&rate>0&&Number.isFinite(unit)))return null
 let lots=Math.floor(maximum/unit+1e-10)
 if(!Number.isSafeInteger(lots))lots=Number.MAX_SAFE_INTEGER
 if(lots<1)return null
 const tryLots=n=>{
  const quantity=+(lot*n).toFixed(10),value=price*quantity
  const entry=dealing(ctx,x,'buy',value,quantity,rate,{extra})
  return {quantity,value,entry,total:value+entry.total}
 }
 const high=tryLots(lots)
 if(high.total>maximum+1e-8){
  let lo=0,hi=lots
  while(lo+1<hi){
   const mid=Math.floor((lo+hi)/2)
   if(tryLots(mid).total<=maximum+1e-8)lo=mid
   else hi=mid
  }
  lots=lo
 }
 if(!lots)return null
 const order=tryLots(lots)
 if(order.value/rate+1e-7<(x.minUSD||0))return null
 return order
}
function spotEvents(ctx,tape,i,j,quantity){
 const start=tape.dates[i],end=tape.dates[j],events=[]
 for(const [day,per,kind,unit,url] of tape.events){
  if(day<=start||day>end)continue
  const ccy=unit||tape.currency,rate=exchange(ctx.tape,ccy,ctx.currency,day)
  events.push({day,per,kind,ccy,url,rate,feeRate:exchange(ctx.tape,tape.currency,ctx.currency,day),value:quantity*per*rate,home:exchange(ctx.tape,ctx.currency,ctx.t.home,day)})
 }
 return events
}
// Calendar-day weighted market value. A weekend carries the last known value.
// A final-day quote cannot retroactively change an earlier custody charge.
const valueIntegrals=new WeakMap()
function heldValue(ctx,x,d,i,j,quantity){
 if(i===j)return quantity*d.close[i]*exchange(ctx.tape,x.ccy,ctx.currency,d.dates[i])
 let cache=valueIntegrals.get(ctx)
 if(!cache){cache=new Map();valueIntegrals.set(ctx,cache)}
 let a=cache.get(x.symbol)
 if(!a){
  a={value:new Float64Array(d.dates.length),missing:new Uint32Array(d.dates.length)}
  for(let n=0;n<d.dates.length-1;n++){
   const p=d.close[n]*exchange(ctx.tape,x.ccy,ctx.currency,d.dates[n])
   a.value[n+1]=a.value[n]+(p>0&&Number.isFinite(p)?p*(d.dates[n+1]-d.dates[n]):0)
   a.missing[n+1]=a.missing[n]+Number(!(p>0&&Number.isFinite(p)))
  }
  cache.set(x.symbol,a)
 }
 if(a.missing[j]!==a.missing[i])return NaN
 return (a.value[j]-a.value[i])*quantity/(d.dates[j]-d.dates[i])
}
export function spotLeg(ctx,x,start,end,budget,{next=false,quantity,extra=0,synthetic=false}={}){
 const d=ctx.tape.assets[x.symbol],tax=treatment(ctx.t,x)
 if(!d||d.currency!==x.ccy)return {x,error:'未取得收盘和现金分配记录'}
 if(tax.problem)return {x,error:tax.problem}
 const i=lastAt(d.dates,start)+Number(next),j=lastAt(d.dates,end)
 if(i<0||j<i||i>=d.dates.length||Math.abs(start-d.dates[i])>14||end-d.dates[j]>14)return {x,error:'所选区间没有完整收盘记录'}
 const rate=exchange(ctx.tape,x.ccy,ctx.currency,d.dates[i]),sell=exchange(ctx.tape,x.ccy,ctx.currency,d.dates[j])
 const price=d.close[i]*rate
 if(!(price>0&&sell>0))return {x,error:'换汇记录暂缺'}
 const order=quantity>0?{quantity,value:quantity*price}:synthetic?{quantity:budget/price,value:budget}:sizeOrder(ctx,x,budget,price,rate,extra)
 if(!order)return {x,error:'扣掉费用后，买不到最小交易单位'}
 const q=order.quantity,value=order.value,proceeds=q*d.close[j]*sell
 const entry=order.entry??dealing(ctx,x,'buy',value,q,rate,{extra})
 const exit=dealing(ctx,x,'sell',proceeds,q,sell)
 const events=spotEvents(ctx,d,i,j,q)
 const mean=heldValue(ctx,x,d,i,j,q)
 if(!Number.isFinite(mean))return {x,error:'持有期间缺少汇率，暂时无法核算持仓费用'}
 return assemble(ctx,x,tax,{start:d.dates[i],end:d.dates[j],value,quantity:q,proceeds,entry,exit,events,mean,feeRate:rate,sellRate:sell})
}
export function compareCash(ctx,x,start,end,amount=ctx.amount){
 const available=amount-accountEntry(ctx,amount)
 if(!(available>0))return {error:'本金不足以支付入金费'}
 const leg=spotLeg(ctx,x,start,end,available)
 const result=settleAccount(ctx,[leg],amount)
 if(result.error)return result
 result.from=fromDay(leg.start);result.to=fromDay(leg.end)
 return result
}

// Reprice a fixed holding in a scenario. Market moves affect the exit charge
// and tax basis. No synthetic price is used as a historical quote.
export function scenarioSpot(ctx,x,{quantity,value,entry,days,move,fx=1,payouts=[],extra=0,start=ctx.day,average,enterHome=ctx.home,exitHome=ctx.home}){
 const tax=treatment(ctx.t,x)
 if(tax.problem)return {x,error:tax.problem}
 const proceeds=value*(1+move)*fx
 const buy=entry||dealing(ctx,x,'buy',value,quantity,x.fx,{extra})
 const exit=dealing(ctx,x,'sell',proceeds,quantity,x.fx*fx)
 return assemble(ctx,x,tax,{value,quantity,entry:buy,exit,start,end:start+days,proceeds,
  events:payouts,mean:average,enterHome,exitHome,sellRate:x.fx*fx})
}
export function cashReturn(ctx,rate){
 if(!filled(ctx.t.interest)||!Number.isFinite(rate))return null
 return rate-(Math.max(0,rate)*ctx.t.interest/100)
}
export function hurdleAfter(ctx,x,a){
 if(!a)return null
 const anniversary=(stamp,years)=>{
  const date=new Date(stamp*DAY),month=date.getUTCMonth()
  date.setUTCFullYear(date.getUTCFullYear()+years)
  if(date.getUTCMonth()!==month)date.setUTCDate(0)
  return date.getTime()/DAY
 }
 const days=a.years>=1?anniversary(ctx.day,a.years)-ctx.day:Math.round(a.years*365.25)
 const value=ctx.amount-accountEntry(ctx,ctx.amount)
 const pos=sizeOrder(ctx,x,value,x.price,x.fx)
 if(!pos)return {error:'这笔钱扣掉费用后买不到最小单位'}
 const interest=cashReturn(ctx,a.cash)
 const target=ctx.amount*(1+(interest??0))
 // A repeated distribution is an explicit scenario. Replay individual
 // amounts in their own currencies, at today's fixed exchange rates.
 const d=ctx.tape.assets[x.symbol],pattern=[]
 if(a.years>=1){
  if(!d)return {error:'没有可核对的现金分配记录'}
  const since=anniversary(ctx.day,-1)
  for(const [prior,per,kind,unit,url] of d.events){
   if(prior<=since||prior>ctx.day)continue
   const ccy=unit||x.ccy,rate=exchange(ctx.tape,ccy,ctx.currency,ctx.day)
   if(!(rate>0&&Number.isFinite(rate)))return {error:'缺少分红币种汇率'}
   for(let year=1;year<=a.years;year++){
    const day=Math.min(ctx.day+days,Math.max(ctx.day+1,anniversary(prior,year)))
    pattern.push({day,per,kind,ccy,url,rate,feeRate:x.fx,home:ctx.home,value:per*pos.quantity*rate})
   }
  }
  pattern.sort((a,b)=>a.day-b.day)
 }
 const income=sum(pattern,z=>z.value)
 const solve=factor=>{
  const payouts=pattern.map(z=>({...z,per:z.per*factor,value:z.value*factor}))
  const run=move=>settleAccount(ctx,[scenarioSpot(ctx,x,{...pos,move,days,payouts})])
  const zero=run(0)
  if(zero.error)return zero
  let lo=-1,hi=1
  while(hi<1024&&run(hi).balance<target)hi*=2
  if(run(hi).balance<target)return {error:'按当前费用和税率没有可用的回本价'}
  for(let i=0;i<52;i++){
   const mid=(lo+hi)/2
   if(run(mid).balance>=target)hi=mid
   else lo=mid
  }
  const v=run(hi)
  if(v.error)return v
  return {target:x.price*(1+hi),move:hi,income,payments:payouts.length,interest,zero,quantity:pos.quantity,net:v.balance}
 }
 const z=solve(1)
 if(!z.error&&income>0)z.reduced=solve(.8).target
 return z
}

// A compact copy can be sent to a local calculation worker without the full
// history. Never send it to an API, and never attach it to a public quote.
export function optionAccount(ctx){
 if(!ctx)return null
 if(ctx.rates)return ctx
 const {t,fee,amount,day,currency,home,scaleFee,tape}=ctx
 return {t,fee,amount,day,currency,home,scaleFee,tape:{asOf:tape.asOf,fx:tape.fx},
  rates:Object.fromEntries(['USD','KRW','HKD'].map(c=>[c,exchange(tape,c,currency,day)]))}
}
export function optionPosition(account,q,raw,quantity=q.min,rate=null,{start,extra=0}={}){
 const a=optionAccount(account)
 const x={symbol:q.listed?q.asset:q.asset+'-USD',market:q.listed?q.market:'CR',ccy:q.ccy||'USD',fund:!!q.fund}
 const tax=treatment(a.t,x,true)
 if(tax.problem)return {error:tax.problem,x}
 rate??=a.rates[x.ccy]
 if(!(Number.isFinite(rate)&&rate>0&&quantity>0&&raw.premium>0))return {error:'缺少期权价格或适用的汇率',x}
 const value=raw.premium*quantity*rate
 const days=Math.max(1,Math.round(q.D))
 start??=q.listed?toDay(q.date):Math.floor(q.timestamp/DAY)
 let entry=dealing(a,x,'buy',value,quantity,rate,{option:true,exchangeFee:raw.fee*quantity*rate,extra,convert:false})
 // Inverse options are paid in coin. Model the conversion at the index and
 // apply the crypto spot tariff only when that conversion really takes place.
 if(!q.listed&&a.fee.coinBridge){
  const paid=value+entry.execution
  entry=combine(entry,dealing(a,x,'buy',paid,paid/(rate*q.S),rate,{convert:false}))
 }
 entry.fx=conversion(a,value+entry.execution,x.ccy,'buyFX')
 entry.total=entry.fx+entry.execution
 const {interest,custody}=holding(a,x,tax,value,value,days,true,quantity,rate)
 const cost=value+entry.total,carry=custody+interest
 // For the minimum-ticket comparison pre-fund the known holding charges.
 // The portfolio engine shares its own deposit, withdrawal and overhead.
 const standalone=(cost+carry+overhead(a,days,start)+a.scaleFee*a.fee.other+accountEntry(a,0))/(1-a.fee.depositRate/100)
 if(!Number.isFinite(standalone)||standalone<=0)return {error:'请核对入金费和期权价格',x}
 return {a,q,x,tax,quantity,rate,value,entry,start,days,cost,carry,standalone}
}
function exercised(p,raw,rate,gross){
 const {a,x,q,quantity}=p
 const o=a.fee.orders[x.market+'O'],manual=a.t.overrides[x.symbol]?.optionSell
 let bill=zero()
 if(filled(manual))bill.commission=manual*rate
 else{
  // Exercise is not a sale of the option. A per-contract opening
  // commission is not charged again on an expiring contract.
  bill.statutory=raw.delivery*quantity*rate
  bill.commission=rate*Math.max(o.exerciseMin,o.exercise*quantity)
  bill.platform=gross*(o.sell+o.sellOther)/100+rate*o.assignment
  bill.serviceTax=(bill.commission+bill.platform)*scale(o.serviceTax)/100
 }
 bill.impact=gross*(o.settleSlip||0)/100
 bill.total=bill.execution=bill.commission+bill.statutory+bill.platform+bill.impact+bill.serviceTax
 if(q.listed&&q.market!=='KR'&&a.fee.physical){
  const put=q.side==='put',shares=quantity*q.size
  const strike=q.K*shares,spot=raw.terminal*shares*rate
  // Strike leg: no spread, broker exercise charge above, market levies on
  // the delivered securities. Offset leg: one ordinary market transaction.
  const levy=rate*tradingLevy(a.fee,x,put?'sell':'buy',strike,shares,a.fee.orders[x.market])
  bill.statutory+=levy;bill.execution+=levy;bill.total+=levy
  if(spot>0)bill=combine(bill,dealing(a,x,put?'buy':'sell',spot,shares,rate,{convert:false}))
 }else if(!q.listed&&a.fee.coinBridge&&gross>bill.execution){
  const amount=gross-bill.execution
  bill=combine(bill,dealing(a,x,'sell',amount,amount/(raw.terminal*rate),rate,{convert:false}))
 }
 bill.fx=conversion(a,gross-bill.execution,x.ccy,'sellFX')
 bill.total=bill.execution+bill.fx
 return bill
}
export function optionLeg(p,raw,{fx=1,exitHome}={}){
 if(p.error)return p
 const {a,x,q,tax,start,days,quantity,value,entry}=p
 const rate=p.rate*fx
 if(!(rate>0&&Number.isFinite(rate)))return {error:'到期汇率暂缺',x}
 const gross=raw.gross*quantity*rate
 const automatic=!q.listed||q.market==='KR'
 const charge=gross>0?exercised(p,raw,rate,gross):zero()
 const proceed=gross>0&&(automatic||gross>charge.total)
 const exit=proceed?charge:zero(),proceeds=proceed?gross:0
 const result=assemble(a,x,tax,{start,end:start+days,value,entry,exit,proceeds,quantity,option:true,
  mean:value,feeRate:p.rate,sellRate:rate,enterHome:a.home,exitHome:exitHome??a.home})
 if(!result.error){
  result.exercised=proceed;result.intrinsic=gross
  if(proceed&&!automatic&&a.fee.physical&&tax.sourceSale){
   result.saleTax=tax.sourceSale*(q.side==='put'?q.K:raw.terminal)*q.size*quantity*rate
  }
 }
 return result
}
export function optionSettlement(p,raw,settings){
 const v=optionLeg(p,raw,settings)
 if(v.error)return v
 return settleAccount(p.a,[v],p.standalone,{days:p.days})
}

// Carry the historical *relative* price and exchange-rate path over to
// today's fixed quantity. Cash distributions are not in the closing prices.
// Relative FX changes affect both proceeds and the residence-currency basis.
export function projectedMove(ctx,x,from,to,start=ctx.day){
 const d=ctx.tape.assets[x.symbol]
 if(!d)return null
 const i=lastAt(d.dates,from),j=lastAt(d.dates,to)
 if(i<0||j<i||from-d.dates[i]>7||to-d.dates[j]>7)return null
 const first=d.dates[i],end=d.dates[j],days=to-from
 const rate=(ccy,c,date)=>exchange(ctx.tape,ccy,c,date)
 const orig=rate(x.ccy,ctx.currency,first),v0=d.close[i]*orig
 const fx=rate(x.ccy,ctx.currency,end)/orig
 const home0=rate(ctx.currency,ctx.t.home,first)
 const homeAt=day=>ctx.home*rate(ctx.currency,ctx.t.home,day)/home0
 const exitHome=homeAt(end)
 const move=d.close[j]/d.close[i]-1
 const mean=heldValue(ctx,x,d,i,j,1)/v0
 const payouts=[]
 for(const [day,per,kind,unit,url] of d.events){
  if(day<=first||day>end)continue
  const ccy=unit||x.ccy,conv=rate(ccy,ctx.currency,day)
  const amount=per*conv/v0
  const factor=conv/rate(ccy,ctx.currency,first)
  const current=rate(ccy,ctx.currency,ctx.day)*factor
  if(!(current>0&&Number.isFinite(amount)&&homeAt(day)>0))return null
  payouts.push({day:start+Math.max(1,Math.min(days,day-from)),historyDay:day,kind,ccy,url,home:homeAt(day),rate:current,feeRate:x.fx*rate(x.ccy,ctx.currency,day)/orig,amount})
 }
 if(![move,fx,mean,exitHome].every(Number.isFinite)||!(exitHome>0&&fx>0&&mean>0))return null
 return {move,fx,exitHome,mean,start,days,payouts}
}
export function projectHolding(ctx,line,path){
 if(!path)return {x:line.x,error:'持有期间的分红或换汇资料不完整'}
 const {value,quantity,x,entry}=line
 const payouts=path.payouts.map(z=>({...z,value:z.amount*value,per:z.amount*value/z.rate/quantity}))
 return scenarioSpot(ctx,x,{...path,value,quantity,entry,payouts,average:value*path.mean})
}
export function accountChange(ctx,from,to,ccy){
 const rate=(s,d,day)=>exchange(ctx.tape,s,d,day)
 const fx=rate(ccy,ctx.currency,to)/rate(ccy,ctx.currency,from)
 const exitHome=ctx.home*rate(ctx.currency,ctx.t.home,to)/rate(ctx.currency,ctx.t.home,from)
 return fx>0&&exitHome>0&&Number.isFinite(fx*exitHome)?{fx,exitHome}:null
}
