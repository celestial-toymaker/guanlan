import {amountDigits,prices,fmt,pct,CUR,esc,kv,metric,icon,positive} from './base.js'
import {outcome} from './option-analysis.js'
import {optionInPlan} from './net-view.js'
import {optionRisk} from './portfolio-net.js'
import {listedProblem} from './listed-analysis.js'
import {table} from './rating.js'
import {shortName,quoteLabel,settlement,linked} from './listed-view.js'

export function fxBetween(model,source,target){
 const fx=c=>c==='USD'?1:model.method.fx[c]?.value
 if(source===target)return 1
 const a=fx(source),b=fx(target)
 return a>0&&b>0&&Number.isFinite(b/a)?b/a:null
}
export function accountGreeks(op,sameQty=0){
 const {rate,quantity,q}=op,scale=rate*quantity*q.size
 const out=Object.fromEntries(['delta','gamma','theta','vega','rho','dayChange'].map(k=>[k,q.model[k]*scale]))
 return {...out,optionDelta:out.delta,delta:out.delta+sameQty*rate}
}
export function listedPosition(plan,p){
 const a=plan.op,{q,quantity,rate}=a,scale=quantity*rate,unit=CUR[q.ccy],c=p.currency
 const cash=x=>prices(x,c,amountDigits(c)),change=x=>prices(x,c,Math.abs(x)<.01?6:4)
 const spot=plan.lines.find(z=>z.x.symbol===q.asset)
 const risk=accountGreeks(a,spot?.quantity||0)
 const path=a.netExample?[]:[-.2,-.1,-.05,0,.05,.10,.20].map(m=>{
  const v=outcome(q,m,p.cost),result=+((v.received*scale).toFixed(amountDigits(c)))-a.cost,all=result+(spot?.value||0)*m
  return [pct(m*100,0),cash(result),pct(v.roi*100),cash(all),pct(100*all/p.amount)]
 })
 const ret=100*a.scenario.roi
 return `<div class="positionOption">
 <div class="between"><h3>${esc(shortName(q))}</h3><a class="external" href="${linked(q,p.move)}">查看这份合约 ${icon('arrow-right',14)}</a></div>
 <p>${a.manual?'按指定合约试算。':'这份合约和现货一起比较后入选。'}${esc(a.note)} 假设 ${q.asset} 到期${q.side==='put'?'跌':'涨'} ${p.move}%，${a.netExample?'加上期权后，税后可取金额比不买期权时':'这笔期权'}${a.netExample?(a.profit>=0?'多':'少'):(a.profit>=0?'赚':'亏')} <b>${cash(Math.abs(a.profit))}</b>，收益率 <b class="${positive(ret)}">${pct(ret)}</b>，相当于总本金的 ${pct(100*a.profit/p.amount)}。</p>
 ${q.basis==='ask'?'<p class="callout warn">只有卖方报价，没有可核实的买价，可能无法提前卖出。变化率按卖价估算。</p>':listedProblem(q)?`<p class="callout warn">${esc(listedProblem(q))}。以当前买价卖回，价款会少 ${cash((q.ask-q.bid)*q.size*scale)}。</p>`:''}
 <div class="metrics">${metric('买入 '+quantity+' 张',cash(a.value),'每张 '+fmt(q.size,0)+' 股 · 另付 '+cash(a.fee))}
 ${metric('到期回本价',a.even==null?'无法回本':prices(a.even,q.ccy),a.even==null?'':pct((a.even/q.S-1)*100))}
 ${metric(a.netExample?'买入和持有成本':'最多亏掉',cash(optionRisk(a)),a.hist?'过去 '+a.hist.n+' 段中有 '+a.hist.zeros+' 段全损':'没有足够历史记录','loss')}</div>
 <p>${settlement(q,quantity)}${a.netExample?'到期收款折回账户币种，不保留新股票。':'行权后的新持仓和资金没有计入本次分配。'}</p>
 <p class="hint">${esc(quoteLabel(q))} · ${esc(q.source)}。${q.askSize?'卖方第一档 '+q.askSize+' 张。':'卖方数量未提供，只按一张试算。'}${q.ccy!==c?'按 1 '+unit+' 换 '+fmt(rate,6)+' '+CUR[c]+' 计算，假设汇率不变。':''}${a.netExample?'按组合税费设置重新结算。':'只计本次买入费用和列明的行权费。'}到期不续买。</p>
 ${a.netExample?optionInPlan(a,p):`<details><summary>到期时对整个账户的影响</summary><p>只让 ${q.asset} 变动，${spot?'同一标的的 '+spot.quantity+' 股也按相同幅度涨跌，':''}其他持仓不变。已扣期权买入费用。未计证券过户费用与税款。</p>
 ${table(['标的涨跌','期权盈亏','期权收益率','账户增减','占总本金'],path)}
 <p>在所选条件下，期权的到期净价值为 ${cash(a.payout)}，总买入成本为 ${cash(a.cost)}。</p></details>`}
 <details open><summary>按持有数量计算的五项价格变化</summary>
 <p>${q.asset} 上涨 1 ${unit}时，期权本身约变化 ${change(risk.optionDelta)}。${spot?'合计同一标的的 '+spot.quantity+' 股后，账户约变化 '+change(risk.delta)+'。':''}其余持仓和汇率不变。</p>
 ${kv('标的涨 1 '+unit+'，账户约变化 · Delta',change(risk.delta))}
 ${kv('每再涨 1 '+unit+'，上一项约增加 · Gamma',change(risk.gamma))}
 ${kv('此刻每天约变化 · Theta',change(risk.theta))}
 ${kv('过完一天重新估价的价差',change(risk.dayChange))}
 ${kv('波动率升 1 个百分点 · Vega',change(risk.vega))}
 ${kv('利率升 1 个百分点 · Rho',change(risk.rho))}
 <p class="hint">每次只改一个条件，期权按 ${quantity} 张 × ${q.size} 股折算。只有第一项加上了同一标的的现货数量。利率变化对其他资产的影响另列。</p></details></div>`
}
