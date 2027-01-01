import {$,fmt,esc,prices,pct,signed,external,tag,kv,metric,seg,opt,btn,icon,logo,toast,csvFile} from './base.js'
import {openListed,optionModes,modeLink,handleListed} from './listed.js'
import {symbolFromId,isCoin} from './listed-analysis.js'
import {contractBoard,machine} from './machine.js'
import {contractPrice,dayChange} from './pricing.js'
import {table} from './rating.js'
import {validBook,quoteTime,shortlist,optionRows,sideName} from './option-analysis.js'
import {optionAccount} from './option-net.js'
import {opportunity,optionFacts,expirySection} from './option-view.js'
let selected='',asset='BTC',side='call',expiry=0,target=10,example=false,busy=false
let exportSet=null
const iso=t=>new Date(t).toISOString().slice(0,10)
export function sensitivityHTML(q){
 const p=contractPrice(q),put=q.side==='put'
 const rows=[
 ['标的涨 1 美元，合约约'+(put?'跌':'涨'),'Delta',signed(p.delta,6)+' 美元'],
 ['标的再涨 1 美元，'+(put?'跌幅约缩小':'涨幅约增加'),'Gamma',fmt(p.gamma,9)+' / 美元'],
 ['其他条件不变，此刻每天的变化','Theta',signed(p.theta,6)+' 美元'],
 ['波动率升 1 个百分点，合约价格变化','Vega',signed(p.vega,6)+' 美元'],
 ['隐含利率升 1 个百分点，合约价格变化','Rho',signed(p.rho,6)+' 美元']]
 return `<section class="panel padded"><div class="between"><h2>报价时的五项价格变化率</h2>${tag('每份合约 · 美元')}</div>
 <p>此刻每天${p.theta>0?'增加':'减少'} ${prices(Math.abs(p.theta))}。时间走完一天后，用剩下的 ${fmt(q.D-1,2)} 天重算，价差是 ${signed(dayChange(p),4)} 美元。</p>
 <div class="metrics">${metric('交易所标记价',prices(q.mark*q.S),fmt(q.mark,6)+' '+q.asset)}${metric('模型估价',prices(p.C),'按报价时的条件计算','blue')}${metric('远期价格',prices(q.F),'同期限')}${metric('年化波动率',pct(q.sigma*100,2,false),'交易所公布的隐含波动率')}</div>
 ${table(['只改变一项条件','名称','局部变化'],rows)}
 <details><summary>定价依据、单位和模型假设</summary>
 <p>交易所用 ${q.asset} 报价。为了比较持仓的美元价值，按现货指数 S 换算。把远期价格 F 相对现货的差额折成年率 r = ln(F/S)/T = ${pct(q.r*100,5,false)}。这个数包含期货升贴水，不能直接解释成央行利率。按报价时的隐含波动率 σ、剩余日历日数 / 365 与到期时点计算。</p>
 <p>以 F = S exp(rT) 描述远期价格，设定 r 独立于 S、T 和波动率，计算以美元计价的一份合约。令 η = ${put?'−1（看跌）':'+1（看涨）'}，B = K exp(−rT)，d₁ = [ln(F/K) + σ²T/2]/(σ√T)，d₂ = d₁ − σ√T。期权价值为 η[SΦ(ηd₁) − BΦ(ηd₂)]。交易所标记价有舍入，公布的变化率可能使用不同的远期价格约定。这里对上述本机模型求导。</p>
 <p>以初始现货价为 S₀，入口 x₀ = ln(S/S₀)，隔板 b = ln(K/S₀) − (r + σ²/2)T。以标的为计价基准，X = x₀ + σ√T Z，Δ = ${put?'−P(X &lt; b) = −Φ(−d₁)':'P(X &gt; b) = Φ(d₁)'}。现金计价下的行权概率为 Φ(ηd₂)。单球贡献 S × max[η(1 − exp(b − X)), 0]。板上每次走 ±√(1/1460)，每颗球平均碰撞 1460σ²T 次，不足一排的部分按比例生效。</p>
 <p>Γ = φ(d₁)/(Sσ√T)。Θ = −[Sσφ(d₁)/(2√T) + ηrBΦ(ηd₂)]/365。Vega = Sφ(d₁)√T/100。Rho = ηTBΦ(ηd₂)/100。隐含利率改变时，保持现货和波动率固定，同时重算远期价格。这些瞬时结果不适合直接外推大幅变动。</p>
 <div class="links">${external('https://www.columbia.edu/~mh2078/FoundationsFE/BlackScholes.pdf#page=7','哥伦比亚大学 · 定价模型')}${external('https://utstat.utoronto.ca/sjaimung/courses/mmf1928/notes/2014/sta2503-6.pdf#page=12','多伦多大学 · 计价基准')}</div></details></section>`
}
export async function openPage(ctx){
 const {main,api,st,valid,get}=ctx
 const [quotes,hist,catalog]=await Promise.all([api('options').catch(()=>[]),api('delivery').catch(()=>({})),api('listed').catch(()=>({items:[]}))])
 if(!valid())return
 const now=Date.now(),active=quotes.filter(q=>validBook(q)&&q.expiry>now)
 const requested=active.find(q=>q.id===st.code)
 const ticker=symbolFromId(st.code)
 const coin=isCoin(st.code)||/^(BTC|ETH)-/.test(st.code||'')
 if(catalog.items.length&&!coin&&st.code!=='demo'){
  return openListed(ctx,catalog.items,ticker||st.code||'AAPL')
 }
 example=st.code==='demo'
 if(isCoin(st.code)&&asset!==st.code){asset=st.code;expiry=0;selected=''}
 if(st.code&&st.returning&&requested){
  selected=requested.id;asset=requested.asset;side=requested.side;expiry=requested.expiry;example=false
  if([5,10,20].includes(st.target))target=st.target
 }
 const account=optionAccount(st.account)
 exportSet={quotes,hist,account}
 const demo=example||!active.length
 const head=optionModes(demo?'example':'crypto',catalog.items.filter(t=>t.offers>0).length)
 const reload=btn('quoteRefresh',busy?'正在更新…':'更新报价','refresh-cw','',busy?'disabled':'')
 const missing=st.code&&!isCoin(st.code)&&!requested?'<div class="callout warn">原合约已到期或不在本次报价里，下方显示当前可查的合约。</div>':''
 if(demo){
  const series=await ctx.detail('VT','USD')
  if(!valid())return
  main.innerHTML=head+`<div class="stack">${!active.length?'<section class="panel padded"><div class="between"><p>暂无合约报价，下方为固定示例。</p>'+reload+'</div></section>':''}<section class="panel padded" id="op"></section><p class="hint">定价示例使用两组固定条件。底部的历史记录另取自全球股票基金 VT，供比较曲线形状，未用于期权定价。</p></div>`
  machine($('#op'),{name:'示例',dates:series.dates.slice(-253),values:series.values.slice(-253),unit:'全球股票基金 VT · 美元 · Yahoo Finance'},.2,true)
  return
 }
 const symbols=[...new Set(active.map(q=>q.asset))]
 if(!symbols.includes(asset))asset=symbols[0]
 const sides=[...new Set(active.filter(q=>q.asset===asset).map(q=>q.side))]
 if(!sides.includes(side))side=sides[0]
 const all=active.filter(q=>q.asset===asset&&q.side===side)
 const dates=[...new Set(all.map(q=>q.expiry))].sort((a,b)=>a-b)
 if(!dates.includes(expiry))expiry=dates[0]
 const base=all.find(q=>q.expiry===expiry)
 const group=shortlist(all,hist[asset],base,target/100,0,now,account)
 const chosen=group.rows.find(a=>a.q.id===selected)||group.pick||group.rows[0]
 const q=chosen.q
 main.innerHTML=head+`<div class="stack">${missing}
 <section class="panel padded"><div class="between"><div class="flex">${logo(get(asset+'-USD'),39)}<div><h2>${asset==='BTC'?'比特币':'以太币'}${sideName(q)}期权</h2><small>Deribit · ${active.length} 份合约 · 报价于 ${quoteTime(q.timestamp)}</small></div></div>${reload}</div>
 <div class="optionFilters">
 <div><small>标的</small>${seg(symbols.map(k=>[k,k]),asset,'opAsset','选择标的')}</div>
 <div><small>方向</small>${seg(sides.map(k=>[k,sideName({side:k})]),side,'opSide','期权方向')}</div>
 <label class="field">到期日<select id="opExpiry" aria-label="到期日">${opt(Object.fromEntries(dates.map(d=>[d,iso(d)])),String(expiry))}</select></label>
 <div><small>假设到期时${side==='put'?'下跌':'上涨'}</small>${seg([5,10,20].map(v=>[v,v+'%']),target,'opTarget','假设涨跌幅')}</div></div>
 ${opportunity(group,chosen,target/100)}
 <label class="between contractJump"><small>直接查看其他合约</small><select id="contractSelect" aria-label="选择合约" class="basic">${opt(Object.fromEntries(active.map(v=>[v.id,v.id])),q.id)}</select></label>
 <div class="links">${btn('optionCSV','导出全部合约和收益试算','download','ghost')}</div>
 </section>
 <section class="panel padded" id="op"></section>
 ${optionFacts(chosen,target/100)}
 ${expirySection(chosen)}
 ${sensitivityHTML(q)}</div>`
 $('#contractSelect').onchange=e=>{example=false;ctx.go('options/'+e.target.value+'/'+target)}
 $('#opExpiry').onchange=e=>{expiry=+e.target.value;selected='';ctx.go('options/'+asset)}
 contractBoard($('#op'),q)
}
export async function action(a,b,ctx){
 const v=b.dataset.value
 if(a==='optionCSV'&&exportSet){
  const {quotes,hist,account}=exportSet
  csvFile('观澜-'+(account?'税后':'')+'期权收益试算-'+iso(Math.max(...quotes.map(q=>q.timestamp))),optionRows(quotes,hist,Date.now(),account));return
 }
 if(a==='quoteRefresh'&&!busy){
  busy=true;b.disabled=true;b.textContent='正在更新…'
  try{
   const result=await ctx.api('refresh-options',{})
   toast(result.message)
  }catch{toast('报价更新失败，已保留上次的记录。')}
  finally{busy=false;if(ctx.st.route==='options')ctx.render()}
  return
 }
 if(a==='opMode'){ctx.go('options/'+modeLink(v));return}
 if(a==='quote'){selected=v;ctx.go('options/'+v+'/'+target);return}
 if(['opAsset','opSide','opTarget'].includes(a)){
  if(a==='opAsset')asset=v
  if(a==='opSide')side=v
  if(a==='opTarget')target=+v
  selected='';ctx.go('options/'+asset);return
 }
 return handleListed(a,b,ctx)
}
