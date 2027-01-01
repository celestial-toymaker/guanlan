import {fmt,prices,signed,pct,esc,TERM,CUR,tag,btn,metric,seg,csvFile,positive} from './base.js'
import {table} from './rating.js'
import {netStudy,netMethods} from './net-study.js'
const methods=['新规则前十 · 可回看部分','旧规则前十','所有参评资产平分','全球股票基金 VT','新规则前十 · 更看重少跌']
const showmonths=p=>p>=12?p/12+' 年':p+' 个月'
const bounds=v=>v.map(x=>signed(x,2)).join(' 到 ')+' 个百分点'
const average=(rows,f)=>rows.reduce((s,r)=>s+f(r),0)/rows.length
export function regimes(rows){
 return [['全球股票上涨',1],['全球股票下跌',-1],['全球股票持平',0]].map(([label,d])=>{
  const group=rows.filter(r=>Math.sign(r.returns[3])===d)
  if(!group.length)return null
  return {label,d,n:group.length,av:[0,1,2,3].map(i=>average(group,r=>r.returns[i])),better:group.filter(r=>r.returns[0]>r.returns[3]).length}
 }).filter(Boolean)
}
function conditions(a,c){
 const q=a.points,series=regimes(q)
 const diff=q.map(p=>p.returns[0]-p.returns[1])
 const top=Math.max(.001,...diff.map(Math.abs))
 const usable=series.filter(s=>s.d!==0&&s.n>=3)
 const explain=usable.map(v=>`${v.label}的 ${v.n} 期里，新前十名的平均回报比全球股票基金${v.av[0]>=v.av[3]?'高':'低'} ${fmt(Math.abs(v.av[0]-v.av[3]))} 个百分点。`).join('')
 return `<h3 class="blockHead">股市上涨和下跌时的表现</h3>
 <p>${explain||'各类行情的次数太少，暂时只能逐期看。'}</p>
 ${table(['按 VT 涨跌分组','期数','新前十','旧前十','全榜平分','全球股票 VT','新前十超过 VT'],series.map(v=>[v.label,v.n,...v.av.map(n=>pct(n)),v.better+' / '+v.n]))}
 <p class="hint">用${CUR[c]}计价，按持有期结束后才知道的 VT 涨跌分组，表内是扣费前的平均回报。少于 3 期的组只列数字。这种分类只用来回看，选入名单时看不到。</p>
 ${q.length>1?`<div class="returnCompare"><div class="between"><b>每期回报比旧规则多或少</b><small>单位为百分点</small></div>
 <div class="pairedBars" role="img" aria-label="每期新旧回报差，向上为较高，向下为较低">${diff.map((v,i)=>`<div title="${q[i].until} · ${signed(v)} 个百分点"><i class="${v<0?'lag':''}" style="height:${50*Math.abs(v)/top}%"></i></div>`).join('')}</div>
 <div class="between"><small>${q[0].signal}</small><small>${q.at(-1).until}</small></div>
 <p class="hint">向上蓝条表示新规则回报高，向下灰条表示旧规则回报高。最大差距为 ${fmt(top)} 个百分点。</p></div>`:''}`
}
export function studyHTML(data,period,st){
 const a=data.study.find(x=>x.period===period)||data.study[0]
 if(!a)return '<h2>历史检验</h2><p>现有记录不足以完成检验。</p>'
 if(st?.account)return `<div class="between"><h2>历史检验 · 税后到手金额</h2>${seg(data.study.map(x=>[x.period,showmonths(x.period)]),a.period,'study','每次持有时间','periods')}</div>
 <div id="personalStudy" aria-live="polite"><p>正在用当时的买入名单，逐笔结算税费…</p></div>`
 const q=a.points,n=q.length,c=data.currency
 const money=x=>fmt(Math.abs(x)*100,2)+' '+CUR[c]
 const change=a.net[0]-a.net[1],loss=a.meanDD[0]-a.meanDD[1]
 const v=money(change)
 const x=a.filing
 const lead=a.avg[0]-a.avg[2],sp=a.buckets[0]-a.buckets.at(-1)
 const small=n<12
 return `<div class="between"><h2>拿过去的行情检验排名</h2>${seg(data.study.map(x=>[x.period,showmonths(x.period)]),a.period,'study','每次持有时间','periods')}</div>
 <p>每次拿 1 万${CUR[c]}，按当时的${TERM[a.term][0]}榜单，平分给前十名。持有 ${showmonths(a.period)}后全部卖出。${q[0].signal} 到 ${q.at(-1).until}，共算了 ${n} 次。${n<a.expected?'另有 '+(a.expected-n)+' 次资料不全，已跳过。':''}</p>
 <div class="callout ${small?'warn':''}">扣掉假设的买卖费用后，和旧规则比，新规则每次结束平均${change>=0?'多':'少'}了 ${v}。持有期间从高点跌下来的最大幅度，平均${loss<0?'小':'大'}了 ${fmt(Math.abs(loss))} 个百分点。${n<3?'只有 '+n+' 次，不能据此判断哪套更好。':small?'能比较的次数少，换一段行情结果可能就变了。':''}</div>
 <div class="metrics">
 ${metric('新规则平均回报',pct(a.avg[0]),'扣费后 '+pct(a.net[0]),positive(a.avg[0]))}
 ${metric('旧规则平均回报',pct(a.avg[1]),'扣费后 '+pct(a.net[1]))}
 ${metric('新规则回报更高',a.beats+' / '+n+' 次','和旧规则比较')}
 ${metric('新规则跌得更少',a.lowerDD+' / '+n+' 次','比较每次最大跌幅')}</div>
 <p>早期缺少完整的公司和基金资料。这里把“品种特点”统一按 50 分算。今天的完整榜单还会使用该项，下面的成绩只涵盖能查回当时数据的部分。</p>
 ${table(['同一批日期','平均回报','扣费后回报','平均最大跌幅','最深一次跌幅'],methods.map((v,i)=>[v,pct(a.avg[i]),pct(a.net[i]),pct(-a.meanDD[i]),pct(-a.worstDD[i])]).concat([['只按同期利息算',pct(a.cash),'—','—','—']]))}
 <p class="hint">每次买入和卖出各收成交额的 ${fmt(a.cost)}%。每列都是持有 ${showmonths(a.period)}的结果，按各次的平均值列出。长期结果没有折算成年收益。表里的前十名平均分配，个人组合还会避开重复持仓、按亏损限额减少投入。</p>
 ${conditions(a,c)}
 <h3 class="blockHead">把所有资产按分数分成五组</h3>
 <p>分数最高的一组平均回报 ${pct(a.buckets[0])}，分数最低的一组 ${pct(a.buckets.at(-1))}。${sp<0?'这段记录里，低分组的回报反而更高。':'这段记录里，高分组回报高出 '+fmt(sp)+' 个百分点。'}${lead<0?'只拿前十名也落后于全榜平分。':''}综合分还看跌幅、成交和资金安全，单靠它很难排出未来谁涨得最多。</p>
 <div class="quintiles">${a.buckets.map((v,i)=>`<div><small>${['最高分组','第二组','第三组','第四组','最低分组'][i]}</small><b class="${positive(v)}">${pct(v)}</b></div>`).join('')}</div>
 <details><summary>样本多少、结果的波动和名次变化</summary>
 <p>拿今天还在交易的资产回看，缺少已退市和清盘的产品，容易高估表现。价格、汇率和利率资料也可能在事后修订。同一持有期内的各次试算互不重叠。不同持有期之间会用到相同日期，不能把次数加在一起。</p>
 <p>只用日期不晚于选出日的记录打分。逐项等到下一次实际收盘再买，买进前不计利息，休市时估值沿用前收盘。每次从头买入，单边交易费假定 0.10%，扣费后倍数 = 原倍数 × 0.999 ÷ 1.001。未扣税款、额外汇兑费用和买卖差价。跌幅按扣费前路径计算。</p>
 <p>平均每期，新排名和随后回报的排序相关系数为 ${fmt(a.rankIC,4)}，旧规则为 ${fmt(a.oldIC,4)}。接近 0，说明分数排序和后来的涨跌排序整体联系弱。新旧回报差的中位数为 ${signed(a.spreadMedian)} 个百分点。</p>
 <p>${a.interval?'把新旧规则同一期的差额成对保留，连续抽取平均 3 期的片段，循环衔接，共重排 4,096 次。平均回报差的中间 95% 范围为 '+bounds(a.interval)+'，平均最大跌幅差为 '+bounds(a.ddInterval)+'。跌幅差为负表示新规则跌得少。'+(a.interval[0]<=0&&a.interval[1]>=0?'回报差包含零，现有记录不足以说明新规则会多赚钱。':'')+'这是对现有样本变化的估计，不能当作未来回报范围。':'少于 12 次，暂不估算重抽样区间。'}</p>
 <p>把涨幅和起伏的 5 分移给下跌时的表现，前十名平均仍有 ${fmt(a.keep,1)} 项相同。${a.change==null?'只有一期，无法比较名单变动。':'相邻两期平均更换 '+pct(a.change,1,false)+' 的名字。这个比例只看名单，真实交易量还会受价格变化影响。'}</p>
 </details>
 ${x?.n?`<details><summary>单独检验当时已披露的美国年报</summary>
 <p>在有可比记录的美国非金融公司中，每次平均有 ${fmt(x.assets,1)} 家。只在这批公司中挑十家，分别试算加入年报前后的表现。共 ${x.n} 期，加入这三项财报指标之前平均回报 ${pct(x.base)}，加入后为 ${pct(x.new)}，每期平均换掉 ${fmt(x.changed,1)} 家。</p>
 <p>只采用选出日之前已经提交给美国 SEC 的年报。在同一份文件里取本期及上期总资产、本期营业利润和股东权益。比较赚钱能力、负债压力和扩张速度，按品种分的 20%、10%、10% 计算，其余仍用 50 分。每个行业至少 5 家。两边选股范围和持有期完全相同。这里只检验了能从原始披露复核的三项，无法代表所有市场和全部财务指标。</p>
 ${table(['选出日','最晚公开日','公司数','加入前','加入后','换掉几家'],q.filter(r=>r.filing).map(r=>[r.signal,r.filing.latest,r.filing.n,pct(r.filing.base),pct(r.filing.new),r.filing.changed]))}</details>`:''}
 <details><summary>每期结果与买入名单</summary>${table(['选出日期','期末','样本','新前十','旧前十','全榜平分','VT','最大跌幅','新前十名单'],q.map(r=>[r.signal,r.until,r.n,...r.returns.slice(0,4).map(v=>pct(v)),pct(-r.down),r.picks.join(' · ')]))}</details>
 <div class="links">${btn('studyCSV','导出每期结果与名单','file-down','ghost')}<span class="hint">包含年报文件编号和改权重后的结果</span></div>`
}
export function exportStudy(data,period){
 const s=data.study.find(x=>x.period===period)||data.study[0]
 if(!s)return
 csvFile('观澜-历史检验-'+s.period+'月-'+data.currency+'-'+data.asOf,[
 ['选出日期','截止日','本币','持有月数','比较项数',...['回报%','扣费后%','最大跌幅%'].flatMap(h=>methods.map(v=>v+h)),'利息%','新排名相关系数','旧排名相关系数','更换名单%','改权重保留项数','最高分组%','第二组%','第三组%','第四组%','最低分组%','新前十','旧前十','年报可比数','最晚披露','加入年报前%','加入后%','加入前年报子样本名单','加入后名单','加入后年报编号','规则版本'],
 ...s.points.map(v=>[v.signal,v.until,data.currency,s.period,v.n,...v.returns,...v.net,...v.losses,v.cash,v.rankIC,v.oldIC,v.turnover,v.keep,...v.buckets,v.picks.join(' '),v.oldPicks.join(' '),v.filing?.n,v.filing?.latest,v.filing?.base,v.filing?.new,v.filing?.other.join(' '),v.filing?.codes.join(' '),v.filing?.source.join(' '),data.version])
 ])
}

