import {fmt,prices,pct,esc,day,metric,tag,kv,positive,external,icon} from './base.js'
import {feesPage,rules,restrictions,direction,resultAt,quoteTime,sideName,quoteProblem} from './option-analysis.js'
import {fourScores} from './asset-view.js'
import {table} from './rating.js'
import {taxNotice,optionNote,netHistoryCells,netHistoryHeaders,netHistoryNote} from './net-view.js'
const ret=v=>`<b class="${positive(v)}">${pct(v*100)}</b>`
const date=t=>new Date(t).toISOString().slice(0,10)
export const changeLabel=(q,magnitude)=>(direction(q)>0?'涨 ':'跌 ')+pct(100*magnitude,0,false)
const threshold=(q,even)=>even==null?'无法回本':prices(even)+'（'+pct(100*(even/q.S-1))+'）'
const deltas=[-.20,-.10,-.05,0,.05,.10,.20]
// The SVG plots the actual net expiry return. Preserve both the strike and the fee-cap kink.
export function payoffPlot(a){
 const {q,scenario,even}=a
 const left=q.listed?90:62,right=619,top=29,bottom=208
 const width=650,height=249,edge=Math.max(.25,Math.ceil(Math.abs((even||q.S)/q.S-1)*10)/10+.05)
 const end=Math.min(.95,edge),strike=q.K/q.S-1
 const knots=Array.from({length:121},(_,i)=>-end+2*end*i/120)
 knots.push(strike,scenario.move,(even||q.S)/q.S-1,q.listed?(q.K+direction(q)*q.exerciseFee/q.size)/q.S-1:q.K/(q.S*(1-direction(q)*.00015/.125))-1)
 const values=knots.filter(m=>m>=-end&&m<=end).sort((a,b)=>a-b).map(m=>resultAt(a,m))
 const hi=Math.max(1,Math.ceil(Math.max(...values.map(z=>z.roi))*2)/2)
 const floor=Math.max(1,Math.ceil(-Math.min(...values.map(z=>z.roi))*2)/2)
 const split=hi>6*floor,zero=split?bottom-36:bottom-(bottom-top)*floor/(hi+floor)
 const X=v=>left+(v+end)/(2*end)*(right-left),Y=v=>v<0?zero-v*(bottom-zero)/floor:zero-v*(zero-top)/hi
 const curve=values.map((v,i)=>(i?'L':'M')+X(v.move).toFixed(3)+','+Y(v.roi).toFixed(3)).join(' ')
 const x=X(scenario.move),y=Y(scenario.roi),breakX=even!=null?X(even/q.S-1):null
 const labelX=x>right-93?x-10:x+10
 const ticks=[-floor,0,...(hi>=2?[hi/2]:[]),hi]
 const axis=ticks.map(v=>`<path d="M${left} ${Y(v)} H${right}" stroke="${v===0?'#9aabc4':'#e7edf5'}"/><text x="${left-10}" y="${Y(v)+5}" text-anchor="end">${pct(100*v,0,false)}</text>`).join('')
 const labels=[-end,-end/2,0,end/2,end].map(v=>`<text x="${X(v)}" y="232" text-anchor="middle">${pct(v*100,Number.isInteger(Math.round(v*1000)/10)?0:1)}</text>`).join('')
 return `<figure class="payoff">
 <div class="between"><h3>持有到期的${scenario.cash?'税后':''}净收益率</h3><small>横轴为 ${q.asset} 的涨跌幅</small></div>
 <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="标的${changeLabel(q,Math.abs(scenario.move))}，期权收益率 ${pct(100*scenario.roi)}。到期没有收款会亏掉投入的全部费用和价款。">
 <rect x="${left}" y="${Y(0)}" width="${right-left}" height="${bottom-Y(0)}" fill="#fff6f5"/>
 ${axis}${labels}<path d="M${X(0)} ${top} V${bottom}" stroke="#e1e7f0"/>
 <path d="${curve}" fill="none" stroke="#245ee9" stroke-width="3" stroke-linejoin="round"/>
 ${breakX!=null&&breakX>=left&&breakX<=right?`<circle cx="${breakX}" cy="${Y(0)}" r="4" fill="white" stroke="#15213a" stroke-width="2"/>`:''}
 <circle cx="${x}" cy="${y}" r="5" fill="#245ee9" stroke="white" stroke-width="2"/>
 <text x="${labelX}" y="${y-10}" fill="#245ee9" text-anchor="${labelX<x?'end':'start'}" font-weight="650">${pct(scenario.roi*100,1)}</text>
 </svg>
 <figcaption>${breakX==null?'按这次成本无法回本。':breakX>=left&&breakX<=right?'空心点标出回本位置。':'回本位置在图外。'}蓝点是本次假设。浅红色区域表示亏钱。${split?'为看清亏损，零线上下的纵轴刻度间距不同。':''}</figcaption></figure>`
}
export function opportunity(group,chosen,magnitude){
 const {rows,pick}=group,q=chosen.q,mode=changeLabel(q,magnitude),e=chosen.scenario
 const stale=quoteProblem(q)
 if(chosen.netIssue)return taxNotice({error:chosen.netIssue},q.asset+'-USD')+`<p>${esc(q.id)} · 每份买价 ${fmt(q.bid,6)} / 卖价 ${fmt(q.ask,6)} ${esc(q.asset)}。${external(q.url,'买卖报价')}</p>`
 const suggested=pick?.q.id===q.id
 const intro=pick?`<div class="opChoice"><div><small>${q.asset} 到期${mode}时 · 同日${sideName(q)}合约优先看</small>
 <h2>${esc(pick.q.id)}</h2><p>${suggested?`按最小数量 ${q.min} 份买入要 ${prices(e.cost*q.min)}。到期结算价达到 ${prices(e.terminal)} 时，扣掉${e.cash?'税费':'费用'}后赚 ${prices(e.profit*q.min)}。`:
 `本页正在看 ${esc(q.id)}。<button class="link" data-do="quote" data-value="${pick.q.id}">查看优先合约</button>`}</p></div>
 <div><small>满足该条件时的${e.cash?'税后':''}净收益率</small><strong class="gain">${pct(pick.scenario.roi*100)}</strong><small>${e.cash?'按需准备的金额计算':'以买入成本为本金'}</small></div></div>`:
 `<div class="callout warn"><b>这组暂不推荐买入。</b> ${rows.every(a=>a.scenario&&a.scenario.roi<=0)?'即使到期'+mode+'，仍不足以赚回成本。':'没有一份同时满足报价、历史记录和盈利条件的合约。'}</div>`
 return `${intro}
 ${pick&&pick.hist?`<p class="opCaveat">按当前成本套用过去 ${pick.hist.n} 段走势，优先合约有 ${pick.hist.wins} 段赚钱，${pick.hist.zeros} 段亏掉全部买入成本。这些回报的中位数为 <b class="${positive(pick.hist.median)}">${pct(pick.hist.median*100)}</b>。如果到期时币价不变，这份期权的收益率为 <b class="${positive(resultAt(pick,0).roi)}">${pct(resultAt(pick,0).roi*100)}</b>。${mode} 只是比较条件。${suggested?'':'优先合约报价于 '+quoteTime(pick.q.timestamp)+'。'}</p>`:''}
 <div class="scroll"><table class="dataTable optionsTable"><thead><tr><th>行权价 · 美元</th><th>最低花费</th><th>回本所需涨跌</th><th>到期${mode}时${e.cash?'税后':''}净回报</th><th>历史全损</th><th>查看</th></tr></thead>
 <tbody>${rows.map(v=>`<tr class="${v.q.id===q.id?'chosen':''}"><td>${prices(v.q.K,'USD',0)} ${pick===v?tag('优先','blue'):''}</td><td>${v.scenario?prices(v.scenario.cost*v.q.min):'—'}</td><td>${v.even?pct((v.even/v.q.S-1)*100):'—'}</td><td>${v.scenario?ret(v.scenario.roi):'—'}</td><td>${v.hist?v.hist.zeros+' / '+v.hist.n:'—'}</td><td><button data-do="quote" data-value="${v.q.id}" class="link" aria-pressed="${v.q.id===q.id}" aria-label="查看 ${v.q.id}">${v.q.id===q.id?'当前':'切换'}</button></td></tr>`).join('')}</tbody></table></div>
 <details><summary>挑选规则和未入选原因</summary><p>只比较同一标的、方向和到期日的报价。以最接近远期价及上下约 6% 的合约为主。报价须在 24 小时内，采集时间相差不超过 5 分钟，买卖差价不超过中间价的 8%，两边至少能交易最小数量。还要有 12 段以上的结算记录，按所选涨跌幅扣费后能赚钱。</p>
 <p>对符合条件的合约，先看目标实现时赚的钱占到期净收款的比例，再乘以过去各段没有亏掉的本金比例的平均值。这样可以同时考虑上涨空间和反复亏损的代价。分数相同就选买卖差价较小的。筛选门槛和权衡方式由观澜设定。</p>
 ${rows.map(v=>kv(esc(v.q.id),v.problem||'比较值 '+fmt(v.merit,4))).join('')}</details>
 ${stale?`<div class="callout warn">${esc(stale)}。这份合约只能查看快照，暂不放进组合。</div>`:''}`
}
export function optionFacts(a,magnitude){
 const {q,scenario:e,even,scores}=a,put=q.side==='put',m=q.min,mode=changeLabel(q,magnitude)
 if(!e)return ''
 const notes=[e.cash?'按税后盈利次数':scores[0].up+' / '+scores[0].n+' 天上涨','按历史亏损幅度','到期'+mode+'时','按买卖差价']
 const netCash=prices(e.received*m),profit=e.profit*m
 return `<section class="panel padded">
 <div class="between"><div><h2>${esc(q.id)}</h2><small>${date(q.expiry)} 到期 · ${sideName(q)} · 以 ${q.settle} 结算</small></div>
 ${a.overBudget||quoteProblem(q)?'':`<a class="btn primary" href="#portfolio/${encodeURIComponent(q.id)}/${Math.round(100*magnitude)}">加入组合试算 ${icon('arrow-right',15)}</a>`}</div>
 ${fourScores(scores.map((z,i)=>({...z,note:notes[i]})))}
 <p>这份合约按 ${prices(q.K,'USD',0)} 结算差额。到期时 ${q.asset} ${put?'低于':'高于'}这个价才有钱拿。<b>${even?(put?'跌到':'涨到')+' '+prices(even)+' 才能收回买入成本。':'到期收款不足以收回买入成本。'}</b></p>
 <div class="metrics">${metric('当前指数',prices(q.S),q.asset+' / 美元')}${metric('买入 '+m+' 份',prices(e.cost*m),e.cash?'含买入和持有费用':'已含交易费')}${metric('到期'+mode+'时拿回',netCash,'扣除到期费用')}${metric(e.cash?'税后净收益率':'这笔钱的净收益率',pct(e.roi*100),(profit>=0?'赚 ':'亏 ')+prices(Math.abs(profit)),positive(profit))}</div>
 <div class="riskText"><b>到期无收款时亏 ${prices(e.cost*m)}</b> 到期价${put?'不低于':'不高于'} ${prices(q.K,'USD',0)} 时，付出的这笔钱就全部亏掉了。${a.problem?esc(a.problem)+'。':''}</div>
 ${optionNote(a)}
 <details><summary>这四项分数的算法</summary>
 <p>期权在同类合约里看，分数不和现货混排。${e.cash?'过去表现看同一份合约按今天的税费和过去的涨跌试算，有多少段能赚钱。少于 12 段不打分。':'过去表现取最近 90 天里，前后两天都有成交时，按币计价的合约收盘价上涨天数占比。少于 10 次不打分。'}</p>
 <p>风险控制分用历史试算逐段看。亏 80% 记 20 分，赚钱或保本记 100 分，最后取平均。未来投资价值分只针对到期${mode}这一条件，等于 100 × ${e.cash?'税后可取金额 ÷（可取金额 ＋ 起初准备的钱）':'扣费后收到的钱 ÷（收到的钱 ＋ 买入成本）'}，刚好回本得 50 分。交易便利性看买卖差价占中间价的比例，按 100 ÷（1 ＋ 差价比例 ÷ 2%）计分。</p>
 <p>这四项描述的内容不同，不相加。时间、方向和目标变了，适合比较的合约也会变。</p></details>
 <details><summary>实际报价、费用和结算方式</summary>
 ${kv('交易所报价时间',quoteTime(q.timestamp))}${kv('到期时间',quoteTime(q.expiry))}
 ${kv('每份卖价 · 买入时用',fmt(q.ask,6)+' '+q.asset+' × '+q.askSize+' 份')}${kv('每份买价 · 卖出时用',fmt(q.bid,6)+' '+q.asset+' × '+q.bidSize+' 份')}
 ${kv('买卖差价占中间价',pct(100*a.spread,2,false))}${kv('未平仓数量',fmt(q.openInterest,2)+' 份')}
 ${kv('最小交易量',q.min+' 份，每份对应 1 '+q.asset)}
 ${kv('最低买入价款和交易费',prices(e.premium*m)+' ＋ '+prices(e.fee*m, 'USD',4))}
 ${kv('到期'+mode+'时的交割费',prices(e.delivery*m,'USD',4))}${kv('扣交割费后收到的币',fmt(e.coin*m,8)+' '+q.asset)}
 <p>买入按卖价付币，按当时的指数价换算美元。交易费按标的价值的 ${pct(q.taker*100,3,false)} 计算，最高收期权价款的 12.5%。到期按最后 30 分钟的指数均价算差额。${q.period==='day'?'每日到期的合约免交割费。':'有钱可收时，交割费按结算价的 0.015% 计算，最多收差额的 12.5%。'}按结算价把收到的币换算为美元，只算一次交割费。${e.cash?'上表为交易所原始报价及收费。税后可取金额已另计账户费用，未假设提前卖出。':'未计换币成本、税款、折扣或提前卖出的费用。'}</p>
 <div class="links">${external(q.url,'买卖报价')}${external(q.spec,'合约规格')}${external(q.chart,'合约成交记录')}${external(rules,'交易所结算规则')}${external(feesPage,'交易所费率')}${external(restrictions,'地区限制')}</div></details></section>`
}
export function expirySection(a){
 const {q,even,hist:h}=a
 if(!a.scenario)return ''
 const net=!!a.scenario.cash
 return `<section class="panel padded"><div class="expiryGrid">${payoffPlot(a)}
 <div><h3>买入 ${q.min} 份的${net?'税后':''}到期结果</h3>${table(['标的涨跌','结算价','净盈亏','收益率'],deltas.map(m=>{
  const r=resultAt(a,m)
  return [pct(100*m,0),prices(r.terminal),prices(r.profit*q.min),ret(r.roi)]
 }))}</div></div><p class="hint">${net?'到期税后回报 =（可取金额 − 起初准备的钱）÷ 起初准备的钱。假设其他货币兑美元汇率不变。':'到期收益率 = （扣过交割费的收款 − 买入成本）÷ 买入成本。'}按美元计，不做年化。${q.asset} 回本价为 ${threshold(q,even)}。</p></section>
 <section class="panel padded">
 <div class="between"><h2>把过去的涨跌代入这份合约</h2>${h?tag(h.n+' 段 · 每段 '+h.length+' 天'):''}</div>
 ${h?`<p>取 ${day(h.first)} 到 ${day(h.last)} 的 ${q.asset} 指数结算价，从最近一天往前，每 ${h.length} 天算一次涨跌。用相同的涨跌幅、今天这份合约的买入成本，试算每次到期能拿回多少钱。</p>
 <div class="metrics">${metric('赚到钱',h.wins+' / '+h.n+' 次',net?'扣除税费后':'扣除费用后')}${metric('亏掉全部成本',h.zeros+' / '+h.n+' 次','到期没有收款','loss')}${metric('排在中间的回报',pct(h.median*100),'中位数',positive(h.median))}${metric('平均回报',pct(h.average*100),'去掉最高一次 '+pct(h.withoutBest==null?null:h.withoutBest*100),positive(h.average))}</div>
 <p class="hint">相邻时间段没有重叠。${net?netHistoryNote(h):''}用报价时的剩余天数四舍五入到整天。这里用的是真实指数走势配上同一份合约的条款，不能当作这份期权当年的实际收益或未来胜率。${!h.ready?'有效记录太少或太旧，暂不推荐。':''}</p>
 <details><summary>逐段查看结算价格和收益率</summary><div class="excluded">${table(['起点','终点','起点价格','终点价格','标的回报',...netHistoryHeaders(a.scenario),'按本次合约试算'],h.rows.map(v=>[day(v.start),day(v.end),prices(v.from),prices(v.to),pct(v.move*100),...netHistoryCells(a.scenario,v),ret(v.roi)]))}</div>
 <div class="links">${external(h.url,'Deribit 指数结算记录')}</div></details>`:'<p>没有足够的结算记录供试算。暂不推荐该合约。</p>'}
 </section>`
}
