import {$,$$,icon,fmt,esc,prices,amountDigits,pct,positive,day,dateNum,ymd,CUR,MARKET,TERM,opt,btn,tool,seg,tag,kv,metric,ident,logo,symbolOf,csvFile,colors,toast,write,read,searchFor,returnPct,ddCurve,compareParts,short} from './base.js'
import {adjustment,chartGroups} from './allocation.js'
import {screen,cancelSearch} from './screening.js'
import {judgeSetup,setup,paintSetup,reviewersFor,keyDialog,keyAction} from './model-settings.js'
import {reasonPanel,comparisonPanel,allocationRing,decisionRows,attachComparison} from './plan-view.js'
import {groupDistributions} from './group-view.js'
import {sharedHoldings} from './compare.js'
import {lines,legend,cleanPlots} from './charts.js'
import {historicalDistribution,contractBoard,listedBoard} from './machine.js'
import {portfolioRisk} from './sensitivity.js'
import {impactOrder,table,simpleBasis} from './rating.js'
import {coveredScenarios} from './risk-model.js'
import {identityFields,identityDefaults,identityForm,identitySummary,investorScope,categories,defaultKinds} from './investor.js'
import {optionForm,optionDefaults,optionPosition,contractSummary} from './derivatives.js'
import {validBook,quoteTime} from './option-analysis.js'
import {isCoin,symbolFromId,loadListed,listedBook,modelReady} from './listed-analysis.js'
import {quoteLabel,shortName} from './listed-view.js'
import {accountGreeks} from './listed-position.js'
import {cashContext,compareCash,toDay,accountEntry} from './cash-ledger.js'
import {netRanks,netColumns,netExport} from './net-view.js'
import {spotScenarioAccount,optionRisk} from './portfolio-net.js'
let directory=[],listedSeries=null,request=0
let lastTax=null,original=null,netCache=null
// Identity follows the active tax settings. A separate draft keeps a
// temporary personal scenario from changing a previously saved profile.
function syncIdentity(st){
 const active=st.account?st.tax:null
 if(lastTax===active)return
 if(active){
  if(!lastTax){
   original={draft,committed}
   draft=structuredClone(draft)
   draft.save=false
  }
  const currency=st.cur
  Object.assign(draft,{region:active.region,us:active.usPerson?'美国人士':'非美国人士',
   role:draft.role||'个人投资者',amount:st.account.amount.toFixed(amountDigits(currency)),
   limit:draft.currency===currency?draft.limit:'',currency,cost:'',term:draft.term||st.term,enabled:false})
 }else if(original){
  draft=original.draft
  original=null
 }
 lastTax=active
 netCache=current=committed=null
}
function personal(st,currency,amount){
 if(!st.account)return null
 if(!(amount>0&&Number.isFinite(amount)))return null
 if(netCache&&netCache.currency===currency&&netCache.amount===amount&&netCache.tape===st.tape)return netCache
 const a=currency===st.cur?st.account:cashContext(st.tax,st.tape,currency)
 netCache=Math.abs(a.amount-amount)<1e-10?a:{...a,amount}
 return netCache
}
let draft,committed=null,gen=0,current=null,chain=[],delivery={},updating=false
const blank=()=>({amount:'',currency:'',term:'',limit:'',markets:['US','HK','KR'],kinds:[...defaultKinds],skip:[],cost:'',save:false,onlyStars:false,...identityDefaults,...optionDefaults,goal:'balance',judge:'rules'})
const num=v=>Number(String(v).replace(/[,\s，]/g,''))
const value=v=>esc(v??'')
const mark=b=>b?'checked':''
const terms=Object.fromEntries(Object.entries(TERM).map(([t,a])=>[t,a[0]+' · '+a[1]]))
const names={US:'美股',HK:'港股',KR:'韩股'}
const sw=(label,id,checked)=>`<label class="check"><input type="checkbox" id="${id}" ${mark(checked)}> ${label}</label>`
function profile(ctx){
 const {st}=ctx
 const amount=num(draft.amount),net=personal(st,draft.currency||st.cur,amount)
 return {...draft,amount,limit:num(draft.limit),cost:net?0:num(draft.cost),budget:num(draft.budget),move:num(draft.move),only:draft.onlyStars?[...st.favorite]:null,...(net?{net}:{})}
}
function issues(){
 const missing=[]
 if(!String(draft.amount).trim())missing.push('金额')
 if(!draft.currency)missing.push('计价货币')
 if(!draft.term)missing.push('持有时间')
 if(!String(draft.limit).trim())missing.push('可接受亏损')
 if(missing.length)return '还需要填写'+missing.join('、')+'。'
 if(lastTax?.mode==='standard'&&draft.role==='机构投资者')return '常用个人税率不适用于机构账户。请在税费设置中改用账单税率。'
 if(!draft.kinds.length)return '请至少选择一类资产。'
 if(!draft.markets.length&&!draft.kinds.some(v=>['加密资产','期权'].includes(v)))return '请选择至少一个可买市场。'
 if(draft.kinds.includes('期权')&&!(num(draft.budget)>0&&num(draft.budget)<=5))return '请把期权的本金占比设在 0% 以上、5% 以内。'
 const amount=num(draft.amount),limit=num(draft.limit),cost=num(draft.cost)
 if(!Number.isFinite(amount)||amount<=0||amount>1e12)return '金额应大于零且不超过 1 万亿。'
 if(!Number.isFinite(limit)||limit<0||limit>amount)return '可接受亏损应在零和本次金额之间。'
 for(const v of [amount,limit])if(Math.abs(v-Number(v.toFixed(amountDigits(draft.currency))))>1e-8)return '请按'+CUR[draft.currency]+'的最小货币单位填写金额。'
 if(!Number.isFinite(cost)||cost<0||cost>=100)return '买入费用比例应在 0 至 100% 之间。'
 return ''
}
function displayedSkip(ctx){
 return draft.skip.map(s=>`<button type="button" class="pill" aria-label="取消排除 ${s}" data-do="allow" data-sym="${s}">${esc(s)}${icon('x',13)}</button>`).join('')
}
function updatePreview(ctx){
 const host=$('#contractPreview')
 if(!host)return
 const p=profile(ctx)
 if(!String(draft.limit).trim())p.limit=NaN
 host.innerHTML=contractSummary(p,ctx.st.data,chain)
 host.hidden=!host.innerHTML
}
function fields(ctx){
 return `<form id="allocationForm" class="panel padded allocationForm" autocomplete="off" novalidate>
 <div class="between"><h2>本次投资</h2>${btn('resetPlan','清空','rotate-ccw','ghost')}</div>
 <label class="field">可投资金额<input name="amount" inputmode="decimal" placeholder="例如 10,000" value="${value(draft.amount)}" required></label>
 <label class="field">计价货币<select name="currency" required>${opt({'':'选择货币',...Object.fromEntries(Object.keys(CUR).map(c=>[c,CUR[c]+' · '+c]))},draft.currency)}</select></label>
 <label class="field">计划持有时间<select name="term" required>${opt({'':'选择期限',...terms},draft.term)}</select></label>
 <label class="field">能接受的亏损金额 <span id="unitTip">${CUR[draft.currency]||''}</span><input name="limit" inputmode="decimal" placeholder="例如 1,000" value="${value(draft.limit)}" required></label>
 ${judgeSetup(draft)}
 ${identityForm(draft,ctx.st.tax&&ctx.st.account)}
 <fieldset class="marketChoices"><legend>可买的证券市场</legend>${Object.entries(names).map(([k,v])=>`<label class="check"><input type="checkbox" name="markets" value="${k}" ${mark(draft.markets.includes(k))}>${v}</label>`).join('')}</fieldset>
 <fieldset class="kinds"><legend>这次考虑的资产</legend>${Object.entries(categories).map(([k,v])=>`<label class="check"><input type="checkbox" name="kinds" value="${k}" ${mark(draft.kinds.includes(k))}>${v}</label>`).join('')}</fieldset>
 <div id="optionArea">${draft.kinds.includes('期权')?optionForm(draft,chain,directory,ctx.get):''}</div>
 <details ${draft.skip.length||draft.onlyStars||+draft.cost?'open':''}><summary>排除资产、限定自选${ctx.st.account?'':'和交易费用'}</summary>
 ${sw('只从我的自选中挑选','onlyStars',draft.onlyStars)}
 <label class="field">排除资产<input type="search" id="exclude" placeholder="输入名称或代码"></label><div id="removeOptions"></div>
 <div class="pills" id="pills">${displayedSkip(ctx)}</div>
 ${ctx.st.account?'<p class="hint">买卖、持有、换汇和转账按税费设置计算。这里的本金和货币只影响本次组合。</p>':`<label class="field">买入及换汇费用合计占成交额的比例（%）<input name="cost" inputmode="decimal" placeholder="默认 0" value="${value(draft.cost)}"></label>
 <p class="hint">按每笔买入价款估算一次。期权交易所费用另算。</p>`}
 </details>
 <div class="divider"></div>${sw('在本机保存这些条件','save',draft.save)}${ctx.st.account?'<p class="hint">组合条件包括本次的地区、本金和美国纳税身份。税率和收费在税费设置里另选是否保存。</p>':''}
 <p class="hint" id="formNote" role="status"></p>
 <button type="submit" class="btn primary">${icon('calculator')} 生成我的组合</button>
 <p class="hint security">${icon('lock-keyhole',13)} 身份和金额只在浏览器里使用。重新打开网站后，需重新选择模型、确认期权权限。本站不下单。</p>
 </form>`
}
function topPicks(ctx,model=ctx.st.data){
 const term=draft.term||ctx.st.term,cc=model.currency
 const valid=num(draft.amount)>0&&num(draft.amount)<=1e12&&draft.currency===cc
 const a=ctx.st.account&&personal(ctx.st,cc,valid?num(draft.amount):cashContext(ctx.st.tax,ctx.st.tape,cc).amount)
 const net=a&&netRanks({data:model,account:a},term)
 const items=model.assets.filter(z=>z.stats[term]?.rank).sort((a,b)=>a.stats[term].rank-b.stats[term].rank).slice(0,6)
 const preview=net?`<section class="panel padded"><div class="between"><h2>${TERM[term][0]}税后排行</h2>${tag(prices(a.amount,cc)+' 本金')}</div>
 <p>每项各用同一笔钱买入。填好亏损上限后，生成的组合会重新分配资金，合并计算税款和费用。</p>
 ${net.n?table(['单独买入','过程费用','税款','可取回','税后净回报'],net.qualified.slice(0,6).map(r=>{
  const x=r.legs[0].x
  return [`<a href="#asset/${x.symbol}">${ident(x,32)}</a>`,...[r.costs,r.tax,r.balance].map(n=>prices(n,cc)),`<span class="${positive(r.ret)}">${pct(r.ret)}</span>`]
 })):'<div class="callout warn">暂时没有满足本金和税费条件的资产。</div>'}
 <p class="hint">按${TERM[term][2]}的实际收盘和分红记录计算。${net.missing.length?net.missing.length+' 项缺少计税资料、行情或超出预算，未列入。':''}组合筛选还会考虑持有期限和亏损上限。</p>
 <a class="external blockHead" href="#rank">浏览全部资产 ${icon('arrow-right',14)}</a></section>`:`<section class="panel padded"><div class="between"><h2>${TERM[term][0]}统一榜</h2>${tag(CUR[cc]+'计价')}</div><p>资料填全并确认后，这里会显示每项可以分多少钱、留多少现金，以及市场下跌时可能损失的金额。</p>
 <div class="scroll blockHead"><table class="dataTable compact"><thead><tr><th>资产</th><th>综合分</th><th>${TERM[term][2]}回报</th><th>最大跌幅</th>${valid?'<th>高点投入后的最大损失</th>':''}</tr></thead><tbody>${items.map(x=>{const y=x.stats[term];return `<tr><td><a href="#asset/${x.symbol}">${ident(x,32)}</a></td><td class="blue">${fmt(y.score,1)}</td><td class="${positive(y.ret)}">${pct(y.ret)}</td><td>${pct(-y.dd)}</td>${valid?'<td>'+prices(num(draft.amount)*y.dd/100,cc)+'</td>':''}</tr>`}).join('')}</tbody></table></div>
 <p class="hint">这是统一榜的前六名。${meaning}最大跌幅按${TERM[term][3]}计算。${valid?'最后一列假设分别在高点投入 '+prices(num(draft.amount),cc)+'。':''}</p><a class="external blockHead" href="#rank">浏览全部资产 ${icon('arrow-right',14)}</a></section>`
 return `${preview}
 <section class="panel padded"><h2>选出组合的依据</h2>
 <ol class="steps"><li>按你的市场、期限和预算挑出不同的持仓，避开重复投资。分别试算平均分配、分散风险和给高分资产多分一些钱。</li>
 ${draft.kinds.includes('期权')?'<li>让能买的期权和每种现货配法一起比较，同时算出不买期权的结果。只买入，最多持有一种合约。</li>':''}
 <li>${net?'逐笔扣掉买卖和持有费用，按年度汇总应交税款。':'扣除费用，'}检查大跌时会损失多少钱。超过上限就少买，再用相同的历史行情比较每份方案。</li><li>先算每段的平均盈亏，再看最差的一成里平均亏了多少。选用模型时，它会给表现接近的方案打分，并选出一份。</li></ol>
 <a href="#methods" class="external">分配规则与研究依据 ${icon('arrow-right',14)}</a></section>`
}
function pickReason(l,t,data,detail=null,account=null){
 const x=l.x,y=x.stats[t],c=CUR[data.currency]
 if(account){
  const z=compareCash(account,x,toDay(y.start),account.day)
  const text=z.error?z.error:`${TERM[t][2]}用 ${prices(z.amount,data.currency)} 单独买入，扣掉 ${prices(z.costs,data.currency)} 费用和 ${prices(z.tax,data.currency)} 税款后可取 ${prices(z.balance,data.currency)}，净回报 ${pct(z.roi*100)}`
  return text+'。研究分 '+fmt(y.score,1)+'，统一榜第 '+y.rank+' 位。'
 }
 const amount=v=>fmt(Math.abs(v)*100,0)+' '+c
 const {high}=impactOrder(y,data.terms[t][2])
 const best=[
  `${{short:'三个月前',mid:'一年前',long:'三年前'}[t]}投 1 万${c}，到最近一次收盘${y.ret>=0?'赚了':'亏了'} ${amount(y.ret)}。打分时也看这期间的价格起伏。`,
  `过去每周选一天买，买完放 ${y.roll} 周。这样算了 ${y.trials} 次，有 ${y.wins} 次比同期收利息多赚了钱。`,
  `看${TERM[t][3]}跌得最厉害的那一段。如果在最高点时有 1 万${c}，到低点就少了 ${amount(y.dd)}。${data.assets.filter(v=>v.stats[t]?.dd>y.dd).length>y.count/2?`它比榜上大多数投资跌得少。`:`榜上有 ${data.assets.filter(v=>v.stats[t]?.dd>y.dd).length} 项跌得更多。`}`,
  '过去股市下跌、利率上升等时候，它的表现合起来比较好。',
  ({股票:'这项主要看公司的赚钱能力和买入价格。',债券:'这项主要看过去分到的钱、利率变化的影响和每年的费用。',股票基金:'这项主要看基金买的股票贵不贵、钱是否集中在少数公司，以及每年的费用。',房地产:'这项主要看过去派了多少钱和持有成本。',商品:'这项主要看费用、大家担心物价上涨时的表现，以及股票和债券一起跌时的表现。',加密资产:'这项主要看周末的交易和比特币下跌时的表现。'})[x.category],
  '综合比较每天成交的钱和价格起伏，交易条件的得分较高。'
 ][high.i]
 const type=['涨幅和起伏','在不同日子买入的结果','遇到大跌时保住了多少钱','市场变化的影响','这类投资自身的特点','成交情况'][high.i]
 const fact=high.i===4&&detail?.basis?simpleBasis(detail):best
 return `${TERM[t][0]}榜共 ${y.count} 项，它排第 ${y.rank}，得 ${fmt(y.score,1)} 分。${high.d>.05?high.i===2?fact+'这点对得分帮助最大。':type+'加分最多。'+fact:'六项里没有一项明显高于 50 分。'}`
}
export function reasonForSelection(l,t,data){return pickReason(l,t,data)}
export const meaning='分数高，说明过去的表现、价格和风险更符合这套挑选条件。光看分数，算不出下次赚钱的把握。'
function portfolioBreakdown(plan,net){
 const a=plan.impact
 if(!a)return '<p class="hint">可比较的共同记录不足，按各项自己的涨跌幅度分配。</p>'
 const v=a.largest,f=n=>pct(100*n,2,false)
 const portion=x=>pct(plan.lines.find(l=>l.x.symbol===x.symbol).portion,2,false)
 return `<section class="panel padded"><div class="between"><h2>${plan.op?'现货部分的波动来源':'对账户涨跌的影响'}</h2>${tag(a.n+' 周记录'+(net?' · 原始市价波动':''))}</div>
 <p>${esc(v.x.name)} 用了本金的 ${portion(v.x)}，对${plan.op?'现货':'整个账户'}涨跌的影响最大。按过去的记录估算，如果把这笔钱留作现金，其他投资照旧，${plan.op?'仅现货带来的年波动':'账户每年的起伏'}会从 ${f(a.risk)} 变成 ${f(v.without)}。</p>
 <p class="hint">这里的起伏是每年涨跌幅通常偏离平均数的程度。实际亏损可能大得多。</p>
 ${table(['投资','占本金','占总波动','改留现金后的年波动'],a.rows.map(r=>[esc(r.x.symbol),portion(r.x),f(r.contribution),f(r.without)]))}
 <details><summary>金额的分配和计算依据</summary><p>${plan.method==='tilt'?'试算后在两项投资之间调整金额。':plan.method==='equal'?'按相同金额分配，再按单项上限调整。':plan.method==='score'?'按分数的平方分配，分数高的多分。':plan.budgeted?'先让每项对账户波动的影响尽量接近，再按单项上限和能买的数量调整。':'本次使用各项波动率的倒数分配。'}有时一项下跌，另一项上涨，两个变化会抵消一部分。占总波动为负，说明这项在当前分配下起到了抵消作用。</p><p>用 ${a.n} 个共同周估计相关性，向零收缩 ${f(a.shrink)}。每项的方差取本期估计和共同周估计的平均值。成交后各项占本金的比例记作 w，协方差矩阵记作 Σ。占总波动的比例为 wᵢ(Σw)ᵢ/(wᵀΣw)。最后一列把对应的 wᵢ 设为 0，重新计算 √(wᵀΣw)，不分给其他持仓。</p></details></section>`
}
function skipHTML(plan){
 return `<details><summary>没有入选的 ${plan.removed.length} 项及原因</summary>
 <div class="scroll excluded"><table class="dataTable"><thead><tr><th>资产</th><th>排除原因</th></tr></thead><tbody>${plan.removed.map(({x,why})=>`<tr><td><a href="#asset/${x.symbol}">${esc(x.name)} · ${x.symbol}</a></td><td>${esc(why)}</td></tr>`).join('')}</tbody></table></div></details>`
}
export function marketView(plan,data,ds,net=null){
 const env=data.policy.environment
 const result=coveredScenarios(plan.lines,ds,env),c=plan.currency
 if(!result.covered)return '<section class="panel padded"><h2>市场变化的影响</h2><p>这批投资和市场的关系不够稳定，暂时无法估算。</p></section>'
 if(net){
  const base=spotScenarioAccount(net,plan.lines,{days:7})
  const diff=impacts=>{
   const v=spotScenarioAccount(net,plan.lines,{days:7,change:l=>({move:(impacts[l.x.symbol]||0)/l.value})})
   return v.balance-base.balance
  }
  for(const row of result.cases){
   row.impact=diff(Object.fromEntries(row.effects.map(e=>[e.symbol,e.change])))
   row.effects=row.effects.map(e=>({symbol:e.symbol,change:diff({[e.symbol]:e.change})})).sort((a,b)=>a.change-b.change)
  }
 }
 const money=n=>(n<0?'少 ':'多 ')+prices(Math.abs(n),c,amountDigits(c))
 const rows=result.cases.map((v,i)=>[v.name,i===0||i===3?pct(100*Math.expm1(-v.sd/100)):fmt(v.sd,3)+' 个百分点',money(v.impact),v.effects[0]?.change<0?v.effects[0].symbol+' · '+money(v.effects[0].change):'—'])
 const worst=result.cases.reduce((a,b)=>a.impact<b.impact?a:b)
 return `<section class="panel padded"><div class="between"><h2>市场变化对持仓的影响</h2>${tag(net?'税后可取金额的变化':'按试算投入金额估算')}</div>
 <p>${plan.op?'不计期权，':''}投出去的 ${prices(plan.spotValue??plan.invested,c)} 里，有 ${prices(result.covered,c)} 能用过去的记录估算。${worst.impact<0?'四种变化中，'+worst.name+'对这部分最不利。按表中幅度估算，这部分投资一周的回报比平常少约 '+prices(-worst.impact,c)+'。':'下表分别估计四种变化对这部分钱的影响。'}</p>
 ${table(['单独发生','一周变化','比平常多或少','减少最多的一项'],rows)}
 <p class="hint">${result.omitted.length?'未计入 '+result.omitted.join('、')+'，这些投资的资料不足，或过去的关系没能通过近期检验。':''}${net?'和持有一周后原价卖出相比，每次只改变一个条件，整个账户重新扣税扣费。最后一列单独计算每项的影响，未假设新的分红。':'每次只改变一个条件，把有依据的每笔金额乘以当周回报变化后相加。'}表里的四行不相加，不代表最大亏损。${env.cutoff} 截止。</p></section>`
}
export function resultsHTML(plan,p,data,holdings,matrix,ds){
 const c=p.currency,items=plan.lines.map(v=>v.x),cashColor='#bdc8da',costColor='#e2a8b7',f=v=>prices(v,c,amountDigits(c))
 const shared=sharedHoldings(items,holdings,plan.lines.map(l=>l.weight))
 const intro=`<div class="between"><h2>${TERM[p.term][0]}配置方案</h2>${tag(CUR[c]+' · '+TERM[p.term][1],'blue')}</div>${identitySummary(p)}${!plan.op?optionPosition(plan,p):''}`
 if(!items.length&&!plan.op)return `<section class="panel padded">${intro}${reasonPanel(plan,p)}<div class="callout warn">${esc(adjustment(plan,p))}</div>${kv('未分配金额',f(plan.cash))}${kv('现金比例','100%')}${btn('planCSV','导出分配表','download')}${skipHTML(plan)}<p class="hint">现金按本币计，不计算利息和通胀。</p></section>${comparisonPanel(plan,p)}`
 const positions=plan.lines.map((l,i)=>({...l,color:colors[i],name:l.x.name}))
 if(plan.op)positions.push({...plan.op,color:'#7862c4',name:plan.op.q.listed?shortName(plan.op.q):plan.op.q.id})
 positions.push({name:'留用现金',color:cashColor,value:plan.cash,portion:plan.cashPortion})
 if(plan.fees)positions.push({name:p.net?'入金和买入费用':'预计费用',color:costColor,value:plan.fees,portion:plan.costPortion})
 const {series}=plan,max=Math.max(p.limit,...plan.cases.map(v=>v.loss))||1
 const pairs=[]
 items.forEach((x,i)=>items.slice(i+1).forEach(y=>pairs.push({x,y,...compareParts(x,y,matrix)})))
 pairs.sort((a,b)=>b.corr-a.corr)
 return `<section class="panel padded">${intro}
 <div class="metrics summaryMetrics">${metric('本次资金',f(plan.amount))}${metric('实际投入',f(plan.invested),(items.length+Number(!!plan.op))+' 项资产','blue')}${metric('留用现金',f(plan.cash),pct(plan.cashPortion,2,false))}${metric(p.net?'入金和买入费用':'预计买入费用',f(plan.fees),p.net?'卖出和税款另列':plan.op?'含期权交易费':pct(p.cost,2,false)+' 费率')}</div>
 ${reasonPanel(plan,p)}
 ${allocationRing(positions,p)}</section>
 ${plan.op?'<section class="panel padded" id="planBoard"></section>':''}
 ${comparisonPanel(plan,p)}
 <section class="panel padded">
 <div class="between"><h2>买入明细</h2>${tag('已按最小交易单位取整')}</div>
 <div class="callout">${esc(plan.summary||adjustment(plan,p))}${plan.single?' 现货只选出一项，单项风险没有分散。':''}</div>
 <div class="scroll"><table class="dataTable allocations"><thead><tr><th>资产</th><th>数量</th><th>金额</th><th>占本金</th><th>综合分</th></tr></thead><tbody>
 ${positions.map(l=>`<tr><td><div class="flex"><i class="assetDot" style="background:${l.color}"></i>${l.x?`<a href="#asset/${l.x.symbol}">${ident(l.x,30)}</a>`:l.q?`<a class="blue" href="#options/${l.q.id}/${p.move}">${esc(l.name)}</a>`:l.name}</div></td><td>${l.quantity?l.quantity.toLocaleString('en-US',{maximumFractionDigits:9}):'—'}</td><td>${f(l.value)}</td><td>${pct(l.portion,2,false)}</td><td>${l.x?fmt(l.x.stats[p.term].score,1):'—'}</td></tr>`).join('')}
 <tr><td><strong>合计</strong></td><td></td><td><b>${f(plan.amount)}</b></td><td><b>100.00%</b></td><td></td></tr></tbody></table></div>
 <div class="between blockHead">${btn('planCSV','导出分配表','download')}<small>${items.length?'现货收盘价 · '+data.asOf:''}${plan.op?'　期权 · '+(plan.op.q.listed?quoteLabel(plan.op.q):quoteTime(plan.op.q.timestamp)):''} · 数量向下取整</small></div>
 <p class="hint">${p.net?'金额表只扣入金和买入时的费用。下方各情景会把持有、卖出、换回、税款和出金一起扣完。现金不计息。':`按你填的比例估算买入和换汇费用。${plan.op?'期权按卖方报价买入，计入已列明的交易所费用。':''}未计现货买卖差价、卖出费用和个人税款。现金不计息。`}</p>
 ${plan.op?optionPosition(plan,p):''}</section>
 ${items.length>1?portfolioBreakdown(plan,p.net):''}
 ${items.length?marketView(plan,data,ds,p.net):''}
 <section class="panel padded"><div class="between"><h2>不同情况下的估计亏损</h2>${tag('可接受亏损 '+f(p.limit))}</div>
 <div class="cases">${plan.cases.map(v=>`<div><span>${v.title}</span><span class="bar"><i style="width:${100*v.loss/max}%"></i></span><b>${f(v.loss)}</b></div>`).join('')}</div>
 <p class="hint">${plan.op?'每次都假设期权买入成本全部亏掉，不把可能赚到的钱当成保护。':''}${items.length&&!series.error?`按金额算，${plan.op?'现货在':''} ${series.peak} 到 ${series.trough} 跌得最多，少了 ${f(series.loss)}。`:''}这些假设无法覆盖所有情况。</p>
 <details><summary>查看冲击假设与调整前的试算</summary>
 <p>股市下跌时，股票、股票基金、房地产均跌 25%。汇率变化只冲击以外币交易的部分，无法穿透基金底层的汇率对冲。利率上升时，按债券的假设久期估算价格变化，每一年约跌 1%。商品和加密资产分别跌 20%、50%。叠加时逐项相乘。${p.net?'按短期 31 天、中期 365 天、长期 1,095 天估算费用，假设期间没有另行分红。历史跌幅一项用原始市值的最大金额跌幅，加上价格不变时的往返税费。':'只计一次买入费用。'}</p>
 ${plan.lines.filter(l=>l.x.duration).map(l=>kv(esc(l.x.name)+' · 假设久期',l.x.duration+' 年')).join('')}
 <div class="scroll"><table class="dataTable"><thead><tr><th>情景</th><th>调整前</th><th>调整后</th></tr></thead><tbody>${plan.cases.map((a,i)=>`<tr><td>${a.title}</td><td>${f(plan.before.cases[i].loss)}</td><td>${f(a.loss)}</td></tr>`).join('')}</tbody></table></div></details></section>
 ${items.length?`${series.error?`<section class="panel padded"><h2>现货历史试算</h2><p>${esc(series.error)}。其余方案按各段所需资料分别核算。</p>${btn("tax","核对税费")}</section>`:`<section class="panel padded"><div class="between"><h2>${plan.op?'现货和现金的历史表现':'按这份分配回看过去'}</h2>${tag(day(series.dates[0])+' 至 '+day(series.dates.at(-1)))}</div>
 <div class="metrics">${metric(p.net?'期末税后可取':'期末余额',f(series.values.at(-1)))}${metric(p.net?'累计净回报':'累计回报',pct((series.values.at(-1)/(plan.spotAmount||p.amount)-1)*100))}${metric('从高点最多跌了',pct(series.rate*100,2,false))}</div>
 <div class="plot" id="portfolioLine"></div><p class="hint">${plan.op?'不含期权及其费用，按余下的 '+f(plan.spotAmount)+' 计算。':''}${p.net?`把过去 ${series.dates.length} 个共同交易日的涨跌、汇率和派息比例用到今天的持仓上。每天都算一次，如果当日全部卖出，缴税、付费后还剩多少钱。分红留作现金，账户固定费用只算一份。`:`用今天选出的比例回看 ${series.dates.length} 个共同交易日。期初按金额买入，持有期间不调仓，现金保留原值。扣除一次买入费用，分红按再投入计算。`}这段历史包含选出组合时已经看到的数据。</p></section>`}
 <section class="panel padded"><h2>入选理由和风险</h2>
 <p>${meaning}</p>
 ${plan.lines.map(l=>`<div class="pick"><a href="#asset/${l.x.symbol}">${ident(l.x,32)}</a><div><p>${esc(pickReason(l,p.term,data,ds[l.x.symbol],p.net))}</p><p class="hint">${esc(l.x.risk)}</p></div>${tool('omit','排除 '+l.x.name,'ban','',symbolOf(l.x))}</div>`).join('')}
 <p class="hint">点右侧的排除图标，可以去掉对应资产再试算。基金明细可能不完整，未披露的重合无法识别。</p>
 ${pairs.length?kv('最常一起涨跌的两项',pairs[0].x.symbol+' 与 '+pairs[0].y.symbol+' · 相关系数 '+fmt(pairs[0].corr,2)):''}
 ${shared.length?`<details><summary>共同持仓及其在本次资金中的占比</summary>${shared.slice(0,24).map(s=>kv(esc(s.n)+' · '+esc(s.sym),pct(s.total,3,false))).join('')}<p class="hint">按已知持仓和本次金额加权，列出最多 24 项。实际重合可能更多。</p></details>`:''}
 ${skipHTML(plan)}</section>
 ${portfolioRisk(plan,p.net)}
 ${series.error?'':'<section class="panel padded" id="planHistory"></section>'}
 <section class="panel padded" id="groupPlots"></section>`:`<section class="panel padded">${skipHTML(plan)}<p class="hint">本次只买期权，余款为现金。不把标的的历史收益当成期权持仓收益。</p></section>`}`
}
function updateDraft(form){
 const f=new FormData(form)
 for(const k of ['amount','limit','term','currency','cost','goal','judge','primary','secondary',...identityFields]){
  if(lastTax&&['us','region','cost'].includes(k))continue
  draft[k]=String(f.get(k)??'')
 }
 draft.kinds=f.getAll('kinds')
 if(f.has('underlier')){
  for(const k of ['underlier','optionSide','optionExpiry','optionId','move','budget'])draft[k]=String(f.get(k)??'')
  for(const k of ['opWindow','optionRule'])if(f.has(k))draft[k]=String(f.get(k))
  draft.enabled=f.has('enabled')
 }
 if(!draft.kinds.includes('期权'))draft.enabled=false
 draft.markets=f.getAll('markets')
 draft.onlyStars=$('#onlyStars',form).checked
 draft.save=$('#save',form).checked
}
function invalidate(ctx){
 cancelSearch()
 const submit=$('#allocationForm button[type="submit"]')
 if(submit)submit.disabled=false
 paintSetup(draft)
 const g=++gen;current=committed=null
 updatePreview(ctx)
 if(!draft.save&&!lastTax){write('profile',null);ctx.st.profile=null}
 if($('#optLimit')){
  const size=num(draft.amount)*num(draft.budget)/100
  $('#optLimit').textContent=(size>0&&CUR[draft.currency]?'按所填比例最多用 '+prices(size,draft.currency)+'。':'')+'上限为 5%，还受可接受亏损限制。'+(isCoin(draft.underlier)?'买入数量不超过卖方挂单量。':'按整张计算。缺少卖方数量时只试算一张。')
 }
 $('#identityStatus').textContent=identityFields.some(k=>draft[k])?'已填写':'选填'
 $('#unitTip').textContent=CUR[draft.currency]||''
 $('#formNote').textContent=issues()||'条件已填好，确认后生成配置。'
 $('#planResults').innerHTML=topPicks(ctx)
 cleanPlots()
 if(draft.currency&&draft.currency!==ctx.st.cur)ctx.universe(draft.currency).then(data=>{
  if(g===gen&&$('#planResults'))$('#planResults').innerHTML=topPicks(ctx,data)
 }).catch(()=>{if(g===gen&&$('#formNote'))$('#formNote').textContent='该币种行情暂时不可用。'})
}
async function calculate(ctx,submitted=false){
 const p=profile(ctx),host=$('#planResults'),id=++gen
 if(issues()){invalidate(ctx);return}
 const {st,universe,detail,cached}=ctx
 p.reviewers=reviewersFor(p)
 if(submitted){
  committed={...draft,skip:draft.skip.slice(),markets:draft.markets.slice(),kinds:draft.kinds.slice()}
  if(draft.save){st.profile=committed;if(!write('profile',{...committed,enabled:false,judge:'rules',primary:undefined,secondary:undefined}))toast('浏览器未允许保存，条件只保留在本次使用中。')}
  else if(!lastTax)write('profile',null)
 }
 $('#formNote').textContent=p.save?'已按本次输入计算，条件保存在本机。':'条件只保留在当前页面。'
 $('#contractPreview').hidden=true
 cancelSearch()
 const button=$('#allocationForm button[type="submit"]')
 button.disabled=true
 host.innerHTML='<div class="loading" role="status">核对持仓和共同交易日…</div>'
 if(submitted)host.scrollIntoView({block:'start'})
 try{
  if(st.stale)throw Error('行情已过期，请在数据与设置中更新后重试。')
  const [model,matrix,holdings]=await Promise.all([universe(p.currency),detail('matrix',p.currency),cached('holdings')])
  if(!host.isConnected||id!==gen)return
  const fresh=()=>host.isConnected&&id===gen&&ctx.valid()
  const progress=s=>{if(fresh())host.firstElementChild.textContent=s}
  const built=await screen(ctx,p,model,matrix,chain,delivery,fresh,progress,submitted)
  if(!built||!fresh())return
  const {plan,ds}=built
  current={p,plan}
  host.innerHTML=resultsHTML(plan,p,model,holdings,matrix,ds)
  attachComparison(plan,p)
  if(plan.op?.q.listed)listedBoard($('#planBoard'),plan.op.q,plan.optionSeries||listedSeries,plan,ctx.api)
  else if(plan.op)contractBoard($('#planBoard'),plan.op.q,plan)
  if(plan.lines.length){
   if(!plan.series.error)lines($('#portfolioLine'),[{...plan.series,name:p.net?'税后可取':'账户余额'}],{format:v=>prices(v,p.currency)})
   if(!plan.series.error)historicalDistribution($('#planHistory'),{...plan.series,name:plan.op?'现货和现金':'本组合',unit:CUR[p.currency]+'计价 · 按共同收盘日'+(p.net?' · 税后余额':'')+(plan.op?' · 不含期权':'')})
   const groups=chartGroups(plan.lines.map(l=>l.x),matrix)
   groupDistributions($('#groupPlots'),groups,ds,plan.series.dates,matrix,p.currency)
  }
  if(submitted)host.scrollIntoView({block:'start'})
 }catch(err){
  if(id===gen&&host.isConnected)host.innerHTML=`<div class="panel padded"><h2>暂时无法试算</h2><p>${esc(err.message)} 请核对本机数据后重试。</p><a href="#data" class="external">查看数据与设置</a></div>`
  console.error(err)
 }finally{if(id===gen)button.disabled=false}
 cleanPlots()
}
async function selectListed(ctx,symbol){
 const id=++request
 chain=chain.filter(q=>!q.listed)
 listedSeries=null
 if(isCoin(symbol)||!directory.some(v=>v.asset===symbol))return
 const data=await loadListed(ctx,symbol).catch(()=>null)
 if(id!==request||!data||ctx.st.route!=='portfolio')return
 chain.push(...data.quotes.filter(q=>listedBook(q,true)&&modelReady(q)))
 delivery[symbol]=data.history;listedSeries=data.series
}
export async function openPage(ctx){
 const {main,st}=ctx
 if(!draft){
  draft={...blank(),...st.profile,enabled:false}
  if(!['balance','safe','growth'].includes(draft.goal))draft.goal='balance'
  // Reopening the app never opts a user into a paid request.
  draft.judge='rules'
  if(st.profile&&!st.profile.kinds&&st.profile.markets?.includes('CR'))draft.kinds.push('加密资产')
  draft.markets=draft.markets.filter(k=>Object.hasOwn(names,k))
  if(st.profile)committed={...draft}
 }
 syncIdentity(st)
 const [q,h,cat]=await Promise.all([ctx.api('options').catch(()=>[]),ctx.api('delivery').catch(()=>({})),ctx.api('listed').catch(()=>({items:[]})),setup(ctx)])
 if(!ctx.valid())return
 chain=q.filter(validBook);delivery=h;directory=cat.items
 await selectListed(ctx,st.returning&&symbolFromId(st.code)||draft.underlier)
 if(!ctx.valid())return
 const preset=chain.find(v=>v.id===st.code)
 if(st.code&&st.returning){
  if(preset){
   if(!draft.kinds.includes('期权'))draft.kinds.push('期权')
   Object.assign(draft,{underlier:preset.asset,optionSide:preset.side,optionExpiry:String(preset.expiry),optionId:preset.id,enabled:false,move:[5,10,20].includes(st.target)?String(st.target):'10'})
   committed=current=null
  }else{draft.enabled=false;committed=current=null;toast('原合约不在本次报价里，未加入组合。')}
 }
 main.innerHTML=`<div class="between pageHead"><div><h1>投资组合</h1><div class="subtitle">按同一笔本金，比较${st.account?'税后净回报、亏损和全部费用':'回报、亏损和交易费用'}</div></div><a class="btn" href="#rank">${icon('arrow-left',15)} ${st.account?'税后排行':'统一榜'}</a></div><div id="contractPreview" hidden></div><div class="formLayout">${fields(ctx)}<div id="planResults" class="stack"></div></div>`
 const form=$('#allocationForm')
 form.oninput=e=>{
  if(e.target.id==='exclude'){
   const s=e.target.value.trim()
   $('#removeOptions').innerHTML=s?ctx.quickList(s,'exclude',draft.skip,5):''
   return
  }
  if(e.target.tagName==='SELECT'||e.target.type==='checkbox')return
  updateDraft(form);invalidate(ctx)
 }
 form.onchange=async e=>{
  const field=e.target.name
  if(e.target.id==='exclude')return
  updateDraft(form)
  if(draft.term==='short')draft.opWindow='31'
  if(['underlier','optionSide'].includes(field))draft.optionExpiry=''
  if(['underlier','optionSide','optionExpiry'].includes(field))draft.optionId=''
  if(['underlier','optionSide','optionExpiry','optionId','markets',...identityFields].includes(field))draft.enabled=false
  if(field==='underlier'){
   const selected=draft.underlier
   invalidate(ctx)
   $('#optionArea').innerHTML='<p class="hint">正在读取 '+esc(selected)+' 的期权报价…</p>'
   await selectListed(ctx,selected)
   if(!form.isConnected||selected!==draft.underlier)return
  }
  if(field==='optionId'&&draft.optionId&&!draft.optionExpiry)draft.optionExpiry=String(chain.find(q=>q.id===draft.optionId)?.expiry||'')
  if(['underlier','optionSide','optionExpiry','optionId','term','kinds','currency','markets',...identityFields].includes(field)){
   $('#optionArea').innerHTML=draft.kinds.includes('期权')?optionForm(draft,chain,directory,ctx.get):''
  }
  invalidate(ctx)
 }
 form.onsubmit=e=>{
  e.preventDefault();updateDraft(form)
  const note=issues()
  if(note){invalidate(ctx);toast(note);return}
  calculate(ctx,true)
 }
 if(committed&&!issues())await calculate(ctx)
 else invalidate(ctx)
 if(preset&&!issues()&&!committed)$('#optionArea')?.scrollIntoView({block:'nearest'})
}
export async function action(a,b,ctx){
 if(a==='openKey'){keyDialog(ctx,draft);return}
 if(a==='applyKey'||a==='clearKey'){
  if(await keyAction(ctx,a==='clearKey',b,draft)&&ctx.st.route==='portfolio'&&$('#allocationForm')&&draft.judge!=='rules')invalidate(ctx)
  return
 }
 if(a==='focusOption'){
  $('#optionArea')?.scrollIntoView({block:'center'})
  $('#optionArea [name="underlier"]')?.focus({preventScroll:true})
  return
 }
 if(a==='renewChain'&&!updating){
  updating=true;b.disabled=true;b.textContent='更新中…'
  try{
   const r=await ctx.api(isCoin(draft.underlier)?'refresh-options':'refresh-chain/'+draft.underlier,{})
   toast(r.message)
   if(ctx.st.route==='portfolio'){draft.enabled=false;committed=null;await ctx.render()}
  }catch{toast('更新失败，保留原报价。')}
  finally{updating=false;b.disabled=false;b.textContent='更新报价'}
  return
 }
 if(a==='resetPlan'){
  cancelSearch()
  write('profile',null);draft=blank();ctx.st.profile=null;current=committed=lastTax=original=netCache=null;gen++
  ctx.go('rank');toast('已清空身份和组合条件。');return
 }
 if(['allow','exclude','omit'].includes(a)){
  const sym=b.dataset.sym
  if(a==='allow')draft.skip=draft.skip.filter(s=>s!==sym)
  else if(!draft.skip.includes(sym))draft.skip.push(sym)
  $('#pills').innerHTML=displayedSkip(ctx)
  $('#exclude').value='';$('#removeOptions').innerHTML=''
  $('#exclude').closest('details').open=true
  invalidate(ctx)
  if(a==='omit'){$('#allocationForm').scrollIntoView({block:'start'});toast('已排除 '+sym+'，再次确认可查看新组合。')}
 }
 if(a==='planCSV'&&current){
  const {plan,p}=current,a=plan.op
  const extra=a?[[a.q.id,a.q.side==='put'?'买入看跌期权':'买入看涨期权',a.quantity,a.value,a.portion,a.fee,(p.net?'买入及持有成本 ':'最多损失 ')+optionRisk(a)+' '+p.currency],]:[]
  const notes=a?[[],['合约','报价时间','方向假设%','回本价 '+(a.q.ccy||'USD'),'到期净盈亏 '+p.currency,'期权净收益率%','对本金影响%'],[a.q.id,a.q.listed?quoteLabel(a.q):quoteTime(a.q.timestamp),100*a.scenario.move,a.even,a.profit,a.scenario.roi*100,a.profit/p.amount*100]]:[]

  if(p.net&&a?.netExample){
   notes.push([],['指定涨跌幅下的账户',...netColumns()],[a.q.id,...netExport(a.netExample)],
    [],['标的涨跌%','期权带来的额外净盈亏','期权对买入成本的净回报%','全部过程费用','全部税款','账户净盈亏','账户税后可取'],
    ...a.netPath.map(r=>[100*r.move,r.profit,100*r.roi,r.costs,r.tax,r.total,r.balance]))
  }
  if(p.net&&plan.series?.taxes){
   notes.push([],['共同交易日 · 现货和现金','过程费用','税款','税后可取'],
    ...plan.series.dates.map((d,i)=>[day(d),plan.series.costs[i],plan.series.taxes[i],plan.series.values[i]]))
  }
  if(a?.q.listed){
   const g=accountGreeks(a,plan.lines.find(l=>l.x.symbol===a.q.asset)?.quantity||0)
   notes.push([],['合约','期权张数','每张股数','合约货币','账户换算汇率','账户 Delta（含同标的现货）','Gamma','Theta/天','Vega/百分点','Rho/百分点','过完一天价差','报价来源'],[a.q.id,a.quantity,a.q.size,a.q.ccy,a.rate,g.delta,g.gamma,g.theta,g.vega,g.rho,g.dayChange,a.q.url])
  }
  csvFile('观澜-配置试算-'+ctx.st.data.asOf,[['代码','名称','数量',p.currency+' 金额','比例%','买入费用','风险'],...plan.lines.map(l=>[l.x.symbol,l.x.name,l.quantity,l.value,l.portion,l.fee,l.x.risk]),...extra,['','现金','',plan.cash,plan.cashPortion??100],['',p.net?'入金和买入费用':'预计费用','',plan.fees,plan.costPortion??0],['','总额','',plan.amount,100],[],['假设情景','预计损失 '+p.currency],...(plan.cases||[]).map(k=>[k.title,k.loss]),...notes,...decisionRows(plan,p)])
 }
}
