import {fmt,esc,prices,pct,positive,CUR,MARKET,metric,tag,kv,external,icon,day,amountDigits} from './base.js'
import {fourScores} from './asset-view.js'
import {assess,shortlist,sideName,resultAt,spread,validBook} from './option-analysis.js'
import {listedProblem,modelReady,usableAsk} from './listed-analysis.js'
import {contractPrice} from './pricing.js'
import {payoffPlot,changeLabel} from './option-view.js'
import {table} from './rating.js'

import {taxNotice,optionNote,netHistoryCells,netHistoryHeaders,netHistoryNote} from './net-view.js'
const ret=x=>Number.isFinite(x)?`<b class="${positive(x)}">${pct(x*100)}</b>`:'—'
const money=(q,v,places=amountDigits(q.ccy))=>prices(v,q.ccy,places)
export const per=(q,v)=>money(q,v,q.ccy==='HKD'&&Math.abs(v*100-Math.round(v*100))>1e-8?3:amountDigits(q.ccy))
const quoted=(q,x)=>x>0?per(q,x):'—'
const units=q=>q.ccy==='KRW'?'韩元':CUR[q.ccy]
const cover=q=>q.side==='put'?'看跌':'看涨'
export const shortName=q=>`${q.asset} · ${q.expiryDay} · ${cover(q)} ${per(q,q.K)}`
export const quoteLabel=q=>q.asof?String(q.asof).replace('T',' ').slice(0,16)+(q.market==='HK'?' 香港时间':' 韩国时间'):q.date+' 美国交易日'
export function linked(q,target=10){
 return `#options/${encodeURIComponent(q.id)}/${target}`
}
export function compareListed(books,history,base,target,now=Date.now(),selected='',expanded=false,account=null){
 const all=books.filter(q=>q.asset===base.asset&&q.side===base.side&&q.expiry===base.expiry).sort((a,b)=>a.K-b.K)
 const regular=all.filter(q=>q.featured!==false)
 // An additional strike may be the only usable market for a thinly
 // traded expiry. Show it without changing the automatic selection set.
 const quality=q=>!listedProblem(q,now,false)?(q.bid>0?0:1):modelReady(q)?2:usableAsk(q)?3:4
 const best=all.reduce((a,q)=>quality(q)<quality(a)||quality(q)===quality(a)&&Math.abs(q.K-q.S)<Math.abs(a.K-a.S)?q:a,base)
 const extra=regular.every(q=>quality(q)>quality(best))?best:null
 const shown=all.filter(q=>!regular.length||q.featured!==false||q.id===selected||q===extra||expanded)
 const group=shortlist(regular,history,base,target/100,0,now,account)
 const rows=shown.map(q=>{
  const a=group.rows.find(x=>x.q.id===q.id)
  return a||(usableAsk(q)?assess(q,history,target/100,0,now,account):{q,problem:listedProblem(q,now)})
 })
 return {...group,rows,all,expanded,personal:!!account}
}

