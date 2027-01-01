// One optional, fully paid long option. No synthetic historical fills, leverage or selling.
import {amountDigits,prices,fmt,pct,CUR,esc,kv,metric,external,opt,btn,icon,positive} from './base.js'
import {outcome,sideName,quoteTime,direction,restrictions,DAY} from './option-analysis.js'
import {optionsAccess} from './investor.js'
import {contractPrice,dayChange} from './pricing.js'
import {table} from './rating.js'
import {isCoin,listedEntry,listedProblem,marketFromSymbol,defaultListedExpiry} from './listed-analysis.js'
import {listedPosition,fxBetween} from './listed-position.js'
import {shortName} from './listed-view.js'
import {eligibleContracts,optionBudget} from './contracts.js'
import {optionPosition as ticket} from './cash-ledger.js'
import {optionInPlan} from './net-view.js'
import {optionRisk} from './portfolio-net.js'
export {findOption} from './contracts.js'
export {prepareAllocation,finalizeAllocation} from './joint.js'

export function contractSummary(p,model,quotes,now=Date.now()){
 if(!p.kinds.includes('期权')||isCoin(p.underlier)||!p.optionId)return ''
 const q=quotes.find(x=>x.id===p.optionId&&x.asset===p.underlier&&(p.optionSide==='both'||x.side===p.optionSide))
 if(!q)return '<div class="callout warn">原合约的报价暂不可用，请在期权设置中重新选择。</div>'
 const entry=listedEntry(q,p.cost>=0&&p.cost<100?p.cost:0),cost=entry.cost
 const currency=CUR[p.currency]?p.currency:q.ccy
 const rate=fxBetween(model,q.ccy,currency)
 const position=p.net&&ticket(p.net,q,entry,q.min,rate)
 const debit=position?position.cost+position.carry:cost*rate
 const cap=optionBudget(p),money=x=>prices(x,currency,amountDigits(currency))
 const budget=p.amount>0&&p.limit>=0&&p.currency&&p.budget>0&&rate
 const deny=listedProblem(q,now,false)||optionsAccess({...p,enabled:true})||
  (p.term==='short'&&q.expiry-now>31*DAY?'到期日超过短期计划的 31 天。':'')
 const note=deny||position?.error||(budget&&debit>cap?`按当前条件，期权最多可用 ${money(cap)}，还不够买一张。`:
  p.enabled?'已确认交易权限。生成组合后可查看这笔期权对账户的影响。':'请在期权设置中确认交易权限和全损风险。')
 return `<div class="contractPreview between"><div><strong>已选合约　${esc(shortName(q))}</strong>
 <p>每张 ${q.size} 股，${position?position.error?'税费条件不完整':'买入并持有一张需 '+money(debit)+'，账户固定费另计':`买入一张最多亏 ${prices(cost,q.ccy,amountDigits(q.ccy))}${currency!==q.ccy&&rate?'（约 '+money(cost*rate)+'）':''}`}。${esc(note)}</p></div>
 ${btn('focusOption','查看期权设置','arrow-right','ghost')}</div>`
}

