import {$,esc,fmt,signed,prices,pct,positive,tag,metric,amountDigits,day,kv,external,colors,CUR,icon} from './base.js'
import {goals,judgeAxes,judgeWeights,distance,weightNames,providers} from './joint.js'
import {resize,lines,legend,cleanPlots} from './charts.js'
import {table} from './rating.js'
import {feeNames} from './net-view.js'
const judgeName=c=>c.trials.every(t=>t.provider==='openai')?'GPT ':'模型'
const modelLabel=t=>providers[t.provider]+' · '+t.model
const exact=p=>x=>prices(x,p.currency,amountDigits(p.currency))
const scale=(v,p)=>10000*v/p.amount
const delta=(v,format,up='多',down='少')=>Math.abs(v)<1e-7?'一样':(v<0?down:up)+' '+format(Math.abs(v))
const shortOption=o=>o?o.asset+(o.side==='put'?' 看跌':' 看涨')+' '+fmt(o.K,Number.isInteger(o.K)?0:2):'不买期权'
const nameOf=(entry)=>entry.names[0]
const typeOf=x=>x.x?x.x.symbol:x.q?shortOption(x.q):x.name
const conclusion=c=>c.cash?'保留现金':c.stats.blocked?'现货备选':c.stats.required?'含期权首选':'本次首选'
function moneyDifference(v,format,subject='平均盈亏'){
 if(Math.abs(v)<1e-7)return subject+'相同'
 return subject+(v>0?'高 ':'低 ')+format(Math.abs(v))
}
function explainFees(a,b,p){
 if(!p.net)return ''
 const v=k=>(a.net?.[k]||0)-(b.net?.[k]||0)
 const f=exact(p),costs=v('costs'),tax=v('tax')
 return `扣款前平均盈亏${delta(v('gross'),f,'高','低')}，过程费用${delta(costs,f)}，税款${delta(tax,f)}。`
}
function planStatement(a,p,c){
 if(!p.net)return ''
 const z=a.net,f=exact(p)
 if(!z)return `<p class="hint">保留 ${f(p.amount)} 现金，假设暂不转入账户，不收取本次投资的费用。</p>`
 const rows=Object.entries(feeNames).filter(([k])=>z.fees[k]>0)
 const total=kv('税后可取',f(z.balance))
 const dates=c.dates
 return `<div class="netStatement">
 <div class="between"><h3>每段平均到手金额</h3>${tag('同一账户 · '+c.days+' 天')}</div>
 <div class="metrics">${metric('平均可取回',f(z.balance),pct(a.average*100/p.amount),positive(a.average))}
 ${metric('扣款前盈亏',f(z.gross),'含现金分配 '+f(z.dividends))}${metric('过程费用',f(z.costs),'从入金到取回') }${metric('税款',f(z.tax),'含券商已扣')}</div>
 <details><summary>查看平均费用、税款和每段到账金额</summary><div class="txBreak"><div>
 ${rows.map(([k,n])=>kv(n,f(z.fees[k]))).join('')}${kv('过程费用合计',f(z.costs))}</div><div>
 ${kv('派息预扣',f(z.withheld))}${kv('卖出预扣',f(z.prepaid))}${kv('分红补税',f(z.dividend))}${kv('卖出补税',f(z.capital))}
 ${kv('税款合计',f(z.tax))}${total}</div></div>
 <p>每段重新从 ${f(p.amount)} 开始，使用今天的持仓数量和费率。表中前 ${c.train} 段算平均值。${c.holdout?'后 '+c.holdout+' 段用来检查。':''}</p>
 ${table(['过去这段行情','用途','扣款前盈亏','过程费用','税款','税后可取','净回报'],z.records.map((r,i)=>[day(dates[i].start)+' 至 '+day(dates[i].end),i<c.train?'筛选':'检查',f(r.gross),f(r.costs),f(r.tax),f(r.balance),pct(100*a.pnl[i]/p.amount)]))}
 </details></div>`
}
function balanceExplanation(a,b,p){
 const f=exact(p),bad=a.tail-b.tail
 const avg=moneyDifference(a.average-b.average,f,p.net?'平均税后盈亏':'平均盈亏')
 const tail=Math.abs(bad)<1e-7?'最差一成的平均亏损相同':'在最差的一成行情里，平均'+delta(bad,f,'多亏','少亏')
 return avg+'，'+tail+'。'
}
function holdingChanges(a,b,p){
 const f=exact(p),unit=.5/10**amountDigits(p.currency)
 const label=k=>k==='cash'?'现金':k===a.option?.id?shortOption(a.option):k===b.option?.id?shortOption(b.option):k
 const diffs=Array.from(new Set([...Object.keys(a.weights),...Object.keys(b.weights)]),k=>({
    k,d:((a.weights[k]||0)-(b.weights[k]||0))*p.amount
 })).filter(t=>t.k!=='fees'&&Math.abs(t.d)>=unit).sort((x,y)=>Math.abs(y.d)-Math.abs(x.d))
 const large=[diffs.find(x=>x.d>0),diffs.find(x=>x.d<0)].filter(Boolean)
 const describe=({k,d})=>k==='cash'?(d>0?'多留':'少留')+' '+f(Math.abs(d))+' 现金':
  (d>0?'在 '+label(k)+' 多投':'在 '+label(k)+' 少投')+' '+f(Math.abs(d))
 return large.length?'本次方案'+large.map(describe).join('，')+'。':'两份方案的持仓金额相同。'
}
function breakdown(a,b,p,goal){
 const f=exact(p),benefit=a.robust-b.robust,discount=(a.tail-b.tail)*goals[goal][1]
 const first=moneyDifference(benefit,f,'减小几次大涨的影响后，平均盈亏')
 const second=Math.abs(discount)<1e-7?'两份方案的风险扣分相同':'考虑坏行情的亏损，按你的偏好'+delta(discount,f,'多扣','少扣')
 const net=moneyDifference(benefit-discount,f,'两项合起来，每段的比较金额')
 return first+'。'+second+'。'+net+'。'
}
function optionContribution(a,p){
 if(!a.without)return ''
 const no=a.without,f=exact(p)
 const first=a.rows.length?'保持现货数量不变，单看这份期权':'把买期权的钱和保留现金相比'
 const zero=a.evidence.optionZeroPct
 return `<p class="contribution">${first}。买入共花 ${f(a.debit)}，${balanceExplanation(a,no,p)}有 ${pct(zero,1,false)} 的时段到期没有收款。</p>`
}
function cashLine(c){
 return {key:'cash',option:null,rows:[],label:'保留现金',pnl:c.dates.map(()=>0),average:0,tail:0,robust:0,stress:0,fees:0,utility:0,
  check:c.holdout?0:null,wins:0,losses:0,median:0,debit:0,worst:0,weights:{cash:1},exposure:{}}
}
function comparisonSet(c){
 const ref=c.cash?cashLine(c):c.winner.summary
 const list=c.others.slice()
 const add=(label,summary)=>{if(summary.key!==ref.key&&!list.some(s=>s.summary.key===summary.key))list.push({names:[label],summary})}
 for(const v of c.ratings)add('候选 '+v.label,v.summary)
 if(!c.cash)add('保留现金',cashLine(c))
 return {ref,list}
}
function topReference(c){
 const {ref,list}=comparisonSet(c)
 if(c.cash)return {ref,other:list.find(v=>v.summary.key===c.champion)||list[0]}
 const v=c.active&&c.base.key!==ref.key?list.find(v=>v.summary.key===c.base.key):null
 const other=v||list.find(v=>!!v.summary.option!==!!ref.option&&v.summary.key!=='cash')||
   list.find(v=>v.names.includes('平均分配'))||list[0]
 return {ref,other}
}
export function reasonPanel(plan,p){
 const c=plan.comparison
 if(!c)return plan.comparisonNote?`<p class="callout warn">${esc(plan.comparisonNote)}</p>`:''
 const {stats,active}=c,{ref:a,other}=topReference(c),b=other?.summary,f=exact(p)
 let sentence=''
 if(b){
  const name=nameOf(other)
  const gain=scale(a.utility-b.utility,p)
  const prefix=c.cash?'和得分最高的投资方案相比，':`和「${esc(name)}」相比，`
  const changed=active&&c.base.key!==a.key
  const restricted=stats.required&&a.option&&!b.option
  let margin=Math.abs(gain)<.005?'两份方案的规则分相同。':'这份方案的规则分'+(gain>0?'高':'低')+' '+fmt(Math.abs(gain))+' 分。'
  if(restricted&&gain<0)margin+='你要求持有期权。不加这份限制时，不买期权的方案更合适。'
  else if(changed){
   const previous=c.ratings.find(v=>v.summary.key===c.base.key)
   const reason=[...new Set(c.trials.filter(t=>t.pick===c.winner.label).map(t=>judgeAxes[t.factor]))]
   margin+=judgeName(c)+'给这份方案多加了 '+fmt(c.winner.bonus-previous.bonus)+' 分，'+(reason.length?'主要看重'+reason.join('和')+'。':'改变了顺序。')+'和只按规则相比，换了本金的 '+pct(c.gap.capital*100,2,false)+'。'
  }
  else if(gain<0&&active)margin+='计入模型加分后，这份方案排在前面。'
  else if(Math.abs(gain)<.005&&!active)margin+='按坏行情亏损、压力损失、费用和期权成本依次比较。'
  sentence=prefix+balanceExplanation(a,b,p)+explainFees(a,b,p)+margin
 }
 const has=stats.withOption>0
 const total=`比较了 ${fmt(stats.compared,0)} 份不同的配法${has?'，含期权的有 '+fmt(stats.withOption,0)+' 份，涉及 '+fmt(stats.qualifiedContracts,0)+' 份合约':''}。`
 const declined=stats.blocked?'<p class="callout warn">没有符合条件的含期权方案。以下仅供比较，未满足指定的期权要求。</p>':''
 const title=c.cash?'本次先留现金':stats.blocked?'可行的现货方案':a.option?shortOption(a.option)+' 与'+(a.rows.length?'现货':'现金')+'搭配':'现货和现金'
 const record=`${c.train} 段里有 ${a.wins} 段赚钱，${a.losses} 段亏钱。按盈亏从低到高排列，中间的结果是 ${f(a.median)}。`
 return `<div class="jointReason">
 <div class="between"><h3>${esc(title)}</h3>${tag(active?judgeName(c)+'参与选仓':goals[c.goal][0],'blue')}</div>
 <p>${total}${sentence}</p>
 <div class="metrics outcomeMetrics">${metric(p.net?'每段平均净盈亏':'每段平均盈亏',f(a.average),c.train+' 段 · 每段约 '+c.days+' 天',positive(a.average))}${metric('最差一成平均亏损',f(a.tail),'以整笔资金计算')}${metric('压力测试亏损',f(a.stress),'可接受 '+f(p.limit))}</div>
 ${!c.cash?`<p class="${a.losses>c.train/2?'loss':'hint'}">${record}${a.median<0&&a.average>0?'平均数为正，主要靠少数几次大赚。':''}</p>`:''}
 ${planStatement(a,p,c)}${optionContribution(a,p)}
 ${a.check!==null?`<p class="hint">另留最近 ${c.holdout} 段检查。首选平均盈亏 ${f(a.check)}${b?'，'+esc(nameOf(other))+'为 '+f(b.check):''}。这几段没有参与盈亏打分。</p>`:''}
 <p class="hint">用当前成本和过去的行情试算，每段从同一笔本金开始。${p.term!=='short'?'持有期决定资产范围和风险观察期，这里只比较首段。':''}实际损失可能更大。</p>
 ${declined}${p.judge!=='rules'&&c.why?`<p class="hint">${esc(c.why)}</p>`:''}
 </div>`
}