export function quotePanel(a,pick,target){
 const {q,scenario:e,even,hist:h,scores}=a,put=q.side==='put',move=changeLabel(q,target/100)
 const blocked=listedProblem(q,Date.now(),false),wide=validBook(q)&&spread(q)>.08
 const net=!!e?.cash,cost=money(q,e?.cost),atRest=e?resultAt(a,0):null
 const unit=units(q),gap=q.last>0&&e?(q.ask-q.last)*q.size:null
 const blind=validBook(q)?(q.ask-q.bid)*q.size:null
 const heading=`<div class="between listedTitle"><div><h2>${per(q,q.K)} ${sideName(q)}期权</h2>
 <small>${q.expiryDay} 到期 · 每张 ${q.size.toLocaleString('en-US')} 股 · ${q.style==='american'?'可提前行权':'只在到期时结算'}</small></div>
 ${!blocked&&!a.netIssue&&!a.overBudget?`<a class="btn primary" href="#portfolio/${encodeURIComponent(q.id)}/${target}">加入组合试算 ${icon('arrow-right',15)}</a>`:tag('仅查看行情')}</div>`
 const alert=blocked?`<div class="callout warn">${esc(blocked)}。暂不加入组合。${e?'以下按这份卖方报价试算。':'没有有效卖价，暂不计算买入收益。'}</div>`:''
 const costs=`<div class="metrics listedMetrics">
 ${metric('买入用卖价',quoted(q,q.ask),'每股 · '+unit,'blue')}
 ${metric('卖出看买价',quoted(q,q.bid),blind!=null?'来回差 '+money(q,blind)+' / 张':'买卖盘不完整')}
 ${metric('上次成交',quoted(q,q.last),gap!=null&&Math.abs(gap)>.005?'一张比上次成交'+(gap>0?'贵 ':'便宜 ')+money(q,Math.abs(gap)):gap===0?'与卖价相同':'仅供对照')}
 ${metric('标的价格',per(q,q.S),q.asset+' · '+q.date)}</div>`
 const note=`<details><summary>报价来源、买入费用和行权</summary>
 ${kv('来源与行情日期',esc(q.source)+' · '+esc(quoteLabel(q)))}
 ${kv('取回时间',esc(q.fetched.replace('T',' ').slice(0,19))+' UTC')}
 ${kv('当天成交',q.volume==null?'未提供':fmt(q.volume,0)+' 张')}
 ${kv((q.market==='HK'?'前一交易日':'')+'未平仓合约',q.openInterest==null?'未提供':fmt(q.openInterest,0)+' 张')}
 ${kv('买卖差价占中间价',blind==null?'—':pct(spread(q)*100,2,false))}
 ${kv('买入一张的价款',e?money(q,e.premium):'—')}
 ${kv('合约列明的每张买入费',money(q,q.fees))}${kv('合约列明的每张行权费',money(q,q.exerciseFee))}
 <p>${q.market==='US'?'Nasdaq 提供延迟报价，日期取随期权链发布的标的交易日。未提供每一档的挂单数量或每一条报价的精确时间。仅纳入核对过标准代码的合约。':q.market==='HK'?'港交所数据至少延迟 15 分钟。交易费按第 '+q.tier+' 级计算。买卖盘没有挂单量。':'报价来自本机导入的券商记录，标的价格取同日收盘。两者可能存在时间差。'} 实际可成交价格和数量会变。${net||a.netIssue?'报价和每张合约的基础收费按交易货币列示。个人试算另计已设置的交易和交收费用。':(q.market==='HK'?'未计股票过户时的印花税和其他收费。':'未取得账户的实际费率，未另加交易所与券商费用。')+'组合里可以补填买入和换汇费用。收益未扣个人税款。'}</p>
 <p>${settlement(q,1)}</p>
 <div class="links">${external(q.url,q.imported?'券商字段说明':'原始报价')}${external(q.detail,'港交所合约页')}${external(q.underlyingUrl,'标的价格')}${external(q.spec,'合约规格与结算')}</div>
 </details>`
 if(!e)return heading+alert+(a.netIssue?taxNotice({error:a.netIssue},q.asset):'')+costs+note
 const notes=['历史试算盈利次数','按历史亏损幅度','到期'+move+'时','按买卖差价']
 return heading+alert+`${fourScores(scores.map((v,i)=>({...v,note:notes[i]})))}
 <div class="opChoice"><div><small>${q.asset} 到期${move} · 一张的${net?'税后':''}盈亏</small>
 <h2 class="${positive(e.profit)}">${e.profit>=0?'赚':'亏'} ${money(q,Math.abs(e.profit))}</h2>
 <p>${net?'买一张需准备 '+cost:'花 '+cost+' 买一张'}。到期价为 ${per(q,e.terminal)} 时，${net?'扣掉费用和税款，能取回':'行权差额扣费后值'} ${money(q,e.received)}。</p></div>
 <div><small>在这个条件下的${net?'税后':''}收益率</small><strong class="${positive(e.roi)}">${pct(e.roi*100)}</strong><small>${net?'按需准备的金额':'按买入成本计算'} · 不年化</small></div></div>
 <div class="metrics listedMetrics">${metric(net?'一张需准备':'一张成本',cost,net?'已计买入和持有费用':fmt(q.size,0)+' 股 × '+per(q,q.ask)+(q.fees?' ＋ 买入费':''))}
 ${metric('到期回本价',even==null?'无法回本':per(q,even),even==null?'收款不足以回本':pct((even/q.S-1)*100)+' · 相对现价','blue')}
 ${metric('价格不变的收益率',pct(atRest.roi*100),'到期盈亏 '+money(q,atRest.profit),positive(atRest.roi))}
 ${metric(net?'到期无收款时亏掉':'最多亏掉',cost,net?'含持有费用':'占买入成本 100%','loss')}</div>
 <p class="riskText"><b>${put?'跌得不够也会亏':'涨得不够也会亏'}</b> 到期价${put?'不低于':'不高于'} ${per(q,q.K)} 时，买入成本全部亏掉。${h?'把过去 '+h.n+' 段涨跌套进来，有 '+h.zeros+' 段全亏，收益率中位数为 '+pct(h.median*100)+'。':''}</p>
 ${q.basis==='ask'?'<div class="callout warn">只有卖方报价，目前没有买方接手。提前卖出可能很难，波动率和价格变化按卖价估算，只供手动试算。</div>':''}${wide?`<div class="callout warn">买卖差价占中间价的 ${pct(100*spread(q),1,false)}。按当前买价马上卖回，一张价款要少 ${money(q,blind)}。这份合约不会自动入选。</div>`:''}
 ${costs}
 <p class="hint">${settlement(q,1)}</p>
 ${pick?pick===a?`<p class="listedPick">${tag('同组优先','blue')} 到期${move}时，这张合约在收益和过去的亏损幅度之间得分最高。涨跌幅由你设定，实际收益取决于到期价格。</p>`:`<p>到期${move}时，同组优先看 <a class="external" href="${linked(pick.q,target)}">${per(q,pick.q.K)} ${sideName(q)}期权</a>。按这一假设，收益率为 ${ret(pick.scenario.roi)}。</p>`:`<p class="hint">本组暂不推荐。常用行权价里，没有合约同时通过报价、历史和盈利检查。下方的挑选规则列出了各份合约的原因。</p>`}
 ${optionNote(a)}${note}
 <details><summary>四项分数的依据</summary><p>过去表现看按今天的买入成本和合约条款，代入过去的涨跌后有多少次能赚钱。风险控制看每次亏掉多少，保本或赚钱记 100 分，亏 60% 记 40 分，最后取平均。完整记录不足 12 段或最近的价格已过期时，这两项留空。</p>
 <p>未来投资价值只针对到期${move}的假设。${net?'用税后可取金额除以这笔金额和起初准备的钱之和':'用行权差额扣费后的价值除以这笔价值和买入成本之和'}，再乘 100。回本时是 50 分。交易便利性用 100 ÷（1 ＋ 买卖差价占中间价的比例 ÷ 2%）。这些分数不与股票或 ETF 混排。</p></details>`
}

