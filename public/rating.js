import {fmt,pct,prices,signed,esc,TERM,CUR,kv,metric,external,icon,tag,btn,ymd,positive,day} from './base.js'
import {netTrials,assetCash,trialPanel,trialText,spotScenario,embeddedCost} from './net-view.js'
export const table=(header,rows,cls='')=>`<div class="scroll"><table class="dataTable ${cls}"><thead><tr>${header.map(v=>'<th>'+v+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
const unit=(c,n=10000)=>fmt(n,0)+' '+CUR[c]
const byType=x=>x.category==='股票'&&x.symbol!=='0823.HK'?'公司和股价':x.category==='债券'?'派息和利率':x.category==='股票基金'?'股价和持仓':x.category==='加密资产'?'交易和跌市':x.category==='商品'?'费用和分散风险':'派息和持有成本'
export function labels(data,x){
 return data.policy.labels.map((a,i)=>i===4&&x?byType(x):a)
}
export function impactOrder(y,w){
 const span=y.parts.map((v,i)=>({i,d:(v-50)*w[i]/100})).sort((a,b)=>b.d-a.d)
 return {high:span[0],low:span.at(-1)}
}
export function contributions(y,w,names){
 if(!y.rank)return ''
 const {high,low}=impactOrder(y,w)
 const text=high.d>.05?names[high.i]+'对得分帮助最大':'没有一项明显高于 50 分'
 const weak=low.d<-.05?'，'+names[low.i]+'拉低了总分':''
 return text+weak+'。'
}
export function cashTrial(y,c){
 if(!y?.rank)return ''
 return `假设每周买一笔，每笔放 ${y.roll} 周。${y.trials} 笔里，有 ${y.wins} 笔的回报超过了同期${CUR[c]}利息。`
}
export function summary(x,t,c){
 const y=x.stats[t]
 if(!y?.rank)return y?.issue||x.issue||'缺少可比记录。'
 const term={short:'三个月前',mid:'一年前',long:'三年前'}[t]
 const a=`${term}投 ${unit(c)}，到最近一次收盘${y.ret>=0?'赚了':'亏了'} ${prices(Math.abs(y.ret)*100,c)}。`
 const b=`另看${TERM[t][3]}跌得最多的一段，假如高点时有 ${unit(c)}，到低点就少了 ${prices(y.dd*100,c)}。`
 return a+b
}
export function caution(x,t){
 const y=x.stats[t]
 if(!y?.rank)return ''
 if(y.lagging)return '两段回报都低于同期利息。换个时间买，也有一半以上没赶上利息。'
 if(y.cashLead>0&&y.exBest<0)return '把涨得最好的一周换成只收利息，整段时间就比只收利息少赚了。'
 if(y.support<75)return '可用资料覆盖的分值不到四分之三，这个名次要谨慎看。'
 if(y.maxRank-y.minRank>=30)return '稍微改变各项分数的比重，名次就差了 '+(y.maxRank-y.minRank)+' 位。'
 return ''
}
export function scoreBars(d,t,y,x=null){
 if(!y?.parts)return ''
 const w=d.terms[t][2],names=labels(d,x)
 return `<div class="factorBars">${names.map((label,i)=>`<div title="${esc(label)} · 单项 ${fmt(y.parts[i],1)} 分，满分 100"><span>${esc(label)}</span><span class="bar"><i style="width:${y.parts[i]}%"></i></span><b>${fmt(y.parts[i]*w[i]/100,1)} <small>/ ${w[i]}</small></b></div>`).join('')}</div>`
}
export function rankSpan(y){
 return y.minRank===y.maxRank?'把各项的比重稍作调整，四次都排第 '+y.rank+' 名。':'稍微改动各项分数的比重，名次在第 '+y.minRank+' 到第 '+y.maxRank+' 之间。'
}
function priceText(n,c){
 return prices(10000+n*100,c)
}
export function simpleBasis(d,account=null,x=null){
 const a=d.basis
 if(!a)return ''
 const ok=a.rows.filter(r=>r.valid)
 if(!ok.length)return '同类资料不够，这一项按 50 分计算。'
 const by=label=>ok.find(r=>r.label===label)
 const amt=(v,unit='元')=>fmt(Math.abs(v),2)+unit
 const ep=by('每百元市值对应的利润'),cash=by('每百元市值对应的剩余现金'),p=by('股价是年度利润的几倍'),fees=by('每年收取的费用'),paid=by('过去一年派息占现价'),dur=by('利率升一个百分点时的估计跌幅'),crypto=by('比特币下跌时的平均涨跌')
 if(ep){
  const a='按现在的股价，每 100 元股票对应公司过去一年'+(ep.value>=0?'赚的 ':'亏的 ')+amt(ep.value)+'。'
  return a+(cash?'扣掉买设备、建厂等支出后，每 100 元股票对应的现金'+(cash.value>=0?'还剩 ':'缺口是 ')+amt(cash.value)+'。':'公司赚的钱未必全分给股东。')
 }
 const cost=fees?(account&&x?embeddedCost(account,x):'平均持有 1 万元，一年费用约 '+amt(fees.value*100)+'。'):''
 if(p)return '按这只基金持有的股票来算，公司过去一年每赚 1 元，对应的股价约为 '+amt(p.value)+'。'+cost
 if(paid&&account)return '过去一年每份派息合计相当于现价的 '+pct(paid.value,2,false)+'。实际到手的分红和税费在上方逐笔列出。'+cost
 if(paid)return '按现价每 100 元折算，过去一年派了约 '+amt(paid.value)+'。'+(dur?'假如利率从 3% 升到 4%，这 100 元估计会少 '+amt(dur.value)+'。':'今后派多少还会变。')
 if(crypto)return '过去三年，比特币下跌的那些周里，这项投资平均每周'+(crypto.value<0?'跌 ':'涨 ')+pct(Math.abs(crypto.value),2,false)+'。'
 if(fees)return cost
 const v=ok[0]
 return v.label+'为 '+fmt(v.value,2)+v.unit+'。'
}
function oneEntry(v,c){
 if(!v)return ''
 const diff=(v[2]-v[3])*100
 return `<strong>${v[0]} 至 ${v[1]}</strong><br>同样拿出 ${unit(c)}，买入后变成 ${priceText(v[2],c)}，只收同期利息会有 ${priceText(v[3],c)}。${diff===0?'两者相同。':'买入后'+(v[5]?'多 ':'少 ')+prices(Math.abs(diff),c)+'。'}`
}
export function timingHTML(x,t,c,detail,st){
 if(st?.account)return trialPanel(st,x,detail,t)
 const y=x.stats[t],rows=detail.timing?.[t]
 if(!y.rank||!rows?.length)return ''
 const worst=rows.reduce((a,b)=>a[2]<b[2]?a:b),bad=rows.filter(v=>v[2]<0).length
 return `<section class="panel padded timing"><div class="between"><h2>不同日子买入的结果</h2>${tag('每次持有 '+y.roll+' 周')}</div>
 <p>${cashTrial(y,c)}其中有 ${bad} 次到最后本金变少了。</p>
 <div class="timelineKey"><span>比利息多 ${y.wins} 次</span><span>没超过利息 ${rows.length-y.wins} 次</span></div>
 <div class="trials" role="group" aria-label="各次买入的结果">${rows.map((v,i)=>`<button data-do="readTrial" data-value="${i}" aria-pressed="${v===worst}" class="${v[5]?'beat':'behind'}" title="${v[0]} 买入 · ${pct(v[2])}" aria-label="${v[0]} 买入 · ${pct(v[2])}"></button>`).join('')}</div>
 <div class="between"><small>${rows[0][0]}</small><small>${rows.at(-1)[0]}</small></div>
 <div class="callout" id="trialRead"><b>回报最低的一次</b><br>${oneEntry(worst,c)}</div>
 <p class="hint">每格代表一次试算，点选可看当时的金额。遇到休市，用最近一次收盘价计算。相邻两次有许多天重叠，次数不能用来猜下次赚钱的机会。短期利率只用来作比较，存款实际利息可能不同。均未扣个人交易费和税款。</p></section>`
}
export function selectTrial(el,block,x,d,t,c,st){
 const i=Number(el.dataset.value)
 const out=block.querySelector('#trialRead')
 if(!out)return
 block.querySelectorAll('[data-do="readTrial"]').forEach(b=>b.setAttribute('aria-pressed',String(b===el)))
 out.innerHTML=st?.account?trialText(netTrials(st,x,d,t).items[i],x,c):oneEntry(d.timing[t][i],c)
}
function detailedScore(data,t,x,y,detail){
 const w=data.terms[t][2],names=labels(data,x)
 const sources=detail.exposures,r=detail.basis
 const sub=y.subparts
 const raw=[y.intervals.map(a=>pct(a.return)).join('、'),y.wins+' / '+y.trials,'最大跌幅 '+pct(y.dd,2,false),sources.available?'通过检验':'按 50 分',r.support+'% 有可比资料',sources.days+' 天']
 return `<details><summary>六项得分和计算过程</summary>
 ${table(['项目','观察值','单项分','占比','计入总分'],names.map((name,i)=>[name,raw[i],fmt(y.parts[i],3),w[i]+'%',fmt(y.parts[i]*w[i]/100,3)]))}
 <p>总分按未取整的数字相加。有实际依据的部分占 ${fmt(y.support,1)}%。缺资料的部分一律给中间的 50 分。高分说明过去的表现更符合这些条件，不能据此估算收益率或赚钱的概率。</p>
 <h4 class="blockHead">回报和起伏</h4>
 ${table(['起点','终点','买入回报','利息','扣利息后除以波动','单项分'],y.intervals.map((v,i)=>[v.from,v.to,pct(v.return),pct(v.cash),fmt(v.z,4),fmt(sub[i],2)]))}
 <p>两个区间各占 35%，分母采用 ${pct(y.annRisk,2,false)} 的年波动，按区间长度换算。另 30% 看每周多赚的钱和它的起伏。${y.weeklyCount} 周中，年化夏普比率为 ${fmt(y.sharpe,3)}。把相邻几周的影响也考虑进去后，算得 ${fmt(y.adjusted,3)}，这部分得 ${fmt(sub[2],2)} 分。</p>
 <h4 class="blockHead">换个买入日</h4><p>${y.trials} 次里 ${y.wins} 次超过同期利息，占这项分数的 65%。${y.benchReady?'和 '+esc(x.bench)+' 相比，'+y.benchTrials+' 次中有 '+y.beats+' 次回报更高。':'和 '+esc(x.bench)+' 的共同记录不够，按 50 分。'}这部分占 35%。${y.weeklyCount} 个有效周的期末余额比只收利息${y.cashLead>=0?'多 ':'少 '}${pct(Math.abs(y.cashLead),2,false)}。把相对利息表现最好的一周换成只收利息，差额为 ${pct(y.exBest)}。</p>
 <h4 class="blockHead">大跌和恢复</h4>
 ${table(['比较内容','幅度','单项分','占比'],[['最差 5% 交易日平均损失',pct(y.tail,3,false),fmt(sub[3],2),'40%'],['离高点最远的 10% 交易日平均跌幅',pct(y.cdar,3,false),fmt(sub[4],2),'35%'],['从高点最大跌幅',pct(y.dd,3,false),fmt(sub[5],2),'25%']])}
 <p>这段时间共有 ${y.n} 次收盘涨跌，其中 ${y.belowHigh} 次收盘仍没回到此前高点。按全榜与${esc(y.peerName)}分别比较，跌幅越小分越高。</p>
 <h4 class="blockHead">成交情况</h4><p>取最近 60 个交易日，有 ${sources.days} 天可用。${y.coverage[5]?'单日成交额的中位数是 '+prices(sources.dollars,'USD',0)+'。每日涨跌幅的绝对值（1% 记作 0.01）除以当日成交额（百万美元）后取平均，得到 '+fmt(sources.illiquidity,9)+'。两项各占一半。':'不足 48 天，按 50 分。'}成交额不等于你能按屏幕价格买到的数量。</p>
 <h4 class="blockHead">名次会随规则变化</h4>
 <p>${rankSpan(y)}把品种特点这一项统一按 50 分重算，排第 ${y.replayRank} 名。改用旧版三项规则，在相同名单和日期上排第 ${y.oldRank} 名。前者是历史检验采用的口径。名次变化不能用来判断未来涨跌。</p>
 <div class="links"><a href="#methods" class="external">完整规则与历史检验 ${icon('arrow-right',14)}</a>${btn('peers','导出评分明细','download','ghost')}</div></details>`
}
export function scoreCard(ctx,x,y,d){
 const {st}=ctx,t=st.term,model=st.data
 if(!y.rank)return `<h2>本期暂停评分</h2><p>${esc(y.issue||x.issue)}</p>`
 const names=labels(model,x)
 if(st.account){
  const z=assetCash(st,x)
  return `<div class="between"><h2>${TERM[t][0]}税后表现</h2>${z.rank?tag('税后第 '+z.rank+' 名','blue'):tag('待核对')}</div>
  <div class="scoreHero ${positive(z.ret)}">${pct(z.ret)}</div>
  <p>${esc(netTrials(st,x,d,t).text)}</p>
  ${table(['持有计划','税后回报','税后名次','研究分'],Object.entries(TERM).map(([term,a])=>{
   const v=assetCash(st,x,term)
   return [`<button class="${term===t?'blue':''}" data-do="term" data-value="${term}">${a[0]} · ${a[1]}</button>`,pct(v.ret),v.rank||'—',fmt(x.stats[term].score,1)]
  }))}
  <h3>公开研究分 · ${fmt(y.score,1)} / 100</h3>
  <p class="hint">研究分反映市场表现和产品特点。下方原始指标未扣个人税费，只用于复核评分。税后名次按到手回报计算。</p>
  ${scoreBars(model,t,y,x)}${detailedScore(model,t,x,y,d)}`
 }
 return `<div class="between"><h2>${TERM[t][0]}综合分</h2>${tag('全榜第 '+y.rank+' / '+y.count+' 名','blue')}</div>
 <div class="scoreHero">${fmt(y.score,1)}<small> / 100</small></div>
 <p>${esc(contributions(y,model.terms[t][2],names))}</p>
 ${scoreBars(model,t,y,x)}
 <p class="hint">每行右边是所得分数和这一项的满分。${rankSpan(y)}</p>
 <div class="callout">${esc(cashTrial(y,st.cur))}${esc(caution(x,t))}</div>
 <h3>三个期限的排名</h3>
 ${table(['计划持有','得分','全榜名次','最大跌幅'],Object.entries(TERM).map(([term,a])=>{
   const p=x.stats[term]
   return [`<button class="${term===t?'blue':''}" data-do="term" data-value="${term}">${a[0]} · ${a[1]}</button>`,fmt(p.score,1),p.rank||'—',pct(-p.dd)]
 }))}
 <p class="hint">${y.peerRank?esc(y.peerName)+'中排第 '+y.peerRank+' 名，共 '+y.peers+' 项。':''}${y.support<100?'有资料可比的部分占 '+fmt(y.support,1)+' 分，其余按一半得分计算。':'各项都有可比较的资料。'}</p>
 ${detailedScore(model,t,x,y,d)}`
}
function influence(d,c){
 const a=d.exposures
 if(!a.available)return '资料不足，或用过去的关系估算最近 26 周的涨跌，误差没比直接用平均值更小。这一项按 50 分算。'
 const env=d.exposures.impact
 const worst=env.indexOf(Math.min(...env))
 const text=['全球股市下跌','扣除通胀影响的利率上升','市场预期物价涨得更快','信用较差的公司债券走弱'][worst]
 return `四种情况里，${text}时对它最不利。按下表的变化幅度估算，持有 ${unit(c)}，一周的涨跌额比平常${env[worst]<0?'少':'多'}约 ${prices(Math.abs(env[worst])*100,c)}。这只是过去一起变动的情况。`
}
export function extraCards(data,x,t,d,st){
 const y=x.stats[t],a=d.exposures,b=d.basis,env=data.policy.environment
 if(!y.rank||!a||!b)return ''
 const personal=st?.account&&spotScenario(st.account,x,7)
 const net=!!personal&&!personal.error
 const shows=env.shocks.map((r,i)=>[r.name,i===0||i===3?pct(Math.expm1(-r.sd/100)*100):fmt(r.sd,3)+' 个百分点',net?prices(personal.diff(a.impact[i]/100),st.cur):pct(a.impact[i],3),pct(r.weight,1,false)])
 return `<div class="dual"><section class="panel padded"><div class="between"><h2>${esc(b.name)}</h2>${tag(fmt(y.parts[4],1)+' / 100','blue')}</div>
 <p>${esc(simpleBasis(d,st?.account,x))}</p>
 ${b.rows.map(v=>kv(esc(v.label),v.value==null?'暂无资料':fmt(v.value,2)+v.unit)).join('')}
 <details><summary>同类比较、资料日期和来源</summary>
 <p>可用资料占这一项的 ${b.support}%。每项至少要有 5 个可比对象。数量少时，让结果靠近 50 分，以免几家公司就决定高低。</p>
 ${b.rows.map(v=>`<div class="explainRow"><h4>${esc(v.label)} · 占 ${v.weight}%</h4><p>${esc(v.note)}${v.valid?'和 '+esc(v.group)+' 共 '+v.n+' 项比较，'+(v.higher?'越高':'越低')+'得分越高，调整后 '+fmt(v.part,2)+' 分。':esc(v.cause)+'，按 50 分。'}</p><small>${v.date?ymd(v.date)+'　':''}${external(v.url,'资料来源')}</small></div>`).join('')}</details>
 </section><section class="panel padded"><div class="between"><h2>市场变化的影响</h2>${tag(fmt(y.parts[3],1)+' / 100','blue')}</div>
 <p>${net&&a.available?'按最新价格买入，持有一周。下表比较单独发生一项变化时，税后可取金额与价格不变时相差多少。汇率不变，期间不派息。':st?.account&&a.available?'以下为市场价格变化，暂无税后金额。':esc(influence(d,data.currency))}</p>
 ${a.available?table(['单独发生','变动幅度',net?'税后金额变化':'周回报变化','比重'],shows):''}
 <p class="hint">每次只改变一项。市场最近三个月越接近表中某种情况，计算时越看重它。没通过检验时按中间的 50 分算。</p>
 <details><summary>四种情况和检验结果</summary>
 <p>按 ${env.cutoff} 或更早的记录，用 ${a.n} 个共同周估计。全球股票看 VT，实际利率用美国通胀保值国债，通胀预期用同期限两种国债收益率的差。高息债走弱指 HYG 相对美国国债基金 IEI 下跌。利率和债券主要反映美国市场。</p>
 <p>先用较早的记录估计它们通常怎么一起变动，再用最后 26 个有记录的周核对。${a.validation!=null?(a.validation>0?'相对只用过去的平均值，预测同期变化的平方误差减少了 '+pct(a.validation*100,1,false)+'。按这个比例保留偏离 50 分的部分。':'误差没有减小，按中性分。'):'记录不足，暂不使用。'}这里只检查同一周内的关系，没有预测下周市场。</p>
 <a class="external" href="#methods">市场数据与计算方法 ${icon('arrow-right',14)}</a></details></section></div>`
}
export function exportColumns(data){
 return ['全榜名次','总分','过去表现分','风险控制分','未来投资价值分','交易便利性分',...data.policy.labels.map(s=>s+'分'),'有效权重%','同组名次','同组样本','改权重最好名次','改权重最差名次','旧规则名次','去掉品种项名次','区间一回报%','区间一利息%','区间二回报%','区间二利息%','调整后回报与波动之比','试算周数','买入次数','超过利息次数','超过比较产品次数','比较产品试算次数','最差5%日损失均值%','最差10%回撤均值%','最佳相对周改收利息后的差额%','两个区间均落后且多数未跑赢利息','规则版本']
}
export function exportValues(y,data){
 return [y.rank,y.score,...(y.dimensions?.map(v=>v.score)||Array(4).fill(null)),...(y.parts||Array(data.policy.labels.length).fill(null)),y.support,y.peerRank,y.peers,y.minRank,y.maxRank,y.oldRank,y.replayRank,...(y.intervals?.flatMap(a=>[a.return,a.cash])||Array(4).fill(null)),y.adjusted,y.roll,y.trials,y.wins,y.beats,y.benchTrials,y.tail,y.cdar,y.exBest,y.lagging==null?'':y.lagging?'是':'否',data.version]
}