export function allocationRing(positions,p){
 let end=-90
 const f=exact(p)
 const items=positions.filter(v=>v.value>0)
 const arcs=items.map(v=>{
  const from=end,size=v.value/p.amount*360
  end+=size
  return `<circle cx="100" cy="100" r="77" fill="none" stroke="${v.color}" stroke-width="25" pathLength="360" stroke-dasharray="${Math.max(.01,size-Math.min(size*.035,items.length===1?0:1.2))} 360" transform="rotate(${from} 100 100)"><title>${esc(typeOf(v))} · ${f(v.value)} · ${pct(v.portion,2,false)}</title></circle>`
 }).join('')
 return `<div class="ringLine"><svg class="allocationRing" viewBox="0 0 200 200" role="img" aria-label="资金分配，${esc(items.map(v=>typeOf(v)+' '+pct(v.portion,2,false)).join('，'))}">
 ${arcs}<text x="100" y="95" text-anchor="middle" font-size="13" fill="#69788c">投入比例</text><text x="100" y="122" text-anchor="middle" fill="#162742" font-weight="650" font-size="22">${pct(items.filter(v=>v.q||v.x).reduce((s,v)=>s+v.value,0)/p.amount*100,1,false)}</text></svg>
 <div class="ringRows">${items.map(v=>`<div title="${esc(v.name)} · ${f(v.value)}"><i class="assetDot" style="background:${v.color}"></i><span>${esc(typeOf(v))}</span><b>${pct(v.portion,2,false)}</b></div>`).join('')}</div></div>`
}
const itemName=(x,p)=>x==='cash'?'现金':x==='fees'?(p.net?'入金和买入费用':'买入费用'):x
function positionsDiff(a,b,p){
 const names=new Set([...Object.keys(a.weights),...Object.keys(b.weights)])
 const f=exact(p)
 const rows=[...names].map(k=>[itemName(k,p),a.weights[k]||0,b.weights[k]||0])
 rows.sort((x,y)=>Math.abs(y[1]-y[2])-Math.abs(x[1]-x[2]))
 return table(['持仓','首选金额','备选金额','首选多或少'],rows.map(([s,x,y])=>[esc(s),f(x*p.amount),f(y*p.amount),`<span class="${positive(x-y)}">${f((x-y)*p.amount)}</span>`]))
}
function boardDetails(c,p,v){
 const a=c.cash?cashLine(c):c.winner.summary,b=v.summary,f=exact(p)
 const parts=[[a,'本次方案'],[b,nameOf(v)]]
 const stats=[
  ...(p.net?[["平均扣款前盈亏",x=>x.net?.gross||0],['平均过程费用',x=>x.net?.costs||0],['平均税款',x=>x.net?.tax||0],['平均税后可取',x=>p.amount+x.average]]:[]),
  [p.net?'每段平均净盈亏':'每段平均盈亏',x=>x.average],['盈亏中位数',x=>x.median],['最差一成平均亏损',x=>x.tail],['压力测试亏损',x=>x.stress],
  ['调整后平均盈亏',x=>x.robust],['风险扣减额',x=>x.tail*goals[c.goal][1]],
  [p.net?'其中入金和买入费用':'买入费用',x=>x.fees],['期权成本',x=>x.debit],...(c.holdout?[['留出时段平均盈亏',x=>x.check]]:[])]
 return `<p class="compareIntro">和「${esc(nameOf(v))}」相比，${esc(holdingChanges(a,b,p))}${balanceExplanation(a,b,p)}${explainFees(a,b,p)}</p>
 <p class="hint">${breakdown(a,b,p,c.goal)}</p>
 <div class="scroll"><table class="dataTable comparisonMoney"><thead><tr><th>比较项</th><th>本次方案</th><th>${esc(nameOf(v))}</th><th>相差</th></tr></thead>
 <tbody>${stats.map(([s,fn])=>`<tr><td>${s}</td><td>${f(fn(a))}</td><td>${f(fn(b))}</td><td>${f(fn(a)-fn(b))}</td></tr>`).join('')}
 <tr><td>规则分</td>${[a.utility,b.utility,a.utility-b.utility].map(r=>`<td>${fmt(scale(r,p))}</td>`).join('')}</tr>
 </tbody></table></div>
 <details><summary>两份方案的买入金额</summary>${positionsDiff(a,b,p)}<p class="hint">${esc(a.label)}　/　${esc(b.label)}。按最小交易单位取整。</p></details>
 <h3 class="blockHead">同一段行情下的账户${p.net?'税后净盈亏':'盈亏'}</h3>
 ${legend(parts.map(([,name],i)=>({name,color:i?'#8796b2':colors[0]})))}
 <div class="plot" id="accountScenarios"></div>
 <p class="hint">每个点都从 ${f(p.amount)} 开始，横轴标出每段的结束日。${c.holdout?'浅色区域的记录只用来检查。':''}${a.option||b.option?'期权用今天的卖价买入，按当时标的的涨跌幅算到期收款，不续买。':''}图里是逐段的盈亏，不能连乘成实际回报。</p>`
}