export function settlement(q,quantity){
 if(q.market==='KR')return '到期按差额现金结算，金额按韩元计算。'
 const shares=q.size*quantity
 return '行权要交收证券。'+(q.side==='put'?'行权时需交出 '+fmt(shares,0)+' 股。':'行权买入 '+fmt(shares,0)+' 股需准备 '+money(q,q.K*shares)+'。')+'这里按到期时的价格折算差额，未模拟行权后继续持股。'
}

export function comparison(group,a,target){
 const q=a.q
 return `<section class="panel padded" id="listedComparison"><div class="between"><h2>同一天到期的${cover(q)}合约</h2>${group.expanded||group.rows.length<group.all.length?`<button class="btn ghost" type="button" data-do="listedRange" aria-expanded="${group.expanded}">${group.expanded?'收起至常用行权价':'查看全部 '+group.all.length+' 个行权价'} ${icon(group.expanded?'chevron-up':'chevron-down',15)}</button>`:tag(group.rows.length+' 个行权价')}</div>
 <div class="scroll listedStrikes"><table class="dataTable optionsTable"><thead><tr><th>行权价</th><th>买价 / 卖价</th><th>${group.personal?'一张需准备':'一张成本'}</th><th>到期${changeLabel(q,target/100)}时${group.personal?'税后回报':''}</th><th>回本涨跌幅</th><th>历史全损</th><th>查看</th></tr></thead>
 <tbody>${group.rows.map(v=>`<tr class="${v.q.id===q.id?'chosen':''}"><td>${per(q,v.q.K)} ${group.pick===v?tag('优先','blue'):''}</td><td>${quoted(q,v.q.bid)} / ${quoted(q,v.q.ask)}</td>
 <td>${money(q,v.scenario?.cost)}</td><td>${ret(v.scenario?.roi)}</td><td>${v.even!=null?pct((v.even/v.q.S-1)*100):'—'}</td><td>${v.hist?v.hist.zeros+' / '+v.hist.n:'—'}</td>
 <td><a class="link" aria-label="查看 ${v.q.id}" href="${linked(v.q,target)}">${v.q.id===q.id?'当前':'切换'}</a></td></tr>`).join('')}</tbody></table></div>
 <details><summary>挑选规则和未入选原因</summary>
 <p>只在同一标的、到期日和方向的常用行权价里挑选。其他行权价可手动试算。要求买卖差价不超过中间价的 8%，有成交、持仓或双方挂单数量，能从买卖中间价推算波动率，还有至少 12 段历史可比较。报价到下一交易日收盘失效。行情有延迟，成交价和可买数量都会变。</p>
 <p>目标实现后仍有盈利的合约，用利润占到期净价值的比例，乘以历史试算里平均保住的本金比例。数值越高，越符合本次条件。两者接近时优先看差价小的合约。门槛由观澜设定。</p>
 ${group.rows.map(v=>kv(per(q,v.q.K),esc(v.problem||(v.merit>0?'比较值 '+fmt(v.merit,4):'历史试算里每次都亏掉了本金')))).join('')}</details></section>`
}

