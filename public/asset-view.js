import {fmt,esc,pct,prices,short,CUR,TERM,metric,tag,external,dateNum,minus,lookup,day,positive} from './base.js'
import {simpleBasis,table,labels} from './rating.js'

const groups=[[0,1],[2,3],[4],[5]]
const names=['过去表现','风险控制','未来投资价值','交易便利性']
const refs={
 shares:'https://www.investor.gov/introduction-investing/investing-basics/glossary/bankruptcy-public-company',
 funds:'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-24',
 coin:'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/crypto-asset-custody-basics-retail-investors-investor-bulletin-0',
 bonds:'https://syndication.finra.org/content/duration-what-interest-rate-hike-could-do-your-bond-portfolio',
 futures:'https://www.finra.org/sites/default/files/NoticeDocument/p122289.pdf#page=3',
 realty:'https://www.investor.gov/introduction-investing/investing-basics/investment-products/real-estate-investment-trusts-reits',
 fx:'https://www.investor.gov/introduction-investing/investing-basics/investment-products/international-investing'
}
const numeric=Number.isFinite
export function dimensions(y,weights){
 if(y?.dimensions)return y.dimensions
 return groups.map((ids,i)=>{
  const weight=ids.reduce((s,k)=>s+weights[k],0)
  const avg=values=>ids.reduce((s,k)=>s+weights[k]*values[k],0)/weight
  return {name:names[i],weight,score:y?.parts?avg(y.parts):null,support:y?.coverage?avg(y.coverage):0}
 })
}
export function fourScores(rows,focus=null){
 const select=focus!=null
 return `<div class="fourScores" role="group" aria-label="四项评分，满分各 100 分">${rows.map((v,i)=>{
  const element=select?'button':'div'
  const hint=!numeric(v.score)?'资料不足':v.support===0?'缺资料 · 暂用中间分':v.support<100?'资料覆盖 '+pct(v.support,0,false):v.note||''
  return `<${element} class="axisCell" ${select?`type="button" data-do="axis" data-value="${i}" aria-pressed="${i===focus}" aria-controls="axisReader"`:''}>
  <span>${esc(v.name)}</span><strong>${fmt(v.score,1)}<small> / 100</small></strong>
  <span class="bar"><i style="width:${v.score||0}%"></i></span>
  <small>${esc(hint||'占总分 '+v.weight+'%')}</small></${element}>`
 }).join('')}</div>`
}
// Last 12 calendar-month anniversaries. No carrying an old price through a long suspension.
export function monthlyRecord(d,asOf){
 const anchor=dateNum(asOf),values=[],rows=[]
 for(let n=12;n>=0;n--){
  const t=minus(anchor,n),i=lookup(d,t)
  values.push(d.dates[i]<=t&&t-d.dates[i]<=7&&d.values[i]>0?i:null)
 }
 for(let i=1;i<values.length;i++){
  const a=values[i-1],b=values[i]
  if(a==null||b==null||a>=b)continue
  rows.push({start:d.dates[a],end:d.dates[b],ret:d.values[b]/d.values[a]-1})
 }
 const changes=rows.map(r=>r.ret)
 return {rows,n:changes.length,red:changes.filter(a=>a<0).length,worst:changes.length?Math.min(...changes):null}
}
function riskEvidence(x,d,c,y,m){
 const b=d.basis||{},co=b.company||{},fund=d.fund,observed=[]
 const nonBank=!x.fund&&x.market!=='CR'&&x.sector!=='金融'
 if(numeric(co.shares)&&co.shares>-100){
  const change=100*(1/(1+co.shares/100)-1)
  observed.push(`过去一年流通在外的股份数量变化 ${pct(co.shares)}。假设总利润为正且保持不变，按年初和年末股数平分，每股对应的利润会变化 ${pct(change)}。`)
 }
 if(nonBank&&co.cover>0)observed.push(`按最近的利息保障倍数，每支付 1 元利息，对应 ${fmt(co.cover)} 元息税前利润。若这项利润少两成，就剩 ${fmt(.8*co.cover)} 元。`)
 if(fund){
  if(fund.asOf&&fund.holdings?.length&&numeric(fund.coverage))observed.push(`持仓记录截至 ${esc(fund.asOf)}，能看到的持仓占 ${pct(fund.coverage,1,false)}。${fund.scope==='top25'?'公开摘要只列前 25 项，可能漏掉与其他基金重复的投资。':''}`)
  if(numeric(x.fee)&&!['CORN','WEAT'].includes(x.symbol))observed.push(`平均持有 ${prices(10000,c,0)} 一年，按年费率 ${pct(x.fee,3,false)} 约付 ${prices(100*x.fee,c)}。历史净值已经扣过这项费用。`)
 }
 if(x.market==='CR'&&numeric(x.weekend))observed.push(`最近 90 天，周末一天的典型成交额是工作日的 ${fmt(x.weekend)} 倍，只反映这一家交易平台。`)
 const peak=d.dates.indexOf(dateNum(y.peak)),trough=d.dates.indexOf(dateNum(y.trough))
 if(x.ccy!==c&&peak>=0&&trough>peak&&d.adjusted?.[peak]>0&&d.adjusted?.[trough]>0){
  const local=d.adjusted[trough]/d.adjusted[peak],total=d.values[trough]/d.values[peak]
  observed.push(`${y.peak} 到 ${y.trough}，按${CUR[x.ccy]}算回报 ${pct(100*(local-1))}，期间${CUR[x.ccy]}兑${CUR[c]}变动 ${pct(100*(total/local-1))}。两项连乘后，换回${CUR[c]}的回报为 ${pct(100*(total-1))}。`)
 }
 const rows=m.rows.map(r=>[day(r.start),day(r.end),pct(r.ret*100),prices(r.ret*10000,c)])
 return `<details><summary>近一年逐月损益和持有风险记录</summary>
 ${observed.map(t=>'<p>'+t+'</p>').join('')}
 <div class="links">${external(co.url,co.asOf+' 公司数据')}${external(fund?.url,'持仓来源')}${external(fund?.feeUrl,'费用来源')}</div>
 <p>每一行都假设在起点投入 ${prices(10000,c,0)}，只算到下一次观察日。亏损次数只反映这一年。按榜单日期逐月往前取同一天，休市最多回看 7 天，缺少收盘记录的月份跳过。</p>
 ${rows.length?table(['起点','终点','含分红回报','这段时间的盈亏'],rows):'<p>没有完整的月度记录。</p>'}</details>`
}
function structure(x,d,c){
 const b=d.basis||{},rows=b.rows||[],by=label=>rows.find(v=>v.label===label&&numeric(v.value)),money=k=>prices(k,c)
 const stake=by('总资产中属于股东的比例'),concentration=by('十大持仓占比')
 const info=b.company||{},special=x.symbol==='0823.HK'||x.group==='reit'
 const stock=x.market!=='CR'&&!x.fund
 let title,loss,watch,ref,source,limit
 if(x.market==='CR'){
  title='保管和取款'
  const thin=by('交易最冷清时的成交额占平常的比例')
  loss=`交易平台暂停提币时，钱可能一时取不出。自己保管时，丢了密钥可能再也拿不回。${thin?'过去一年最冷清的一成日子，日均成交额只有平时的 '+pct(thin.value,1,false)+'。':''}`
  watch='看平台的充提公告、资产存放方式和备用取回办法。'
  ref=refs.coin;source=d.source.url;limit='只跟踪现货成交，未核实个人账户或托管方的偿付能力。'
 }else if(x.category==='债券'){
  title='利率和还款'
  loss=`买到的是基金份额。借款人还不上钱，基金也会受损。${x.duration?'如果市场利率从 3% 升到 4%，按约 '+fmt(x.duration,2)+' 年的久期估算，1 万'+CUR[c]+'约少 '+money(100*x.duration)+'。':''}`
  watch='看基金公布的久期、信用评级和逾期情况。'
  ref=refs.bonds;source=b.product?.url||d.fund?.url;limit='久期取近似值，未逐笔核实发行人还款情况。'
 }else if(x.category==='商品'){
  const metal=['GLD','IAU','SLV','PPLT','PALL'].includes(x.symbol)
  title=metal?'持有和保管成本':'更换期货合约'
  loss=metal?'买入的是产品份额。即使金属价格不动，保管和管理开支也会消耗一部分资产。':'基金需要用下一期合约替换快到期的合约。远期价格较高且持续向现货回落时，即使现货价没跌，持仓也可能亏钱。'
  watch=metal?'看每份对应的金属数量和托管报告。':'看前后两期合约的价差和更换日期。'
  ref=metal?d.fund?.feeUrl:refs.futures;source=d.fund?.url;limit=metal?'未核验实物存放和个人赎回条件。':'未逐笔重建期货持仓和更换合约的成本。'
 }else if(!stock){
  title='持仓集中程度'
  loss=concentration?`前十项占 ${pct(concentration.value,1,false)}。如果它们一起跌 20%，其余不动，1 万${CUR[c]}约少 ${money(concentration.value*20)}。`:'基金间接持有多项投资。如果它们集中在同一个行业，遇到坏消息时仍可能一起跌。'
  watch='看前十项占比和最大几项持仓的变化。'
  ref=refs.funds;source=concentration?.url||d.fund?.url;limit='只采用已经披露的持仓，最新调仓可能还没公布。'
 }else if(special){
  title='租金和还债'
  loss=`租金减少或续借变贵，留给持有人的钱就会减少。${stake?'最近报表里，每 100 元资产有 '+fmt(stake.value)+' 元属于持有人。':''}`
  watch='看空置率、借款到期时间和每份派息。'
  ref=refs.realty;source=stake?.url||info.url;limit='未核实单项物业的抵押和租约。'
 }else{
  title='股东能分到的钱'
  const cash=by('每百元市值对应的剩余现金')
  loss=`公司清算时先还债，股东最后分剩下的钱。${stake?'按最近报表，每 100 元账面资产中，股东权益为 '+fmt(stake.value)+' 元。账面价值和清算价可能相差很大。':cash?'按现价每 100 元股票折算，过去一年经营现金扣掉设备等开支后为 '+fmt(cash.value)+' 元。':'如果资产不够还债，股东可能拿不到钱。'}`
  watch=x.sector==='金融'?'看坏账、资本是否够用，以及分红有无变动。':'留意现金流、到期债务和新发股票数量。'
  ref=refs.shares;source=stake?.url||info.url||d.fact?.source;limit='未逐条核查公司合同、债务清偿顺序和境外股东权利。'
 }
 return {title,loss,watch,ref,source,limit}
}
export function riskAnalysis(x,d,data,t){
 const c=data.currency,y=x.stats[t],env=data.policy.environment,ex=d.exposures
 const m=monthlyRecord(d,data.asOf),s=structure(x,d,c),stake=prices(10000,c,0)
 const confirmed=ex?.available&&ex.impact.every(numeric),worst=confirmed?ex.impact.indexOf(Math.min(...ex.impact)):-1
 const change=confirmed?ex.impact[worst]:0,shock=confirmed?env.shocks[worst]:null
 const shockSize=confirmed?([0,3].includes(worst)?pct(Math.abs(Math.expm1(-shock.sd/100))*100,2,false):fmt(shock.sd,3)+' 个百分点'):''
 const shockName=worst===3?'高息债基金相对美国国债基金下跌':esc(shock?.name)
 const risk=`${esc(x.risk)}${confirmed&&change<0?` 四种变化里，${shockName} ${shockSize} 的影响最大。按过去的关系估计，投入 ${stake}，一周的回报比平常少约 ${prices(-change*100,c)}。`:''}`
 const fx=x.ccy!==c
 const exit=x.market==='CR'?'交易变少时，按屏幕价格卖出全部持仓可能更难。':x.fund?'大家急着卖出时，成交价可能低于每份资产的价值。':'遇到停牌，可能要等复牌才能在原市场卖出。'
 const queue=x.market==='CR'?'订单和提币状态':x.fund?'成交价与基金净值的差距、清盘公告':'券商的交易限制和交易所的停复牌公告'
 return `<div class="riskSynopsis">
 <div class="between"><h3>主要风险</h3>${tag(TERM[t][3]+' · 每笔 '+stake)}</div>
 <p>${risk}</p>
 <div class="lossGrid">
 <div><small>从高点到低点</small><b>少了 ${prices(y.dd*100,c)}</b><span>${y.recover?'用了 '+(dateNum(y.recover)-dateNum(y.peak))+' 天回到高点':'距当时的高点还差 '+pct(y.gap,2,false)}</span></div>
 <div><small>跌得最重的 5% 交易日</small><b>日均少 ${prices(y.tail*100,c)}</b><span>按 ${y.n} 次收盘涨跌计算</span></div>
 <div><small>近一年亏钱的月份</small><b>${m.red} / ${m.n} 个月</b><span>${m.n&&m.worst<0?'最差一个月 '+pct(100*m.worst):m.n?'各月都没亏钱':'月度记录不足'}</span></div>
 </div>
 <div class="riskRoute"><b>${esc(s.title)}</b><p>${esc(s.loss)} <span>${esc(s.watch)}</span></p></div>
 <div class="riskRoute"><b>卖出和收款</b><p>${exit}${fx?`如果${CUR[x.ccy]}兑${CUR[c]}贬值 10%，当地价格不动，换回后仍会少 ${prices(1000,c)}。`:''} <span>留意${queue}。</span></p></div>
 ${riskEvidence(x,d,c,y,m)}
 <details><summary>风险分的依据和未核实的部分</summary>
 <p>风险控制分越高，说明过去相对抗跌，或对市场冲击没那么敏感。下跌表现 ${fmt(y.parts[2],1)} 分，市场压力 ${fmt(y.parts[3],1)} 分。${confirmed?'用较早的数据估算，再用最近 26 周核对。市场情景一次只改变一个条件。':'市场关系不够稳定，这一项暂按 50 分。'}</p>
 <p>上面的结构和交易风险单独说明，没有把无法核实的事件换算成发生概率。${esc(s.limit)}${fx?'汇率试算只看交易货币，未拆开底层资产的对冲。':''}税费、转户和资金到账时间取决于个人账户。</p>
 <div class="links">${external(d.source.url,'历史行情')}${external(s.source,'资产资料')}${s.ref!==s.source?external(s.ref,'持有风险说明'):''}${fx?external(refs.fx,'汇率与跨境投资'):''}</div></details></div>`
}
export function hurdle(x,d,data,t){
 const rate=data.method.rates,years={short:1/12,mid:1,long:3}[t]
 if(!numeric(rate?.pct)||rate.pct<=-100)return null
 const b=d.basis,record=x.fund?b?.product:b?.company
 const payout=record?.distribution
 const used=t!=='short'&&numeric(payout)&&payout>=0
 const cash=(1+rate.pct/100)**years-1,income=used?payout*years/100:0
 const move=cash-income,target=x.price*(1+move)
 return {cash,years,used,income,move,target,payout,url:record?.url}
}
function forward(x,d,data,t){
 const a=hurdle(x,d,data,t),rate=data.method.rates,c=data.currency
 const scope={short:'一个月',mid:'一年',long:'三年'}[t]
 const text={股票:'利润、现金流和买入价格',债券:'派息、利率和持有成本',股票基金:'持仓估值、集中程度和费用',房地产:'派息和负债或费用',商品:'持有成本和分散风险的效果',加密资产:'市场下跌和交易冷清时的表现'}
 const extra=(x.category==='加密资产'||x.category==='商品')?'这类投资缺少稳定的现金流，分数不能说明价格便宜。':''
 const co=d.basis?.company,pe=co?.forwardPE
 const earnings=pe>0&&!x.fund&&x.symbol!=='0823.HK'&&x.group!=='reit'?`<div class="riskRoute"><b>盈利预期</b><p>按当前价格，每 100 元股票${numeric(co.ep)?'过去一年对应 '+fmt(co.ep)+' 元利润，':''}按市场预估对应 <b>${fmt(100/pe)} 元</b>。如果利润比预估低两成，就只有 ${fmt(80/pe)} 元。公司赚到的钱不一定分给股东。</p></div>
 <p class="hint">用预期市盈率 ${fmt(pe)} 倍的倒数换算。预估可能修订，和财报的计算方式也可能不同。此处只用来试算，不计入评分。${external(co.url,co.asOf+' 预估来源')}</p>`:''
 return `<h3>按当前价格买入</h3><p>这项分数比较${x.symbol==='0823.HK'?text['房地产']:text[x.category]}。${esc(simpleBasis(d))}${extra}</p>
 ${earnings}
 ${a?`<div class="callout"><b>按${scope}估算</b>　如果${CUR[c]}的参考利率保持在 ${pct(rate.pct,2,false)}，${a.used?'每年仍按过去一年每份的金额派息，':'不计派息，'}汇率不动，${scope}后价格要到 <b>${prices(a.target,c)}</b>（${pct(100*a.move)}），才赶得上同期利息。</div>
 <div class="metrics">${metric('现在的价格',prices(x.price,c))}${metric('同期参考利息',pct(100*a.cash,2,false),'按年复利换算')}${metric('假设期间收到的派息',prices(x.price*a.income,c),'每份，不再投入')}</div>
 ${a.used&&a.income>0?`<p>如果每次派息都少两成，追平利息的价格就要提高到 <b>${prices(a.target+.2*x.price*a.income,c)}</b>（${pct(100*(a.move+.2*a.income))}）。</p>`:''}
 <p class="hint">这里只算追平利息需要的价格，未预测未来价格。${a.used?'派息可能改变，也可能包含退还的本金。':t==='short'?'一个月内不一定遇到派息日。':'未采用派息假设。'}参考利率取 ${ymdSafe(rate.last)} 公布的数值，实际存款利息和税费会影响结果。${external(rate.url,'利率来源')} ${a.used?external(a.url,'派息来源'):''}</p>`:''}
 <p class="hint">需要留意　${esc(x.risk)}</p>`
}
const ymdSafe=s=>esc(s||'最近一次')
export function axisContent(x,d,data,t,i){
 const y=x.stats[t],w=data.terms[t][2],parts=dimensions(y,w),a=parts[i],c=data.currency
 if(!y.rank)return `<p>${esc(y.issue||x.issue||'本期没有足够资料。')}</p>`
 const f=labels(data,x)
 let html
 if(i===1)html=riskAnalysis(x,d,data,t)
 else if(i===0){
  const delta=y.ret*100
  html=`<h3>从不同日期开始持有</h3><p>${TERM[t][2]}，${prices(10000,c)} 变成了 <b>${prices(10000+delta,c)}</b>。再试着每周买一次，每次持有 ${y.roll} 周。${y.trials} 次里有 ${y.wins} 次超过同期利息。${y.benchReady?`与 ${esc(x.bench)} 相比，${y.benchTrials} 次里有 ${y.beats} 次回报更高。`:''}</p>
  <div class="metrics">${metric(TERM[t][2]+'回报',pct(y.ret),'含分红再投入',positive(y.ret))}${metric('年化波动',pct(y.vol,2,false),TERM[t][3]+'的记录')}${metric('比同期利息高出',pct(y.cashLead),'按 '+y.weeklyCount+' 周计算',positive(y.cashLead))}</div>
  <p class="hint">${t==='mid'?'中期的两段涨幅评分跳过最近一个月，近一年回报则算到最近收盘。':''}每周买入的持有期互相重叠，不能当成多次独立投资。</p>`
 }else if(i===2)html=forward(x,d,data,t)
 else{
  const ex=d.exposures,minimum=Math.max(x.lot*x.price,x.minUSD*(data.method.fx[c]?.value||1))
  html=`<h3>买入门槛和日常成交</h3><p>${esc(x.exchange)} 用${CUR[x.ccy]}报价。按最近收盘价，${x.lot?'最少买 '+x.lot.toLocaleString('en-US',{maximumFractionDigits:9})+' 个单位'+(x.minUSD?'，同时要达到 '+prices(x.minUSD)+' 的最低金额':'')+'，合计约 '+prices(minimum,c)+'。':'最小交易单位暂未核实。'}${a.support?'分数越高，通常成交额越大，单位成交额对应的涨跌越小。':'有效成交记录不足，暂用 50 分。'}</p>
  <div class="metrics">${metric('一天的典型成交额',numeric(ex.dollars)?short(ex.dollars)+' 美元':'—','最近 60 个交易日的中位数')}${metric('有效交易日',ex.days+' 天','至少需要 48 天')}${metric('交易单位',x.lot?String(x.lot):'未核实',x.ccy+' 报价')}</div>
  <p class="hint">临时停牌、买卖差价和券商限制仍会影响成交。${external(d.source.url,'行情来源')} ${external(d.source.lotUrl||d.source.lotURL,'交易规则')}</p>`
 }
 const formula=groups[i].map(k=>f[k]+' '+fmt(y.parts[k],1)+' × '+w[k]).join(' ＋ ')
 return `${html}<div class="axisFoot">${groups[i].length>1?'（'+formula+'）÷ '+a.weight+' ≈ ':''}${esc(a.name)} ${fmt(a.score,1)} 分　·　占综合分 ${a.weight}%　·　计入 ${fmt(a.score*a.weight/100,2)} 分${a.support<100?'　·　资料覆盖 '+pct(a.support,1,false)+'，其余按 50 分':''}</div>`
}