const signals=[
 ['profitablePct','赚钱的时段占比','%'],['withoutBestBp','去掉最好一段后的平均盈亏','每万'],['weakerHalfBp','较弱半段的平均盈亏','每万'],
 ['stressUsedPct','压力损失占可接受亏损的比例','%'],['badLossBp','最差一成平均亏损','每万'],['mainRiskPct','同时下跌时损失最多的一项占比','%'],
 ['forwardScore','现货的未来投资价值','分'],['evidencePct','现货评分的资料覆盖率','%'],['effectiveBets','按投入金额折算的持仓数','项'],
 ['feeBp','买入费用','每万'],['liquidityScore','现货交易便利性','分'],['optionBp','期权买入总成本','每万'],
 ['spreadPct','期权买卖价差占中间价的比例','%'],['optionZeroPct','期权到期无收款的时段占比','%']
]
const shortModel=t=>t.provider==='openai'?'GPT-'+t.model.slice(4).split('-')[0]:modelLabel(t)
function factorDescription(t){
 return ['收益能否持续','下跌时还剩多少余地','持仓质量','买卖成本'][t.factor]
}
function judgePanel(c,p){
 if(!c.active)return `<p class="hint">${esc(c.why)}</p>`
 const group=c.ratings,edge=c.gap
 const pair=c.trials.length===2,first=c.trials[0],last=c.trials.at(-1)
 const together=pair&&first.pick===last.pick&&first.factor===last.factor&&first.label===last.label
 const factorItems=(together?[first]:c.trials).map(t=>{
  const names=(together?c.trials:[t]).map(k=>esc(shortModel(k))).join(' 和 ')
  const result=t.pick===t.label?'':'按规则分和模型加分合计，'+(together?'各自':'单独')+'计算时排第一的是 '+t.label+'。'
  return `<p><b>${names}</b> ${together?'都':''}选了 ${t.pick}，最看重${factorDescription(t)}。${result}</p>`
 }).join('')
 const tied=c.trials.every((t,i)=>group.every(r=>Math.abs(group[0].totals[i]-r.totals[i])<1e-9))
 const digits=group.some(v=>Math.abs(v.grade*.06*1000-Math.round(v.grade*.06*1000))>1e-7)?4:3
 const rows=group.map(v=>[`<b>${v.label}${v.label===c.winner.label?' · 首选':''}</b>`,fmt(v.utilityBp,digits),fmt(v.grade*.06,digits),fmt(v.votes.reduce((a,b)=>a+b,0)*2/v.votes.length,0),`<b>${fmt(v.overall,digits)}</b>`])
 const [best,second]=group
 const tiebreak=tied&&pair&&first.pick!==last.pick&&best.votes.includes(1)&&second.votes.includes(1)&&best.utilityBp-second.utilityBp>=.005
  ?first.pick+' 和 '+last.pick+' 各得 1 分首选加分。'+best.label+' 的规则分高 '+fmt(best.utilityBp-second.utilityBp)+' 分，所以排在前面。':''
 const diff=pair?distance(...c.trials.map(v=>group.find(t=>t.label===v.label).summary),p):null
 const signalsTable=signals.map(([key,label,unit])=>[(p.net&&key==='feeBp'?'平均过程费用':label)+(unit==='每万'?' · 每万本金':''),...group.map(r=>fmt(r.summary.evidence[key])+(unit==='每万'?'':unit))])
 return `<div class="gptReview"><h3>${judgeName(c)}对入围方案的判断</h3>
 ${factorItems}
 <p class="hint">${diff?'分别看两个模型选出的组合，'+(diff.capital<1e-10?'持仓与金额相同。':'需要调整本金的 '+pct(diff.capital*100,2,false)+'。'):''}${edge.capital>1e-10?'与只按规则相比，需调整本金的 '+pct(edge.capital*100,2,false)+'。':'最终持仓与只按规则时一致。'}</p>
 ${table(['候选','规则分','四项加分','首选加分','总分'],rows)}
 <p class="hint">${tied?'每个模型给各份方案的四项加权分都相同。':'四项评价最多加 6 分。'}${tiebreak||(pair?'两个模型都选中加 2 分，一个选中加 1 分。':'模型选中再加 2 分。')}总分只用于排序。</p>
 <details><summary>四项评分与候选持仓</summary>
 ${table(['模型','候选',...judgeAxes.map((v,i)=>v+' '+judgeWeights[i]*100+'%'),'折合百分制'],group.flatMap(r=>r.grades.map((v,i)=>[esc(modelLabel(c.trials[i])),r.label+(r.votes[i]?' · 首选':''),...v,fmt(r.totals[i])])))}
 <p>每项 0 至 4 分。按权重换成百分制后，每 1 分为方案加 0.06 分。两个模型都参与时，取两组加分的平均值。</p>
 ${group.map(v=>`<p><b>${v.label}</b>　${esc(v.summary.rows.map(z=>z.symbol+' × '+z.quantity).concat(v.summary.option?[v.summary.option.id+' × '+v.summary.option.quantity]:[]).join('，'))}，现金 ${exact(p)(v.summary.cash)}。</p>`).join('')}
 <p>任何两份入围方案之间，规则分相差不超过 8 分，换仓最多为本金的 5%，压力损失相差不超过本金的 0.75%，最差一成平均亏损和期权成本分别相差不超过 0.5%。期权按价格敏感度折算后的金额差不超过本金的 10%。</p></details>
 <details><summary>${judgeName(c)}收到的 14 项匿名数据</summary>
 <p>每万本金按 10,000 个单位来算。例如每万亏 100，相当于亏 1%。模型只收到这些数字、期限、偏好和评分标准，看不到资产代码、身份和金额。${pair?'第二个模型收到的顺序相反，表里已还原编号。':''}</p>
 ${table(['比较项',...group.map(v=>v.label)],signalsTable,'gptInputs')}
 <p>把钱分得越平均，折算后的持仓数越接近实际项数。没有期权时，期权三行都填 0。只有期权和现金时，现货两项分数按 50 计，资料覆盖率为 0。</p></details></div>`
}
function mathPanel(c,p){
 const s=c.stats,g=goals[c.goal],f=exact(p)
 const x=c.winner.summary
 const reasons=Object.entries(s.rejected).map(([k,n])=>kv(esc(k),fmt(n,0)+' 份')).join('')
 return `<details class="mathCriteria"><summary>计算步骤和筛选范围 · ${c.rule}</summary>
 <p>从 ${s.baskets} 组不同的现货名单出发，比较分散波动、平均分配和给高分资产多分一些钱等做法。按最小交易单位取整，扣除买入费用。先比较 ${fmt(s.coarse,0)} 份不同的持仓，再在靠前的方案里调整两项之间的金额，多算了 ${fmt(s.refined,0)} 份。每次都核对总资金和亏损上限。</p>
 ${s.seen?`<p>本轮核对 ${fmt(s.seen,0)} 份合约。${s.qualifiedContracts} 份有足够报价、预算和同步记录。${s.withOption} 份方案买入期权，${s.withoutOption} 份不买。${s.required?'你要求持有期权，不含期权的方案仅用作对照。':''}期权按卖方报价计成本，到期按标的实际涨跌试算，先到期的收款留作现金。${p.net?'所有外币收款按这段行情的相对汇率变化折回。':'证券期权用同日汇率的相对变化折算，数字货币期权按美元计算并固定换汇比例。'}</p>${reasons}`:''}
 ${p.net?'<p>每段沿用实际涨跌和每笔派息占买价的比例，换算到本次买入价。按当前计税年度和剩余额度，把符合条件的盈亏合并。买卖、每笔分红、换汇、融资及持有成本分别算。入金、账户固定费和出金只扣一次。买入费用已包含在过程费用里。现金不计利息。</p>':''}
 <p>取 ${day(c.dates[0].start)} 至 ${day(c.dates.at(-1).end)} 的共同记录。每段 ${c.days} 天，按期末当天或之前最近的有效报价取值，最多回溯 5 天。${c.train} 段参与打分，${c.holdout} 段留作检查。名单和报价来自本期，因此不能当成过去真实买入的业绩。</p>
 <p>为了少受几次大涨影响，把赚得最多的 5% 按紧接着那一段的盈亏计算，不足一段向上取整。再看前后两半，取表现较弱的一半。调整后的平均盈亏只向下修正，取这两个结果的中点，最高不超过第一步的结果。</p>
 <p>按「${g[0]}」比较。最差一成的平均亏损每增加 100 ${CUR[p.currency]}，就从调整后的平均盈亏中扣 ${g[1]*100} ${CUR[p.currency]}。以每一万本金折成分数。${c.cash?'最高分的投资方案':'本次首选'}用 ${f(x.robust)} 减去 ${f(x.tail*g[1])}，折成 ${fmt(scale(x.utility,p))} 分。这个分数不能当成收益率。</p>
 <p>最差一成按亏损从大到小取满 10% 的样本权重。跨过 10% 的那一段按比例计入，盈利按零损失算。分数相同，依次选坏行情亏损更低、压力损失更低、费用更少、期权成本更少的方案，最后按持仓代码与数量排序。保留现金按零收益比较。这里只比较上面列明的范围。</p>
 <div class="links">${external('https://sites.math.washington.edu/~rtr/papers/rtr179-CVaR1.pdf','坏行情的平均损失 · Rockafellar 与 Uryasev')}${external('https://doi.org/10.1093/rfs/hhm075','平均分配的对照研究')}<a href="#methods" class="external">查看评分方法 ${icon('arrow-right',14)}</a></div>
 <p class="hint">期限、分数权重、期权占比及换仓限制由观澜设定。</p></details>`
}

