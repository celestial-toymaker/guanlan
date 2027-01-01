import {esc,prices,fmt,pct,kv,metric,tag,MARKET,CUR} from './base.js'
// Cash holdings: dV/dP_i = quantity_i * FX_i. No cross-asset addition of unlike units.
export function holdingExposure(x,q,c){
 const amount=q*x.price
 return {unit:q*x.fx,up:amount*.01,fx:x.ccy===c?null:amount*.01,bp:x.duration?amount*x.duration/10000:null}
}
export function spotRisk(x,c){
 if(!(x.price>0&&x.fx>0))return ''
 const crypto=x.market==='CR',count=x.market==='HK'?x.lot:crypto?1:100
 const units=crypto?x.symbol.split('-')[0]:x.fund?'份':'股'
 const a=holdingExposure(x,count,c),money=n=>prices(n,c,n<.01?6:null)
 const baseline=x.price*count
 return `<section class="panel padded exposure"><div class="between"><h2>价格变化对持仓的影响</h2>${tag('以持有 '+count+' '+units+' 为例')}</div>
 <p>按最近收盘价，这笔持仓值 <b>${money(baseline)}</b>。${x.ccy!==c?'汇率不变时，':''}每${crypto?'枚':x.fund?'份':'股'}上涨 1 ${CUR[x.ccy]}，持仓就增加 <b>${money(a.unit)}</b>。下跌时也按相同数量计算。</p>
 <div class="metrics">${metric('价格上涨 1%',money(a.up),'持仓增加','gain')}${metric('价格下跌 1%',prices(-a.up,c),'持仓减少','loss')}${metric('价格每涨 1 '+CUR[x.ccy],money(a.unit),'持仓的价格敏感度 · Delta')}${a.fx!=null?metric(CUR[x.ccy]+'贬值 1%',prices(-a.fx,c),'只改变汇率','loss'):''}${a.bp!=null?metric('收益率升 0.01 个百分点',prices(-a.bp,c,4),'持仓约减少 · DV01','loss'):''}</div>
 ${a.bp!=null?`<p class="hint">按 ${fmt(x.duration,2)} 年的假设久期估算，收益率整体升 1 个百分点，持仓约少 ${money(a.bp*100)}。这个估算忽略了债券价格曲线弯曲、信用和现金流变化。</p>`:''}
 <details><summary>持仓数量与计价方式</summary>
 <p>每单位资产只随自己的成交价变动，单份价格敏感度为 1。持仓价值 = 数量 × 当地价格 × 汇率。只改变当地价格时，整个持仓的 Delta 为 ${count} × ${fmt(x.fx,7)} = ${fmt(a.unit,6)} ${c} / ${x.ccy}。${a.fx!=null?'单独改变汇率时，假定当地价格固定。':''}示例不计交易费用。</p></details></section>`
}
export function portfolioRisk(plan){
 const c=plan.currency
 const sum=plan.lines.reduce((v,l)=>v+l.value,0),foreign=plan.lines.filter(l=>l.x.ccy!==c).reduce((v,l)=>v+l.value,0)
 const bp=plan.lines.reduce((v,l)=>v+(l.x.duration||0)*l.value/10000,0)
 return `<section class="panel padded exposure"><div class="between"><h2>${plan.op?'现货价格变化的影响':'每项价格变化对组合的影响'}</h2>${tag('按实际分配数量')}</div>
 <p>${plan.op?'只看现货，所有现货':'所有持仓'}的当地价格同时涨 1%，汇率保持不变，${plan.op?'这部分':'整个账户'}约增加 <b>${prices(sum*.01,c)}</b>。现金不变。</p>
 <div class="metrics">${metric(plan.op?'所有现货同时跌 1%':'所有持仓同时跌 1%',prices(-sum*.01,c),'只计算投资部分','loss')}${foreign?metric('持有的外币同时贬值 1%',prices(-foreign*.01,c),'当地价格不变','loss'):''}${bp?metric('债券收益率升 0.01 个百分点',prices(-bp,c,4),'按假设久期估算 · DV01','loss'):''}</div>
 <div class="scroll"><table class="dataTable"><thead><tr><th>资产</th><th>单价变动</th><th>账户增加 · Delta</th><th>单项涨 1% 时增加</th></tr></thead><tbody>${plan.lines.map(l=>{
  const a=holdingExposure(l.x,l.quantity,c)
  return `<tr><td>${esc(l.x.name)} · ${l.x.symbol}</td><td>+1 ${l.x.ccy}</td><td>${prices(a.unit,c,a.unit<1?6:null)}</td><td>${prices(a.up,c)}</td></tr>`
 }).join('')}</tbody></table></div>
 <p class="hint">每行只变动一项资产。各项单价的计量单位不同，不能直接相加。共同变化按每项重估后的金额汇总。${plan.op?'期权与同种现货的合计影响见上方合约明细。':''}</p></section>`
}
