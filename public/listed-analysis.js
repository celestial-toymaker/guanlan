// Listed options use local currency and whole contracts. Theoretical prices
// and sensitivities in the market snapshot are always per share.
const DAY=86400000
export const isCoin=s=>s==='BTC'||s==='ETH'
export const symbolFromId=code=>code?.match(/^([A-Z0-9.-]+)-\d{6}-[CP]-\d+$/)?.[1]||''
export const marketFromSymbol=s=>s?.endsWith('.HK')?'HK':s?.endsWith('.KS')?'KR':'US'
export function expandChain(pack){
 if(!pack?.meta||!Array.isArray(pack.rows))return []
 return pack.rows.map(row=>({...pack.meta,...row,sigma:row.model?.sigma,mark:row.basis==='ask'?row.ask:row.bid>0&&row.ask>=row.bid?(row.bid+row.ask)/2:null}))
}
export function spotHistory(symbol,series){
 if(!series?.native||series.native.length!==series.dates?.length)return null
 return {symbol,url:series.source?.url,rows:series.dates.map((t,i)=>[t,series.native[i]])}
}
export function listedBook(q,allowOffer=false){
 return !!(q?.listed&&q.market===marketFromSymbol(q.asset)&&q.ccy===({US:'USD',HK:'HKD',KR:'KRW'})[q.market]&&
  q.style===(q.market==='KR'?'european':'american')&&symbolFromId(q.id)===q.asset&&['put','call'].includes(q.side)&&
  q.id===q.asset+'-'+q.expiryDay?.slice(2).replaceAll('-','')+'-'+q.side[0].toUpperCase()+'-'+Math.round(q.K*1000)&&
  [q.S,q.K,q.min,q.size,q.D,q.ask,q.timestamp,q.validUntil,q.expiry].every(n=>Number.isFinite(n)&&n>0)&&
  ((q.bid>0&&Number.isFinite(q.bid)&&q.bid<=q.ask&&q.basis==='mid')||(allowOffer&&!q.bid&&q.basis==='ask'))&&q.expiry>q.timestamp&&q.validUntil>q.timestamp&&q.min===1&&Number.isInteger(q.size)&&
  (q.market!=='US'||q.size===100)&&(q.market!=='KR'||q.size===10)&&
  [q.exerciseFee,q.fees,q.dividend].every(n=>Number.isFinite(n)&&n>=0)&&Number.isFinite(q.r)&&
  (Date.parse(q.expiryDay)-Date.parse(q.date))===q.D*DAY&&
  (q.askSize==null||Number.isInteger(q.askSize)&&q.askSize>=1)&&
  (q.bidSize==null||Number.isInteger(q.bidSize)&&q.bidSize>=1))
}
export function modelReady(q){
 const p=q.model
 const delta=(q.side==='call'?1:-1)*p?.delta
 return !!p&&delta>=0&&delta<=1&&p.gamma>=0&&p.vega>=0&&(q.side==='call'?1:-1)*p.rho>=0&&p.sigma>0&&p.sigma<=4&&p.C>0&&[p.delta,p.gamma,p.vega,p.rho,p.theta,p.dayChange,p.sigma,p.C].every(Number.isFinite)&&
  Math.abs(p.C-(q.basis==='ask'?q.ask:(q.bid+q.ask)/2))<=Math.max(1e-5,q.S*1e-7)
}
export const usableAsk=q=>q.ask>0&&Number.isFinite(q.ask)&&(!q.bid||q.bid<=q.ask)
export function listedProblem(q,now=Date.now(),automatic=true){
 if(!listedBook(q,!automatic))return q.modelProblem||(q.basis==='ask'?'没有买方报价':'缺少双边报价或合约单位')
 if(q.basis==='ask'&&!(q.volume>0))return '只有卖价且未核实当日成交'
 if(q.expiry<=now)return '已经到期'
 if(q.retained||!Number.isFinite(Date.parse(q.fetched))||Date.parse(q.fetched)>now+60000||now>=q.validUntil)return '报价已过期或更新未成功'
 if(!modelReady(q))return q.modelProblem||'波动率无法可靠估计'
 if(automatic&&2*(q.ask-q.bid)/(q.ask+q.bid)>.08)return '买卖差价超过中间价的 8%'
 if(automatic&&q.volume==null&&q.openInterest==null&&!(q.bidSize&&q.askSize))return '没有成交量、持仓量或挂单数量可供核对'
 if(automatic&&!(q.volume>0||q.openInterest>0||q.bidSize&&q.askSize))return '缺少成交和持仓记录'
 if(automatic&&q.featured===false)return '仅手选，未列入常用行权价'
 return ''
}
// The same maturity must appear in the analysis, selection form and allocation.
export function defaultListedExpiry(contracts,now=Date.now(),short=false){
 let best=Infinity,expiry=0
 for(const q of contracts){
  const quality=!listedProblem(q,now)?0:!listedProblem(q,now,false)&&q.bid>0?1:!listedProblem(q,now,false)?2:modelReady(q)?3:usableAsk(q)?4:5
  const score=(short&&q.expiry-now>31*DAY?100000:0)+(q.expiry<=now?1000000:0)+quality*1000+Math.abs(q.D-30)
  if(score<best){best=score;expiry=q.expiry}
 }
 return expiry
}
export function listedEntry(q,extra){
 if(!(Number.isFinite(q.ask)&&q.ask>0&&Number.isInteger(q.size)&&q.size>0&&Number.isFinite(extra)&&extra>=0))throw RangeError('缺少买入价或合约单位')
 const premium=q.ask*q.size,fee=q.fees,addon=premium*extra/100
 return {premium,fee,addon,cost:premium+fee+addon}
}
export function listedExpiry(q,terminal,extra){
 if(!Number.isFinite(terminal)||terminal<0)throw RangeError('到期价格不能小于零')
 const e=listedEntry(q,extra)
 const gross=Math.max(0,(q.side==='call'?1:-1)*(terminal-q.K))*q.size
 // A buyer can let the contract lapse if exercise costs more than its value.
 const delivery=Math.min(q.exerciseFee,gross),received=gross-delivery,profit=received-e.cost
 return {...e,terminal,gross,delivery,received,profit,roi:profit/e.cost,move:terminal/q.S-1}
}
export function listedEven(q,extra){
 const distance=(listedEntry(q,extra).cost+q.exerciseFee)/q.size
 return q.side==='call'?q.K+distance:distance>q.K?null:q.K-distance
}
const historyCache=new WeakMap()
function windows(q,history){
 const last=Math.floor(Date.parse(q.date)/DAY),length=q.D
 let cache=historyCache.get(history)
 if(!cache){cache=new Map();historyCache.set(history,cache)}
 const key=last+'/'+length
 if(cache.has(key))return cache.get(key)
 const valid=history.rows.filter(([d,v])=>Number.isInteger(d)&&d<=last&&d>=last-1825&&v>0&&Number.isFinite(v))
 if(!valid.length||!(length>=1))return []
 // Walk backwards. Both ends are observed closes. Never carry a quote
 // forwards into the future, bridge a long suspension, or overlap returns.
 const rows=[]
 let j=valid.length-1
 while(j>0){
  const [end,to]=valid[j],wanted=end-length
  let i=j-1
  while(i>=0&&valid[i][0]>wanted)i--
  if(i<0)break
  const [start,from]=valid[i]
  if(wanted-start<=Math.min(5,Math.max(1,Math.floor(.2*length)))){
   rows.push({start,end,move:to/from-1,from,to})
  }
  j=i
 }
 cache.set(key,rows)
 return rows
}
export function listedReplay(q,history,extra){
 if(!history?.rows||history.symbol!==q.asset)return null
 const last=Math.floor(Date.parse(q.date)/DAY),length=q.D
 const rows=windows(q,history).map(v=>{
  const z=listedExpiry(q,q.S*(1+v.move),extra)
  return {...v,roi:z.roi,lost:z.received===0}
 })
 const n=rows.length
 if(!n)return null
 const avg=fn=>rows.reduce((sum,x)=>sum+fn(x),0)/n
 const sorted=rows.map(x=>x.roi).sort((a,b)=>a-b)
 const average=avg(x=>x.roi),best=sorted.at(-1),tail=Math.max(1,Math.ceil(n*.1))
 return {rows,n,length,first:rows.at(-1).start,last:rows[0].end,
  median:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,average,loss:avg(x=>Math.max(0,-x.roi)),
  worst:sorted[0],best,tail:sorted.slice(0,tail).reduce((s,x)=>s+x,0)/tail,withoutBest:n>1?(average*n-best)/(n-1):null,
  wins:rows.filter(r=>r.roi>0).length,zeros:rows.filter(r=>r.lost).length,
  ready:n>=12&&last-rows[0].end<=6,url:history.url}
}
export async function loadListed(ctx,symbol){
 const [pack,data]=await Promise.all([ctx.api('chain/'+symbol),ctx.detail(symbol,'USD').catch(()=>null)])
 return {quotes:expandChain(pack),history:spotHistory(symbol,data),series:data,meta:pack.meta,pack}
}