// Cache only in the current browser session. A change of currency, rate,
// balance or snapshot makes a new account object and invalidates the result.
const privateResults=new WeakMap()
let job
export function renderStudy(st,period){
 if(typeof document==='undefined')return
 const node=document.getElementById('study')
 job?.terminate();job=null
 if(!node||!st.account)return
 const study=st.data.study.find(s=>s.period===period)||st.data.study[0]
 if(!study)return
 const a=st.account
 let store=privateResults.get(a)
 if(!store){store=new Map();privateResults.set(a,store)}
 const done=result=>{
  if(!node.isConnected||st.account!==a)return
  const el=document.getElementById('personalStudy')
  if(!el)return
  if(result.error){el.innerHTML=`<p class="callout warn">${esc(result.error)}</p>`;return}
  store.set(study.period,result)
  el.innerHTML=studyResult(result)
 }
 if(store.has(study.period))return done(store.get(study.period))
 const args=[a,st.by,study]
 const fallback=()=>{try{done(netStudy(...args))}catch(err){done({error:err.message})}}
 try{
  job=new Worker(new URL('./net-study-worker.js',import.meta.url),{type:'module'})
  job.onmessage=({data})=>{job.terminate();job=null;done(data)}
  job.onerror=()=>{job?.terminate();job=null;fallback()}
  job.postMessage(args)
 }catch{job?.terminate();job=null;fallback()}
}
function studyResult(z){
 const {n,points,stats,spread,amount,currency:c,beats}=z
 const m=v=>prices(v,c)
 const regimes=[['上涨',1],['下跌',-1],['持平',0]].map(([name,sign])=>{
  const rows=points.filter(p=>Math.sign(p.market)===sign&&[0,1,2,3].every(i=>Number.isFinite(p.methods[i]?.ret)))
  return rows.length?[name,rows.length,...[0,1,2,3].map(i=>pct(average(rows,r=>r.methods[i].ret)))]:null
 }).filter(Boolean)
 return `<p>从 ${points[0].from} 到 ${points.at(-1).to}，每次各拿 ${m(amount)}，按当时的名单买入，持有 ${showmonths(z.period)}后卖出。</p>
 <div class="callout">${n?`能同时试算的 ${n} 期里，新规则前十名有 ${beats} 期的税后回报更高，平均每期比旧规则${spread>=0?'多':'少'}收回 ${m(Math.abs(spread))}。`:'资料或本金不足，无法比较新旧规则。'}${n<12?'可比期数少，换段时间结果可能很不同。':''}</div>
 <div class="metrics">${stats.slice(0,2).map(v=>metric(v.name,pct(v.ret),'税后平均回报',positive(v.ret))).join('')}${stats.slice(0,2).map(v=>metric(v.name+'平均最大跌幅',pct(v.dd),'每周按卖出后余额计算')).join('')}</div>
 ${table(['同额起步','税后平均回报','平均过程费用','平均税款','平均投入比例','期数'],stats.map(v=>[v.name,pct(v.ret),m(v.costs),m(v.tax),v.ratio==null?'—':pct(100*v.ratio,1,false),v.n]).concat(z.interest==null?[]:[['同期税后利息',pct(z.interest),'—','—','—',points.length]]))}
 <p class="hint">先把钱平分给当时选出的资产，按下一次实际收盘买入。买不起整手或缺税率的部分留现金，不补选、不计息。投入比例低时，主要持有的是现金。整组都买不了时跳过这一期。每组按整个账户扣费用和税，每期独立使用你填写的剩余额度。用当前条件回看，不能直接作为当年的报税记录。</p>
 <details><summary>涨跌行情与每期实际买入的名单</summary>
 ${table(['市场走势 · VT','共同期数','新前十','旧前十','全榜平分','VT 税后'],regimes)}
 <p class="hint">按市场涨跌分组，列出四种方法在相同日期的税后平均回报。各期选股只使用当时可见的资料。早年拿不到的公司资料统一按中间分计算。</p>
 ${table(['选出日','卖出日','新前十','旧前十','新规则实际买入','保留现金的原因'],points.map(r=>{
  const v=r.methods[0],missing=v?.skipped||[]
  return [r.from,r.to,pct(v?.ret),pct(r.methods[1]?.ret),v?.names?.join(' · ')||'—',esc(v?.error||[...new Set(missing.map(q=>q.reason))].join('、')||'—')]
 }))}</details>
 <div class="links">${btn('studyCSV','导出每期税费和名单','file-down','ghost')}</div>`
}
export function exportPersonalStudy(st,period){
 const z=privateResults.get(st.account)?.get(period)
 if(!z)return
 csvFile('观澜-税后检验-'+period+'月-'+st.cur+'-'+st.data.asOf,[
 ['选出日','期末','币种','持有月数','分组','起始本金','投入比例%','扣费前盈亏','过程费用','税款','可取金额','税后净盈亏','税后回报%','每周最大跌幅%','买入的资产','未买入及原因','无法试算原因','同期税后利息%','年报编号','规则版本'],
 ...z.points.flatMap(r=>r.methods.map((v,i)=>[r.from,r.to,st.cur,z.period,netMethods[i],z.amount,v?.ratio==null?'':100*v.ratio,
  v?.gross,v?.costs,v?.tax,v?.balance,v?.profit,v?.ret,v?.dd,v?.names?.join(' '),v?.skipped?.map(p=>p.s+' '+p.reason).join(' / '),
  v?v.error:'没有同期记录',r.interest,i===11?r.filing?.join(' '):'',st.data.version]))
 ])
}