export function listedRisk(a){
 const {q,scenario:e,hist:h}=a
 if(!e)return ''
 return `<section class="panel padded"><div class="expiryGrid">${payoffPlot(a)}
 <div><h3>一张合约的${e.cash?'税后':''}到期结果</h3>${table(['标的涨跌','到期价格','盈亏','收益率'],[-.2,-.1,-.05,0,.05,.1,.2].map(move=>{
 const v=resultAt(a,move)
 return [pct(move*100,0),per(q,v.terminal),money(q,v.profit),ret(v.roi)]
 }))}</div></div>
 <p class="hint">${e.cash?'到期税后回报 =（可取金额 − 起初准备的钱）÷ 起初准备的钱。汇率不变，税和交收费用随到期价重算。':'到期收益率 =（每股行权差额 × '+q.size+' 股 − 行权费 − 买入成本）÷ 买入成本。'}没有行权价值时可以放弃。提前卖出时，收益还取决于当时的买价。</p></section>
 <section class="panel padded"><div class="between"><h2>${e.cash?'按当前税费回看过去的涨跌':'按这次买入成本回看过去的涨跌'}</h2>${h?tag(h.n+' 段 · 每段约 '+h.length+' 天'):''}</div>
 ${h?`<div class="metrics">${metric('赚钱次数',h.wins+' / '+h.n,'按到期差额计算') }${metric('全部亏掉',h.zeros+' / '+h.n,'没有净收款','loss')}
 ${metric('中间一次的收益率',pct(100*h.median),'中位数',positive(h.median))}
 ${metric('平均收益率',pct(100*h.average),'去掉最好一次 '+pct(h.withoutBest==null?null:100*h.withoutBest),positive(h.average))}</div>
 <p>${day(h.first)} 至 ${day(h.last)}，按${units(q)}收盘价计算。最差的一成时间段平均回报为 ${ret(h.tail)}。${e.cash?netHistoryNote(h):''}这里用标的历史涨跌试算同一合约，到期条款和今天的成本保持不变。历史上实际买卖这份期权的盈亏可能完全不同。</p>
 <details><summary>逐段核对价格与收益率</summary><p>从最近一天起往回取不重叠的时间段。起点休市就往前找最近的收盘日，这份合约最多放宽 ${Math.min(5,Math.max(1,Math.floor(.2*q.D)))} 天。使用经过拆股调整的标的收盘价，不把股息加到持有期权的收益里。</p>
 <div class="excluded">${table(['起点','终点','起始价格','结束价格','标的涨跌',...netHistoryHeaders(e),'到期收益率'],h.rows.map(x=>[day(x.start),day(x.end),per(q,x.from),per(q,x.to),pct(x.move*100),...netHistoryCells(e,x),ret(x.roi)]))}</div>
 ${external(h.url,'历史收盘价')}</details>`:'<p>暂时缺少标的同期价格，历史结果留空。</p>'}</section>`
}