export function comparisonPanel(plan,p){
 const c=plan.comparison
 if(!c)return ''
 const {list}=comparisonSet(c)
 const target=topReference(c).other
 const choices=list.map((r,i)=>`<option value="${i}" ${target?.summary.key===r.summary.key?'selected':''}>${esc(r.names.join(' · '))}</option>`).join('')
 return `<section class="panel padded jointComparison">
 <div class="between"><h2>方案对比</h2>${tag(fmt(c.stats.compared,0)+' 份配法 · '+c.days+' 天一段')}</div>
 ${list.length?`<label class="refSelect">对照方案<select class="basic" id="changeRef" aria-label="选择对照方案">${choices}</select></label><div id="compareAccounts"></div>`:''}
 <div class="between mapHead"><h3>收益和风险放在一起看</h3>${tag('每个点是一份方案')}</div>
 <p class="hint">越靠左，坏行情里亏得越少。越靠上，扣除${p.net?'个人税和':''}费用并降低大涨影响后的平均盈亏越高。</p>
 <div id="choiceMap" class="plot choiceMap" role="img" aria-label="横轴为最差一成的平均亏损，纵轴为调整后的平均盈亏，均按总本金的百分比表示"></div>
 <div class="mapLegend">${legend([{name:conclusion(c)},{name:'所选备选',color:'#cc8221'},...(c.stats.withOption?[{name:'含期权',color:'#7763be'}]:[]),{name:'无期权',color:'#a9b8cd'}])}</div>
 <p class="hint">横轴和纵轴都按本金百分比计算。${c.stats.compared>c.points.length?'从所有方案中等距抽取 '+c.points.length+' 个点绘图，全部方案都参与计算。':''}</p>
 ${judgePanel(c,p)}${mathPanel(c,p)}</section>`
}
function frontier(host,c,p,a,b){
 resize(host,()=>{
  const w=host.clientWidth,h=host.clientHeight
  if(w<120||h<80)return
  const xy=v=>[v.tail*100/p.amount,v.robust*100/p.amount]
  const all=[...c.points,xy(a),xy(b)]
  const min=Math.min(0,...all.map(v=>v[1])),max=Math.max(.05,...all.map(v=>v[1]))
  const full=Math.max(.1,...all.map(v=>v[0]))*1.04
  const L=56,R=w-18,B=h-44,T=24
  const x=v=>L+(R-L)*v/full,y=v=>T+(B-T)*(max-v)/(max-min)
  const nodes=Array.from({length:5},(_,i)=>i/4).map(t=>{
   const v=t*full,u=min+(max-min)*t
   return `<path d="M${L} ${y(u)} H${R}" stroke="#e1e7f0" /><text x="${L-8}" y="${y(u)+3}" text-anchor="end">${fmt(u,2)}%</text>
    <text x="${x(v)}" y="${B+18}" text-anchor="${t===1?'end':'middle'}">${fmt(v,1)}%</text>`
  }).join('')
  const dot=([a,b,op],color='',r=3,alpha=.52)=>`<circle cx="${x(a)}" cy="${y(b)}" r="${r}" fill="${color||(op?'#7763be':'#9aadc8')}" opacity="${alpha}" stroke="${color?'white':'none'}" stroke-width="1.6"><title>亏损 ${fmt(a)}% · 调整后 ${fmt(b)}%</title></circle>`
  host.innerHTML=`<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%"><text x="${L}" y="11">调整后平均盈亏</text>${nodes}
   <path d="M${L} ${y(0)} H${R}" stroke="#b4c1d4"/>${c.points.map(v=>dot(v)).join('')}${dot(xy(b),'#cc8221',8,1)}${dot(xy(a),colors[0],5.8,1)}
   <text x="${R}" y="${h-4}" text-anchor="end">最差一成平均亏损</text></svg>`
 })
}
export function attachComparison(plan,p){
 const c=plan.comparison
 if(!c||!$('#choiceMap'))return
 const {ref,list}=comparisonSet(c)
 const select=$('#changeRef')
 const draw=()=>{
  const entry=list[+select?.value||0],b=entry?.summary||cashLine(c)
  if(entry){
   $('#compareAccounts').innerHTML=boardDetails(c,p,entry)
   cleanPlots()
   const dates=c.dates.map(v=>v.end)
   lines($('#accountScenarios'),[{name:'本次方案',values:ref.pnl,dates},{name:nameOf(entry),values:b.pnl,dates,color:'#8796b2'}],{
    includeZero:true,area:false,format:exact(p),band:c.holdout?[c.dates[c.train].start,dates.at(-1)]:null,
    aria:'同一段行情下两份方案的账户盈亏，单位为'+CUR[p.currency]})
  }
  frontier($('#choiceMap'),c,p,ref,b)
 }
 if(select)select.onchange=draw
 draw()
}

