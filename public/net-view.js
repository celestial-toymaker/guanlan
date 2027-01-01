// Personal comparison lives beside the public research model. Never mutate
// published returns or use a tax rate as a price/volatility multiplier.
import {TERM,prices,fmt,esc,pct,positive,day,minus,kv,external,metric,btn,amountDigits,tag,std} from './base.js'
import {compareCash,lastAt,spotLeg,settleAccount,toDay,accountEntry,sizeOrder,scenarioSpot,cashReturn} from './cash-ledger.js'
const ranks=new WeakMap(),paths=new WeakMap()
export const feeNames={funding:'入金与汇款',broker:'佣金及账单收费',clearing:'额外清算与监管费',serviceTax:'佣金及平台费附加税',platform:'平台及交易附加费',levies:'市场税费及交割费',impact:'价差和滑点',fx:'换汇费用',custody:'持有与托管',interest:'融资利息',collection:'分红收取费',other:'其他费用',withdrawal:'出金'}
export function netRanks(st,term=st.term){
 if(!st.account)return null
 let cache=ranks.get(st.account)
 if(!cache){cache={};ranks.set(st.account,cache)}
 if(cache[term])return cache[term]
 const rows=st.data.assets.map(x=>{
  const y=x.stats[term]
  const v=y?.rank?compareCash(st.account,x,toDay(y.start),st.account.day):{error:y?.issue||'行情不足'}
  return {symbol:x.symbol,...v,ret:v.error?null:v.roi*100,rank:null}
 })
 const qualified=rows.filter(r=>!r.error).sort((a,b)=>b.ret-a.ret||a.symbol.localeCompare(b.symbol))
 qualified.forEach((x,i)=>x.rank=i&&Math.abs(qualified[i-1].ret-x.ret)<1e-10?qualified[i-1].rank:i+1)
 const by=Object.fromEntries(rows.map(v=>[v.symbol,v]))
 return cache[term]={by,n:qualified.length,qualified,missing:rows.filter(r=>r.error)}
}
export function assetCash(st,x,term=st.term){return netRanks(st,term)?.by[x.symbol]}
export function scatterAssets(st,group,term=st.term){
 if(!st.account)return group
 const {by}=netRanks(st,term)
 return group.filter(x=>by[x.symbol]?.rank).flatMap(x=>{
  const risk=adjustedRisk(st.account,x,TERM[term][5])
  return Number.isFinite(risk.vol)?[{...x,stats:{...x.stats,[term]:{...x.stats[term],ret:by[x.symbol].ret,vol:risk.vol}}}]:[]
 })
}
export function netCurve(account,x,months,end=account.day,limit=Infinity,start=minus(end,months)){
 if(!account||!x)return null
 let cache=paths.get(account)
 if(!cache){cache=new Map();paths.set(account,cache)}
 const key=[x.symbol,start,end,limit].join('|')
 if(cache.has(key))return cache.get(key)
 const d=account.tape.assets[x.symbol]
 if(!d)return {error:'没有对应的分红和价格记录'}
 const final=compareCash(account,x,start,end)
 if(final.error)return final
 const leg=final.legs[0],i=lastAt(d.dates,leg.start),j=lastAt(d.dates,leg.end)
 const dates=[],values=[],gross=[],charges=[],taxes=[]
 const n=Math.min(limit,j-i+1)
 for(let k=0;k<n;k++){
  const date=d.dates[i+Math.round(k*(j-i)/Math.max(1,n-1))]
  const v=date===leg.end?final:settleAccount(account,[spotLeg(account,x,leg.start,date,account.amount,{quantity:leg.quantity})])
  if(v.error)return v
  dates.push(date);values.push(v.balance);gross.push(v.gross);charges.push(v.costs);taxes.push(v.tax)
 }
 const data={dates,values,gross,charges,taxes,final}
 if(cache.size>110)cache.delete(cache.keys().next().value)
 cache.set(key,data)
 return data
}
export function drawdownAfter(values,amount){
 let high=amount
 return values.map(n=>{high=Math.max(n,high);return 100*(n/high-1)})
}
export const taxNotice=(v,s='')=>`<div class="callout warn netMissing">${esc(v?.error||'这项资产的税费资料不全')}。 ${btn('tax','核对税费','','ghost',s?`data-sym="${esc(s)}"`:'')}</div>`
const table=(head,body)=>`<div class="scroll"><table class="dataTable"><thead><tr>${head.map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>${body.map(row=>`<tr>${row.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
export function netBrief(v,c,s){
 if(!v)return ''
 if(v.error)return taxNotice(v,s)
 return `<div class="netBrief"><div class="between"><small>税后可取</small><b>${prices(v.balance,c)}</b></div><div class="between"><span>费用 ${prices(v.costs,c)} · 税款 ${prices(v.tax,c)}</span><b class="${positive(v.profit)}">${pct(100*v.roi)}</b></div></div>`
}
// A second view of the ledger, in cash-flow order. Deposits and idle
// funds enter exactly once. Tax still owed is reserved only at the end.
export function cashFlows(v){
 if(!v?.taxes||v.error)return []
 const flows=[]
 const add=(date,event,symbol,amount,cost=0,tax=0,unit='',fx=0,parts={})=>{
  flows.push({date,event,symbol,amount,cost,tax,unit,fx,native:fx>0?amount/fx:null,parts})
 }
 add('开始','准备本金','',v.amount)
 if(v.entry)add('入金','入金和汇款','',0,v.entry)
 const legs=v.legs
 for(const l of legs){
  const {x,option}=l
  add(day(l.start),option?'支付权利金':'买入',x.symbol,-l.value,l.entry.total,0,x.ccy,l.buyRate,l.entry)
  for(const z of l.incomes)add(day(z.day),'现金分配',x.symbol,z.gross,z.charge+z.fx,z.withheld,z.ccy,z.rate,{fx:z.fx,collection:z.charge})
  add(day(l.end),option?l.exercised?'期权交收':'到期未行权':'卖出',x.symbol,l.proceeds,l.exit.total,l.saleTax,x.ccy,l.sellRate,l.exit)
 }
 const head=flows.splice(0,v.entry?2:1)
 // JS sort is stable. A same-day dividend precedes the sale of its shares.
 flows.sort((a,b)=>a.date.localeCompare(b.date))
 flows.unshift(...head)
 const f=v.fees,t=v.taxes
 if(f.custody||f.interest)add('持有期合计','托管、账户费和利息','',0,f.custody+f.interest,0,'',0,{custody:f.custody,interest:f.interest})
 if(t.dividend||t.capital)add('结算','预留应补税款','',0,0,t.dividend+t.capital)
 if(f.other)add('结算','其他一次性费用','',0,f.other)
 add('出金','扣去出金费后可取','',0,f.withdrawal)
 let balance=0
 for(const line of flows){
  const delta=line.amount-line.cost-line.tax
  balance+=delta
  line.delta=delta
  line.balance=Math.abs(balance)<1e-8?0:balance
 }
 return flows
}
const flowParts={commission:'佣金及账单收费',platform:'平台等费用',clearing:'清算',serviceTax:'附加税',statutory:'市场税费及交割费',impact:'价差和滑点',addon:'附加交易费',fx:'换汇费',collection:'收息费用',custody:'账户和托管费',interest:'融资利息'}
export function cashFlowCSV(v){
 const header=['日期或阶段','资金变动','代码','本金币种','交易币种','交易币种原额','每单位折算率','折算收支','费用合计','预扣及补税','现金增减','现金余额',...Object.values(flowParts)]
 return [header,...cashFlows(v).map(z=>[z.date,z.event,z.symbol,v.currency,z.unit,z.native,z.fx||'',z.amount,z.cost,z.tax,z.delta,z.balance,...Object.keys(flowParts).map(k=>z.parts[k]||0)].map(x=>Number.isFinite(x)?+x.toFixed(10):x??''))]
}
function movementPanel(v,s){
 const money=n=>prices(n,v.currency,Math.abs(n)>0&&Math.abs(n)<10**-amountDigits(v.currency)?4:amountDigits(v.currency))
 const render=n=>n?money(n):'—'
 const download=v.from&&s&&v.rank?btn('cashCSV','导出资金流水','download','ghost'):''
 const single=v.legs.length===1
 const data=cashFlows(v).map(z=>[esc(z.date),esc(z.event)+(single||!z.symbol?'':' · '+esc(z.symbol)),render(z.amount),render(z.cost),render(z.tax),money(z.balance)])
 return `<div class="between"><h4>从本金到实际可取 · ${esc(v.currency)}</h4>${download}</div>
 ${table(['日期或阶段','项目','收支','费用','税款','现金余额'],data)}
 <p class="hint">每行余额只算现金，不含还没卖出的持仓。持有费和补税合并列在出金前。金额显示时四舍五入，合计用原值。${download?'导出表另列原币金额、汇率和各笔收费。':''}</p>`
}
export function netStatement(v,s='',title='税后到手',extra=''){
 if(!v)return ''
 if(v.error)return taxNotice(v,s)
 const {currency:c,taxes:t,fees:f,legs}=v,fmtMoney=n=>prices(n,c,amountDigits(c))
 if(!t)return ''
 const divs=legs.flatMap(l=>l.incomes.map(i=>({...i,symbol:l.x.symbol}))).sort((a,b)=>a.day-b.day)
 const costs=Object.entries(f).filter(([,value])=>value>0).map(([key,value])=>kv(feeNames[key],fmtMoney(value))).join('')
 const bars=[['手续费和其他费用',v.costs,'#7394d5'],['税款',v.tax,'#94a4b9'],['税后盈利',Math.max(0,v.profit),'#118770']]
 const scale=bars.reduce((a,b)=>a+b[1],0)
 return `<div class="netStatement">
 <div class="between"><h3>${title}</h3>${btn('tax',s?'单项修正':'调整税费','','ghost',s?`data-sym="${esc(s)}"`:'')}</div>
 <div class="metrics">${metric(v.balance<0?'还需补足':'可取回',fmtMoney(Math.abs(v.balance)),v.idle>0?'含未投入的现金':'结清税费后')}${metric('净盈亏',fmtMoney(v.profit),pct(v.roi*100),positive(v.profit))}
 ${metric('过程费用',fmtMoney(v.costs),'从入金到出金')}${metric('税款合计',fmtMoney(v.tax),t.withheld>0?(t.prepaid>0?'含分红和卖出预扣':'含分红预扣'):t.prepaid>0?'含卖出预扣':v.tax>0?'预计还需缴纳':'按账户条件试算')}</div>
 ${scale>0?`<div class="cashBar" aria-hidden="true">${bars.map(([,z,k])=>`<i style="width:${100*z/scale}%;background:${k}"></i>`).join('')}</div>`:''}
 <p class="hint">${v.from?esc(v.from)+' 买入，'+esc(v.to)+' 卖出。':''}本金 ${fmtMoney(v.amount)}，${legs.length===1?`买入 ${fmt(legs[0].quantity,Number.isInteger(legs[0].quantity)?0:8)} ${legs[0].option?'份合约':legs[0].x.market==='CR'?'单位':legs[0].x.fund?'份':'股'}，`:''}扣费前盈亏 ${fmtMoney(v.gross)}。${extra}</p>
 <details><summary>查看逐项费用和税款</summary>
 ${movementPanel(v,s)}
 <h4>费用和税款合计</h4>
 <div class="txBreak"><div>${kv('起始本金',fmtMoney(v.amount))}${kv('成交金额',fmtMoney(v.invested))}${kv('买入及入金费用',fmtMoney(v.opening+v.entry))}${kv('剩余现金',fmtMoney(v.idle))}${kv('卖出或结算差价',fmtMoney(v.gain))}${kv('现金分配',fmtMoney(v.dividends))}
 ${kv('扣费前盈亏',fmtMoney(v.gross))}</div><div>${costs}${kv('过程费用合计',fmtMoney(v.costs))}
 ${kv('派息预扣',fmtMoney(t.withheld))}${kv('卖出已预扣',fmtMoney(t.prepaid))}${kv('分红还需缴税',fmtMoney(t.dividend))}${kv('卖出还需缴税',fmtMoney(t.capital))}${kv('税款合计',fmtMoney(t.total))}
 ${kv(v.balance<0?'还需补足':'可取现金',fmtMoney(Math.abs(v.balance)))}</div></div>
 <p class="hint">买入和入金费用已经包含在过程费用合计中。税款按纳税年度算，预扣部分不重复缴。${t.credit>0?'算上已预扣的部分，当地还需缴纳 '+fmtMoney(t.dividend+t.capital)+'。':''}${legs.some(l=>l.x.fund)?'基金自身费用已反映在价格里。':''}${legs.some(l=>l.option)?'期权按卖方报价买入，未再扣一次买卖差价。':''}</p>
 ${t.yearly.length?`<h4>按计税币种列示 · ${t.yearly[0].home}</h4>${table(['年度起始年','计税收益','分配收入','已用免税额','抵扣前税额','预扣抵减'],t.yearly.map(y=>[y.year,...[y.base,y.income,y.used,y.gainTax+y.divTax,y.credit].map(v=>fmt(v))]))}`:''}
 ${divs.length?`<h4>逐笔现金分配</h4>${table(['除息日','资产','每股分配','折算金额','预扣','收息与换汇费'],divs.map(d=>[d.url?external(d.url,day(d.day)):day(d.day),esc(d.symbol),fmt(d.per,6)+' '+d.ccy,fmtMoney(d.value),fmtMoney(d.withheld),fmtMoney(d.charge+d.fx)]))}
 <p class="hint">按除息日确认现金并用当日或之前最近的汇率折算，分红不再买入。银行的入账日期和汇价可能不同。分红补税按上表汇总。</p>`:''}
 </details></div>`
}
export function netColumns(){
 return ['税后排名','起始本金','买入金额','剩余现金','扣费前差价','现金分配','扣费前盈亏',...Object.values(feeNames),'过程费用合计','派息预扣','卖出预扣','分红补税','卖出补税','税款合计','税后可取','税后净盈亏','税后净回报%','无法试算原因']
}
export function netExport(v){
 if(!v||v.error)return [...Array(netColumns().length-1).fill(''),v?.error||'资料不足']
 return [v.rank??'',v.amount,v.invested,v.idle,v.gain,v.dividends,v.gross,...Object.keys(feeNames).map(k=>v.fees[k]),v.costs,
 v.taxes.withheld,v.taxes.prepaid,v.taxes.dividend,v.taxes.capital,v.tax,v.balance,v.profit,v.roi*100,''].map(x=>Number.isFinite(x)?+x.toFixed(8):x)
}
export function netSummary(st,rank){
 if(!rank)return ''
 const parts=new Map()
 for(const r of rank.missing){
  if(!parts.has(r.error))parts.set(r.error,[])
  parts.get(r.error).push(r.symbol)
 }
 return `<div class="netNote">${TERM[st.term][2]} · 按税后净回报排名，${rank.n} 项可比较。跌幅按税后可取金额计算，研究分沿用公开数据。
 ${rank.missing.length?`<details><summary>${rank.missing.length} 项未计入</summary>${[...parts].map(([issue,syms])=>`<div>${esc(issue)} <span>${syms.map(s=>`<button data-do="tax" data-sym="${s}">${s}</button>`).join(' ')}</span></div>`).join('')}</details>`:''}</div>`
}

const risks=new WeakMap()
export function adjustedRisk(account,x,months){
 let cache=risks.get(account)
 if(!cache){cache=new Map();risks.set(account,cache)}
 const k=x.symbol+'|'+months
 if(!cache.has(k))cache.set(k,analyzeRisk(account,x,months))
 return cache.get(k)
}
function analyzeRisk(account,x,months){
 const curve=netCurve(account,x,months)
 if(curve.error)return curve
 const {dates,values}=curve
 if(values.length<3)return {error:'交易记录不足以计算风险'}
 const changes=drawdownAfter(values,account.amount)
 const low=changes.indexOf(Math.min(...changes))
 const peak=Math.max(account.amount,...values.slice(0,low+1))
 const top=values.slice(0,low+1).indexOf(peak)
 const recovery=values.slice(low).findIndex(v=>v>=peak)
 const delta=values.slice(1).map((v,i)=>v-values[i])
 const k=Math.max(1,Math.ceil(.05*delta.length))
 const tail=-delta.slice().sort((a,b)=>a-b).slice(0,k).reduce((z,x)=>z+x,0)/k
 const vol=values.every(v=>v>0)?100*std(values.slice(1).map((v,i)=>Math.log(v/values[i])))*Math.sqrt((values.length-1)*365.25/(dates.at(-1)-dates[0])):null
 return {vol,peak,top:top<0?'期初':day(dates[top]),low:values[low],bottom:day(dates[low]),dd:changes[low],tail,
  recover:recovery>=0?day(dates[low+recovery]):null,worst:Math.min(...delta),best:Math.max(...delta),n:delta.length}
}
export const riskColumns=['税后最大跌幅%','税后年化波动%','最大跌幅起点','最低点日期','税后从高点到低点减少金额','恢复日','税后风险缺项原因']
export function riskExport(st,x){
 const z=adjustedRisk(st.account,x,TERM[st.term][5])
 return z.error?[...Array(riskColumns.length-1).fill(''),z.error]:[z.dd,z.vol,z.top,z.bottom,z.peak-z.low,z.recover||'尚未恢复',z.vol==null?'账户余额不足以计算年化波动':'']
}
export function netDrawdown(st,x){
 const a=adjustedRisk(st.account,x,TERM[st.term][5])
 if(a.error)return ''
 const m=n=>prices(n,st.cur)
 return `<h3>按当天卖出能取回的钱计算</h3><p>${a.top} 的 ${m(a.peak)} 到 ${a.bottom} 降至 <b>${m(a.low)}</b>，少了 ${m(a.peak-a.low)}。${a.recover?'在 '+a.recover+' 回到此前高点。':'到最近一次收盘仍未回到此前高点。'}</p>
 <div class="metrics">${metric('最大跌幅',pct(a.dd),TERM[st.term][3],'loss')}${metric('年化波动',pct(a.vol,2,false),'按税后余额变化计算')}${metric('一天最多减少',m(a.worst),'净额变动','loss')}${metric('一天最多增加',m(a.best),'净额变动',positive(a.best))}</div>`
}
export function netBench(st,s){
 if(st.by[s])return st.by[s]
 const kr=s==='069500.KS'
 return {symbol:s,market:kr?'KR':'HK',ccy:kr?'KRW':'HKD',group:'fund',lot:kr?1:500,fund:true}
}
export function netAssetChart(st,x,bench,range,chart,bName){
 const a=st.account,c=st.cur,active=chart==='value'
 const result=netCurve(a,x,range)
 if(result.error)return {error:result.error}
 const ref=bench&&netCurve(a,netBench(st,x.bench),range)
 const amount=a.amount,price=z=>prices(z,c)
 const diff=ref&&!ref.error?(result.final.roi-ref.final.roi)*100:null
 const desc=active?`本金 ${price(amount)}，卖出 ${esc(x.symbol)} 后可取 ${price(result.final.balance)}，税后回报 ${pct(result.final.roi*100)}。${diff!=null?esc(bName)+' 可取 '+price(ref.final.balance)+'，两者回报相差 '+fmt(Math.abs(diff))+' 个百分点。':ref?.error?'对照项暂缺 · '+esc(ref.error)+'。':''}`:
 '按每天卖出、换回并缴税后的余额，与此前可取的最高金额或期初本金相比。'
 const series=[{...result,name:x.name},...(!ref||ref.error?[]:[{...ref,name:bName,color:'#8796ab'}])]
 if(!active)for(const s of series)s.values=drawdownAfter(s.values,amount)
 return {desc,series}
}

const timingCache=new WeakMap()
export function netTrials(st,x,d,t=st.term){
 const {account:a}=st
 let cache=timingCache.get(a)
 if(!cache){cache=new Map();timingCache.set(a,cache)}
 const key=x.symbol+'|'+t
 if(cache.has(key))return cache.get(key)
 const b=netBench(st,x.bench),rows=d.timing?.[t]||[]
 const items=rows.map(([start,end,,cash])=>{
  const from=toDay(start),to=toDay(end)
  const v=compareCash(a,x,from,to)
  if(v.error)return v
  const ref=b?compareCash(a,b,from,to):null
  const interest=cashReturn(a,cash/100)
  return {...v,ref:ref?.balance,interest,beat:v.roi>(interest??0)}
 })
 const ok=items.filter(r=>!r.error),peers=ok.filter(r=>Number.isFinite(r.ref))
 const wins=ok.filter(r=>r.beat).length,bad=ok.filter(r=>r.profit<0).length,other=peers.filter(r=>r.balance>r.ref).length
 const against=ok[0]?.interest==null?'本金':'同期税后本息'
 const text=ok.length?`按每周买一笔、每笔持有 ${x.stats[t].roll} 周计算。能算的 ${ok.length} 笔里，有 ${wins} 笔收回的钱超过${against}，${bad} 笔亏钱。${peers.length?'与 '+x.bench+' 都能买到的 '+peers.length+' 笔中，'+other+' 笔的税后回报更高。':''}`:items[0]?.error||'没有可比较的买入日。'
 const result={ok,items,wins,bad,other,against,text,skipped:rows.length-ok.length}
 cache.set(key,result)
 return result
}
export function trialText(v,x,c){
 return `<strong>${v.from} 买入，${v.to} 卖出</strong><br>本金 ${prices(v.amount,c)}，卖出后可取 ${prices(v.balance,c)}（${pct(100*v.roi)}）。过程费用 ${prices(v.costs,c)}，税款 ${prices(v.tax,c)}。${v.interest==null?'':'同期只收利息，税后有 '+prices(v.amount*(1+v.interest),c)+'。'}${v.ref!=null?'买入 '+esc(x.bench)+' 可取 '+prices(v.ref,c)+'。':''}`
}
export function trialPanel(st,x,d,t){
 const {ok,items,wins,against,text,skipped}=netTrials(st,x,d,t)
 if(!ok.length)return ''
 const worst=ok.reduce((v,p)=>p.roi<v.roi?p:v)
 return `<section class="panel padded timing"><div class="between"><h2>不同日子买入的结果</h2>${tag('税后净回报')}</div>
 <p>${esc(text)}</p><div class="timelineKey"><span>超过${against} ${wins} 次</span><span>没超过 ${ok.length-wins} 次</span></div>
 <div class="trials" role="group" aria-label="各次买入的税后结果">${items.map((v,i)=>v.error?`<button disabled title="${esc(v.error)}"></button>`:`<button data-do="readTrial" data-value="${i}" aria-pressed="${v===worst}" class="${v.beat?'beat':'behind'}" title="${v.from} 买入 · ${pct(100*v.roi)}" aria-label="${v.from} 买入 · ${pct(100*v.roi)}"></button>`).join('')}</div>
 <div class="between"><small>${ok[0].from}</small><small>${ok.at(-1).from}</small></div>
 <div class="callout" id="trialRead"><b>税后回报最低的一次</b><br>${trialText(worst,x,st.cur)}</div>
 <p class="hint">每格各算一笔，点选可看明细。${skipped?skipped+' 个起点缺资料或本金不够，未计入。':''}${ok[0].interest==null?'未填利息税率，只与本金比较。':''}不同买入日有重叠，各自使用相同的剩余额度，不能把这些结果相加。</p></section>`
}
export function spotScenario(ctx,x,days=1){
 const pos=sizeOrder(ctx,x,ctx.amount-accountEntry(ctx,ctx.amount),x.price,x.fx)
 if(!pos)return {error:'扣掉费用后，买不到最小交易单位'}
 const run=(move=0,fx=1)=>settleAccount(ctx,[scenarioSpot(ctx,x,{...pos,move,fx,days,
  exitHome:ctx.t.home===x.ccy&&ctx.currency!==x.ccy?ctx.home/fx:ctx.home})])
 const base=run()
 if(base.error)return base
 return {base,pos,run,diff:(move,fx=1)=>run(move,fx).balance-base.balance}
}

export function embeddedCost(ctx,x){
 if(!Number.isFinite(x.fee))return '基金费率暂缺。'
 const pos=sizeOrder(ctx,x,ctx.amount-accountEntry(ctx,ctx.amount),x.price,x.fx)
 const rate=pct(x.fee,3,false)
 return (pos?`按当前能买的 ${fmt(pos.quantity,0)} 份算，若平均市值为 ${prices(pos.value,ctx.currency)}，一年 ${rate} 的基金费用约 ${prices(pos.value*x.fee/100,ctx.currency)}。`:'基金年费率为 '+rate+'。')+'费用已从基金净值中扣除，账户不再扣一次。'
}

export function optionNote(a){
 const v=a.scenario?.cash,p=a.position
 if(!v||!p)return ''
 const x=v.legs[0],m=z=>prices(z,v.currency)
 const physical=a.q.listed&&a.q.market!=='KR'
 const text=physical?(p.a.fee.physical?'行权时按约定价格交收股票，再按到期价平掉，计入两笔相应的市场税费。':'已关闭交收股票的额外税费，按合约差额折算。'):a.q.listed?'按现金差额结算。':p.a.fee.coinBridge?'先买币支付，再把收到的币按结算价卖出，计入现货买卖费用。':'按指数价折算收到的币，未额外计入买卖币的费用。'
 const desc=`${text}${!x.exercised&&x.intrinsic>0?'这次的行权差额不够支付交收费用，按放弃行权算。':''} 汇率按当前值，报价和回本价用交易货币，以下是按账户币种折算的结果。`
 return `${a.overBudget?'<p class="callout warn">最小一笔已超过账户本金，仅供核对。</p>':''}
 ${netStatement(v,x.x.symbol,'单独买这一笔 · 税后金额',desc)}
 <p class="hint">这笔交易需要准备 ${m(v.amount)}，含买入价款 ${m(v.invested)} 和入金、买入、持有费用。到期收款再扣结算费和出金费。单独比较时每笔都算转账和固定费，加入组合后这些费用只在整个账户扣一次。持有费按起初价款估计。Greeks 衡量合约价格变化。</p>`
}

export function optionInPlan(a,p){
 if(!a?.netExample)return ''
 const m=z=>prices(z,p.currency,amountDigits(p.currency))
 const path=a.netPath.map(r=>[pct(r.move*100,0),m(r.profit),pct(r.roi*100),m(r.costs),m(r.tax),m(r.total),m(r.balance)])
 const n=a.netExample
 return `<p class="hint">和现货数量相同、期权买入款留作现金的方案比较。期权带来的额外盈亏除以买入成本 ${m(a.cost)}，就是表中的期权净回报。回本价也按这两种方案的到手金额相等来算。</p>
 ${netStatement(n,'','按所选涨跌幅卖出全部持仓','期权按到期价结算，同一标的的现货同步涨跌，其他持仓和汇率保持不变。不假设另有分红。')}
 <details><summary>标的涨跌对整个账户的影响</summary>
 ${table(['标的涨跌','期权增加的净盈亏','期权净回报','全部费用','全部税款','账户净盈亏','账户税后可取'],path)}
 <p>账户合并计算允许抵扣的盈亏，入金和出金各算一次。${a.q.listed&&a.q.market!=='KR'&&p.net.fee.physical?'按行权后立即平掉交收的股票计算，实际行权可能需要另外准备资金或股票。':''}下面的价格敏感度只衡量市价变化，不计个人税费。</p></details>`
}

export const netHistoryNote=h=>'税后试算也套用了每段交易货币和计税币种相对账户货币的实际汇率变化。'+(h.skipped?h.skipped+' 段资料不全，已略过。':'')
export const netHistoryHeaders=e=>e.cash?['交易货币涨跌','过程费用','税款','可取回 · '+e.cash.currency]:[]
export const netHistoryCells=(e,row)=>e.cash?[pct((row.fx-1)*100),...[row.costs,row.tax,row.balance].map(n=>prices(n,e.cash.currency))]:[]