export function listedGreeks(q){
 if(!modelReady(q))return ''
 const p=q.model,unit=units(q),american=q.style==='american',euro=contractPrice(q)
 const change=(v,precision=4)=>money(q,v,precision)
 const method=!american?'欧式合约用包含连续派息的 Black–Scholes–Merton 公式计算。':q.analytic?
  '这份美式看涨期权按没有派息、利率为正计算。提前行权没有额外价值，可以直接用到期行权的精确公式。':
  '美式期权按每个时点的立即行权价值与继续持有价值取高值。用 '+esc(q.engine)+' 的 Black–Scholes–Merton 有限差分引擎计算，时间方向 '+q.grid[0]+' 步，价格方向 '+q.grid[1]+' 点，初始阻尼 2 步。'+(q.refined?'这份报价接近行权的价值或对网格较敏感，已加密网格并核对两次结果。':'')
 const row=(text,key,v,prec=5)=>[text,key,change(v,prec),change(q.size*v,Math.max(3,prec-2))]
 const desc=[
 row('标的涨 1 '+unit+'，合约约变化','Delta',p.delta),
 row('标的再涨 1 '+unit+'，上一项约增加','Gamma',p.gamma,8),
 row('其他条件不变，此刻每天约变化','Theta',p.theta),
 row('波动率升 1 个百分点，合约约变化','Vega',p.vega),
 row('利率升 1 个百分点，合约约变化','Rho',p.rho)]
 return `<section class="panel padded"><div class="between"><h2>价格变化对这张合约的影响</h2>${tag('Greeks · '+unit)}</div>
 <p>${q.asset} 涨 1 ${unit}，按现在的条件，一张合约约${p.delta<0?'少':'多'} <b>${change(Math.abs(p.delta)*q.size,2)}</b>。股价和波动率都不动，过完一天再算，一张约${p.dayChange<0?'少':'多'} <b>${change(Math.abs(p.dayChange)*q.size,3)}</b>。</p>
 ${table(['只改变一项','名称','每股','一张 · '+q.size+' 股'],desc)}
 <p class="hint">各项表示此刻的变化速度。过完一天的价差用剩下 ${q.D-1} 天重新估价，临近到期时可能与表中的速度相差很大。股价变化很大时，请看上面的到期盈亏。</p>
 <div class="metrics">${metric(q.basis==='ask'?'卖方报价':'买卖中间价',change(q.mark,4),'每股 · 用于估价')}
 ${metric('反推的年波动率',pct(q.sigma*100,2,false),'隐含波动率')}
 ${metric('参考年利率',pct(q.ratePct,3,false),esc(q.rateDate))}
 ${metric('估算年派息率',pct(q.dividend*100,3,false),esc(q.divMethod))}</div>
 <details><summary>定价模型、精度和来源</summary>
 <p>${method}以${q.basis==='ask'?'卖方报价':'买卖中间价'}反解波动率。重新代入后，每股价格为 ${change(p.C,6)}，与该价格的误差为 ${fmt(p.error,9)} ${unit}。买入成本另按卖方报价算。</p>
 <p>报价日距离到期还有 ${q.D} 个日历日，T = ${q.D}/365。参考利率取 ${esc(q.rateName)}，按 ln(1 + 年利率) 转为连续复利。以 ${esc(q.divDate)} 的资料估算恒定年派息率，不逐次预测除息金额与日期。报价间隔、派息日期和行权安排都会影响估价。</p>
 <p>令 V 为每股估价，S 为标的价格，q 为年派息率。Δ = ∂V/∂S，Γ = ∂²V/∂S²。继续持有比立即行权更有价值时，每日 Θ = −(∂V/∂T)/365 = [rV − (r − q)SΔ − σ²S²Γ/2]/365。用这一刻的斜率计算，另行重估少一天的价格。Vega = (∂V/∂σ)/100，Rho = (∂V/∂r)/100。${q.analytic?'后两项直接用解析公式求导。':'后两项分别将波动率或利率上下移动 0.05 个百分点取中心差分，波动率很低时缩小步长。'}整张数值乘 ${q.size}。利率和波动率都按年计。</p>
 <p>只在到期日行权时，每股估价为 ${change(euro.C,5)}。${american?Math.abs(p.C-euro.C)<.001?'提前行权带来的估价差不到每股 0.001 '+unit+'。':'允许提前行权后，每股多值约 '+change(p.C-euro.C,4)+'。':''}下方钉板从到期行权的估价开始演示。</p>
 <div class="links">${external(q.rateUrl,'利率来源')}${external(q.divUrl,'派息依据')}${external('https://github.com/lballabio/QuantLib/blob/master/Examples/EquityOption/EquityOption.cpp','QuantLib 股票期权示例')}${external('https://www.optionseducation.org/advancedconcepts/understanding-options-greeks','OIC 变化率说明')}</div></details></section>`
}
