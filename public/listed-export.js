import {sideName,resultAt,shortlist,assess,validBook} from './option-analysis.js'
import {listedProblem,modelReady,usableAsk} from './listed-analysis.js'

import {optionAccount,optionColumns,optionValues} from './option-net.js'
const n=v=>Number.isFinite(v)?+v.toFixed(9):''
const pc=v=>Number.isFinite(v)?n(100*v):''
export const listedHeader=['标的','合约','当地交易日','到期日','方向','计价货币','每张股数','标的价格','行权价','买方报价','卖方报价','最后成交','买卖差价占中间价%','成交量','未平仓量','一张买入费','一张成本','回本价','标的到期涨跌%','标的到期价','一张到期净价值','一张盈亏','收益率%（不年化）','不涨不跌时收益率%','最多损失','历史段数','盈利段数','全损段数','历史收益中位数%','历史收益均值%','最差一成均值%','过去表现分','风险控制分','未来投资价值分','交易便利性分','同组优先','限制或说明','行权方式','估价每股','隐含波动率%','参考利率%','年派息率%','每张 Delta','每张 Gamma','每张 Theta/日','每张 Vega/百分点','每张 Rho/百分点','每张经过一天价差','行情来源','合约规格','历史来源','取回时间']
listedHeader.push('估价依据','每张行权费上限','本情景实际计入行权费','剩余日历日','交易所或报价来源','利率日期','派息依据日期','买卖盘或市场更新时间','报价失效 UTC','常用行权价','参考利率来源','派息依据来源','模型提示')
listedHeader.push('实际计算方法','时间步数','价格网格点数','加密网格复核','定价引擎','每股回代绝对误差','连续年利率%','本机合约页')
export function listedRows(books,history,now=Date.now(),account=null){
 account=optionAccount(account)
 const head=account?listedHeader.map(k=>k.replace('一张成本','一张需准备').replace('一张到期净价值','一张税后可取').replace('一张盈亏','一张税后净盈亏').replace('收益率','税后收益率').replace('最多损失','到期无收款时损失').replace('本情景实际计入行权费','交易所行权费报价')).concat(optionColumns):listedHeader
 const rows=[head]
 const groups=new Map()
 for(const q of books){
  const key=[q.asset,q.side,q.expiry].join('/')
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(q)
 }
 for(const group of groups.values())for(const target of [.05,.1,.2]){
  const g=shortlist(group.filter(q=>q.featured!==false),history,group[0],target,0,now,account)
  for(const q of group){
   const a=g.rows.find(x=>x.q.id===q.id)||(usableAsk(q)?assess(q,history,target,0,now,account):null)
   const e=a?.scenario,h=a?.hist,p=modelReady(q)?q.model:null
   rows.push([q.asset,q.id,q.date,q.expiryDay,sideName(q),q.ccy,q.size,q.S,q.K,q.bid,q.ask,q.last,validBook(q)?pc(a?.spread):'',q.volume,q.openInterest,q.fees,n(e?.cost),n(a?.even),
    n(100*target*(q.side==='call'?1:-1)),n(e?.terminal),n(e?.received),n(e?.profit),pc(e?.roi),e?pc(resultAt(a,0).roi):'',n(e?.cost),h?.n,h?.wins,h?.zeros,pc(h?.median),pc(h?.average),pc(h?.tail),
    ...[0,1,2,3].map(i=>n(a?.scores[i].score)),a&&a===g.pick?'是':'否',a?.problem||listedProblem(q,now),q.style==='american'?'美式':'欧式',n(p?.C),pc(p?.sigma),q.ratePct,pc(q.dividend),
    ...['delta','gamma','theta','vega','rho','dayChange'].map(k=>n(p?.[k]*q.size)),q.url,q.spec,h?.url,q.fetched,
    p?(q.basis==='ask'?'仅卖价':'买卖中间价'):'',q.exerciseFee,n(e?.delivery),q.D,q.source,q.rateDate,q.divDate,q.asof||q.date,new Date(q.validUntil).toISOString(),q.featured===false?'否':'是',q.rateUrl,q.divUrl,q.modelProblem||'',
    !p?'':q.analytic?'解析公式':'美式有限差分',p&&!q.analytic?q.grid[0]:'',p&&!q.analytic?q.grid[1]:'',p&&!q.analytic?q.refined?'是':'否':'',p?q.engine:'',n(p?.error),pc(q.r),
    (typeof location==='undefined'?'http://127.0.0.1:4399':location.origin)+'/#options/'+encodeURIComponent(q.id)+'/'+Math.round(100*target),...(account?optionValues(a):[])])
  }
 }
 return rows
}