export const optionDefaults={underlier:'AUTO',optionSide:'both',optionExpiry:'',optionId:'',move:'10',budget:'2',enabled:false,optionRule:'compare',opWindow:'31'}
export const expiryDates=(all,p)=>[...new Set(eligibleContracts(all,p).map(q=>String(q.expiry)))].sort((a,b)=>+a-+b)
const dayISO=t=>new Date(Number(t)).toISOString().slice(0,10)
export function optionForm(p,all,directory=[],get=()=>null){
 const stock=!isCoin(p.underlier),auto=p.underlier==='AUTO'
 const list=directory.filter(t=>t.count||t.series).sort((a,b)=>a.asset.localeCompare(b.asset))
 const underlier=`<label class="field">标的<select name="underlier">${opt({AUTO:'可买的股票和 ETF'},p.underlier)}${['US','ETF','HK','KR'].map(k=>{
  const rows=list.filter(x=>(x.kind==='ETF'?'ETF':x.market)===k)
  const options=Object.fromEntries(rows.map(x=>[x.asset,x.asset+' · '+(get(x.asset)?.name||x.kind)+(x.models?'':' · 暂无报价')]))
  return rows.length?`<optgroup label="${({US:'美股',ETF:'ETF',HK:'港股',KR:'韩股'})[k]}">${opt(options,p.underlier)}</optgroup>`:''
 }).join('')}${stock&&!auto&&!list.some(t=>t.asset===p.underlier)?opt({[p.underlier]:p.underlier+' · 暂无报价'},p.underlier):''}<optgroup label="数字货币">${opt({BTC:'比特币',ETH:'以太币'},p.underlier)}</optgroup></select></label>`
 const select=(k,text,choices)=>`<label class="field">${text}<select name="${k}">${opt(choices,p[k])}</select></label>`
 const expiry=expiryDates(all,p)
 const contracts=eligibleContracts(all,p)
 const preferred=stock&&contracts.length?String(defaultListedExpiry(contracts,Date.now(),p.term==='short')):expiry[0]
 const series=contracts.filter(q=>String(q.expiry)===(p.optionExpiry||preferred)).sort((a,b)=>a.K-b.K)
 const unavailable=p.optionId&&!series.some(q=>q.id===p.optionId)
 const restriction=optionsAccess({...p,enabled:true})
 const size=Number(String(p.amount).replace(/[,\s，]/g,''))*Number(p.budget)/100
 const chosen=series.find(x=>x.id===p.optionId)
 const link='#options/'+(chosen?chosen.id+'/'+p.move:auto?'':p.underlier)
 const renew=auto||stock&&marketFromSymbol(p.underlier)==='KR'?'':btn('renewChain','更新报价','refresh-cw','ghost')
 const range=select('opWindow','距到期时间',{'31':'14 至 31 天',...(p.term==='short'?{}:{'62':'32 至 62 天','93':'63 至 93 天'})})
 return `<div class="optionSetup" id="optConfig">
 <div class="between"><h3>期权和现货一起选</h3>${renew}</div>
 <p class="hint">只买入，最多持有一种合约。期权可能亏掉全部买入成本。</p>
 ${!p.optionId?select('optionRule','期权是否必须入选',{compare:'一起比较，也可以不买',require:'只选含期权的方案'}):'<p class="hint">已指定合约，只比较包含它的配法，同时列出不买的结果。</p>'}
 ${underlier}
 <div class="pairFields">${select('optionSide','方向',{both:'两个方向都看',call:'看涨',put:'看跌'})}
 ${auto?range:select('optionExpiry','到期日',{'':(stock?'自动选择':'最近一期')+(preferred?' · '+dayISO(preferred):''),...Object.fromEntries(expiry.map(k=>[k,dayISO(k)])),...(p.optionExpiry&&!expiry.includes(p.optionExpiry)?{[p.optionExpiry]:'原到期日暂无可用报价'}:{})})}</div>
 ${auto?'':select('optionId','合约',{'':'比较同日合约',...Object.fromEntries(series.map(q=>[q.id,stock?sideName(q)+' '+prices(q.K,q.ccy)+' 行权 · 一张 '+prices(q.ask*q.size+q.fees,q.ccy)+(listedProblem(q,Date.now(),false)?' · 暂不可用':listedProblem(q)?' · 仅手选':''):q.id])),...(unavailable?{[p.optionId]:'原合约暂无报价'}:{})})}
 <div class="pairFields">${select('move','另看涨跌幅',{'5':'5%','10':'10%','20':'20%'})}
 <label class="field">最多用本金的（%）<input inputmode="decimal" name="budget" value="${esc(p.budget)}"></label></div>
 <p class="hint">涨跌幅用来看一个例子，不影响哪份合约入选。</p>
 ${stock&&chosen?`<div class="signedContract"><strong>${esc(chosen.asset)} · ${sideName(chosen)}</strong><p>${chosen.expiryDay} 到期 · 每张 ${chosen.size} 股。按卖价买一张需 ${prices(chosen.ask*chosen.size+chosen.fees,chosen.ccy)}，还要计入你填写的费用。</p>${listedProblem(chosen)?`<p class="loss">${esc(listedProblem(chosen,Date.now(),false)||listedProblem(chosen))}。${!chosen.bid?'目前看不到愿意接手的买家。':''}</p>`:''}</div>`:''}
 <p class="hint" id="optLimit">${size>0&&CUR[p.currency]?'按所填比例最多用 '+prices(size,p.currency)+'。':''}上限为 5%，还受可接受亏损限制。${stock?'按整张计算。缺少卖方数量时只试算一张。':'买入数量不超过卖方挂单量。'}</p>
 ${restriction?`<p class="hint loss">${esc(restriction)}</p>`:''}
 ${!auto&&!series.length?'<p class="hint loss">未取得这一组报价，可以查看期权分析或先试算其他资产。</p>':''}
 <label class="check consent"><input type="checkbox" name="enabled" ${restriction?'disabled':p.enabled?'checked':''}>我已确认账户能交易${auto?'所选市场的股票和 ETF 期权':'这类期权'}，也能接受买入成本全部亏掉。</label>
 <div class="links">${stock?'':external(restrictions,'地区限制')}<a href="${esc(link)}" class="external">查看期权分析 ${icon('arrow-right',14)}</a></div></div>`
}
export function optionPosition(plan,p){
 const a=plan.op
 if(!a)return plan.optionReason?`<div class="callout warn"><b>本次没加入期权</b>　${esc(plan.optionReason)} <a href="#options/${encodeURIComponent(p.optionId||(p.underlier==='AUTO'?'AAPL':p.underlier))}/${p.move}" class="external">查看合约</a></div>`:''
 if(a.q.listed)return listedPosition(plan,p)
 const {q,quantity,rate}=a,c=p.currency,scale=quantity*rate,model=contractPrice(q)
 const cash=v=>prices(v,c,amountDigits(c)),num=v=>prices(v,c,Math.abs(v)<.01?6:4)
 const same=plan.lines.find(l=>l.x.symbol===q.asset+'-USD')
 const combined=rate*(quantity*model.delta+(same?.quantity||0))
 const path=a.netExample?[]:[-.2,-.1,-.05,0,.05,.10,.20].map(move=>{
  const v=outcome(q,move,p.cost),profit=v.profit*scale,spot=move*(same?.value||0)
  return [pct(move*100,0),cash(profit),pct(100*v.roi),cash(profit+spot),pct(100*(profit+spot)/plan.amount)]
 })
 const raw=100*a.scenario.roi
 return `<div class="positionOption">
 <div class="between"><h3>${esc(q.id)} · ${sideName(q)}</h3><a class="external" href="#options/${q.id}/${p.move}">查看这份合约 ${icon('arrow-right',14)}</a></div>
 <p>${a.manual?'按指定的合约试算。':'把这份合约和现货一起比较后入选。'}${esc(a.note)}如果 ${q.asset} 到期${direction(q)>0?'涨':'跌'} ${p.move}%，${a.netExample?'加上期权后，税后可取金额比不买期权时':'这笔期权扣费后'}${a.netExample?(a.profit>=0?'多':'少'):(a.profit>=0?'赚':'亏')} <b>${cash(Math.abs(a.profit))}</b>，期权净收益率 <b class="${positive(raw)}">${pct(raw)}</b>，相当于全部本金的 ${pct(100*a.profit/plan.amount)}。</p>
 <div class="metrics">${metric('买入 '+quantity+' 份',cash(a.value),'另付费用 '+cash(a.fee))}${metric('回本结算价',a.even==null?'无法回本':prices(a.even),a.even==null?'':pct(100*(a.even/q.S-1)))}${metric(a.netExample?'买入和持有成本':'可能全部亏掉',cash(optionRisk(a)),'过去 '+(a.hist?.n||0)+' 段中有 '+(a.hist?.zeros||0)+' 段全损','loss')}</div>
 <p class="hint">报价时间 ${quoteTime(q.timestamp)}。${dayISO(q.expiry)} 到期后按现金处理，不自动续买。${c!=='USD'?'按报价时币价换算美元，再用 '+fmt(rate,6)+' '+CUR[c]+' / 美元换算，假设汇率不变。':''}实际交易用 ${q.asset} 结算。买入数量不超过卖方第一档挂出的 ${q.askSize} 份。</p>
 ${a.netExample?optionInPlan(a,p):`<details><summary>到期时对整个账户的影响</summary>
 <p>只让 ${q.asset} 变动，${same?'同种现货按相同比例变动，':''}其他持仓按原价不动。表中已扣期权费用，其他持仓的买入费用不重复列入。</p>
 ${table(['标的涨跌','期权净盈亏','期权收益率','账户增减','占总本金'],path)}
 <p>按所选涨跌幅算，到期拿回 ${cash(a.payout)}，与买入成本 ${cash(a.cost)} 比较。收益率按取整前的金额计算，单项金额四舍五入后可能相差一个最小货币单位。</p></details>`}
 <details><summary>按持有数量计算的五项价格变化</summary>
 <p>仅重估这份期权和同种现货，费用不再重复扣除。${same?'本组合还持有 '+same.quantity+' 枚 '+q.asset+'。假设现货和指数价同步变动。':''}</p>
 ${kv('标的涨 1 美元，账户约变化 · Delta',num(combined))}
 ${kv('标的再涨 1 美元，上一项约增加 · Gamma',num(model.gamma*scale))}
 ${kv('此刻每天变化 · Theta',num(model.theta*scale))}
 ${kv('过完一天重算的价差',num(dayChange(model)*scale))}
 ${kv('波动率升 1 个百分点 · Vega',num(model.vega*scale))}
 ${kv('隐含利率升 1 个百分点 · Rho',num(model.rho*scale))}
 <p>每次只改变一项，价格变化按买入的 ${quantity} 份和本次汇率折算。其余持仓没有计入这五项。</p></details></div>`
}