export function decisionRows(plan,p){
 const c=plan.comparison
 if(!c)return p.net&&!plan.lines.length&&!plan.op?[
  [],['方案','本金 '+p.currency,'过程费用','税款','税后可取','净盈亏','税后净回报%','说明'],
  ['保留现金',p.amount,0,0,p.amount,0,0,plan.note||'未发生交易，不计利息']]:[]
 const {ref,list}=comparisonSet(c),set=[{summary:ref,names:['本次方案']},...list]
 const rows=[[],['筛选版本','行情截止','每段天数','筛选段数','检查段数','风险权重','比较份数','含期权份数','合约数'],
  [c.rule,c.asOf,c.days,c.train,c.holdout,goals[c.goal][1],c.stats.compared,c.stats.withOption,c.stats.qualifiedContracts],
  [],['方案','现货与数量','合约','期权数量',p.net?'入金和买入费用':'买入总费用',p.net?'平均税后盈亏':'平均盈亏','盈亏中位数','盈利段数','亏损段数','调整后平均盈亏','最差一成平均亏损','压力测试亏损','规则分','检查期平均盈亏'],
  ...set.map(({names,summary:v})=>[names.join(' · '),v.rows.map(t=>t.symbol+' × '+t.quantity).join(' | '),v.option?.id,v.option?.quantity,v.fees,v.average,v.median,v.wins,v.losses,v.robust,v.tail,v.stress,scale(v.utility,p),v.check]),
  [],['开始日','结束日','用途',...set.map(r=>nameOf(r)+'盈亏 '+p.currency)],
  ...c.dates.map((t,i)=>[day(t.start),day(t.end),i<c.train?'筛选':'检查',...set.map(r=>r.summary.pnl[i])])]
 if(p.net){
  const keys=Object.keys(feeNames)
  rows.push([],['税后账单 · '+p.currency,'开始日','结束日','用途','本金','扣费前差价','分红','扣款前盈亏',...Object.values(feeNames),'过程费用合计','分红预扣','卖出预扣','分红补税','卖出补税','税款合计','可取回','净盈亏','净回报%'])
  for(const {summary:s,names} of set){
   for(const [i,t] of c.dates.entries()){
    const v=s.net?.records[i]
    rows.push([names.join(' · '),day(t.start),day(t.end),i<c.train?'筛选':'检查',p.amount,(v?.gross||0)-(v?.dividends||0),v?.dividends||0,v?.gross||0,
     ...keys.map(k=>v?.fees[k]||0),v?.costs||0,v?.withheld||0,v?.prepaid||0,v?.dividend||0,v?.capital||0,v?.tax||0,v?.balance??p.amount,s.pnl[i],s.pnl[i]*100/p.amount])
   }
  }
 }
 if(c.active){
  rows.push([],['服务','所选模型','返回模型','模型选择','决定因素','候选','持仓','合约',...judgeAxes,'规则分','模型分','平均加分','总分','最终选择'])
  for(const [i,t] of c.trials.entries())for(const v of c.ratings)rows.push([providers[t.provider],t.requested,t.model,t.pick,judgeAxes[t.factor],v.label,v.summary.rows.map(r=>r.symbol+' × '+r.quantity).join(' | '),v.summary.option?.id,...v.grades[i],v.utilityBp,v.totals[i],v.bonus,v.overall,c.winner.label])
  rows.push([],['模型收到的比较项','单位',...c.ratings.map(v=>v.label)])
  for(const [key,name,unit] of signals)rows.push([p.net&&key==='feeBp'?'平均过程费用':name,unit==='每万'?'每万本金':unit,...c.ratings.map(v=>v.summary.evidence[key])])
 }
 return rows
}
