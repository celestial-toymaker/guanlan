import {$,esc,fmt,pct,prices,tag,icon,btn,kv,seg,opt,external,MARKET,CUR,toast,csvFile,searchFor,ident} from './base.js'
import {listedBoard} from './machine.js'
import {loadListed,symbolFromId,modelReady,listedProblem,defaultListedExpiry} from './listed-analysis.js'
import {sideName} from './option-analysis.js'
import {compareListed,per,quoteLabel,quotePanel,comparison,listedRisk,listedGreeks} from './listed-view.js'
import {listedRows} from './listed-export.js'
import {optionAccount} from './option-net.js'
import {table} from './rating.js'

let side='call',expiry=0,previous='',target=10,current=null,busy=false
const KIS_FIELDS=['bsop_date','bsop_hour','optn_shrn_iscd','optn_bidp1','optn_askp1','bidp_rsqn1','askp_rsqn1']
export const optionModes=(mode,n)=>`<div class="between pageHead"><div><h1>期权分析</h1><div class="subtitle">${mode==='example'?'定价示例 · 到期行权':mode==='crypto'?'Deribit · 美元计价 · 只看买方':n+' 只股票及 ETF 有报价 · 按交易货币计价'}</div></div>
 ${seg([['stock','股票'],['etf','ETF'],['crypto','数字货币'],['example','定价示例']],mode,'opMode','期权资料','optionModes')}</div>`
export const modeLink=v=>({stock:'AAPL',etf:'SPY',crypto:'BTC',example:'demo'})[v]
export function catalogOptions(items,get,chosen,filter=''){
 const regions=['US','HK','KR']
 return regions.map(m=>{
  const subset=items.filter(t=>t.market===m&&get(t.asset))
  const allowed=new Set(searchFor(subset.map(t=>get(t.asset)),filter).map(x=>x.symbol))
  const filtered=subset.filter(t=>allowed.has(t.asset)).sort((a,b)=>a.asset.localeCompare(b.asset))
  if(!filtered.length)return ''
  return `<optgroup label="${MARKET[m]} · ${filtered.length} 项">${filtered.map(t=>`<option value="${esc(t.asset)}" ${chosen===t.asset?'selected':''}>${esc(t.asset)} · ${esc(get(t.asset).name)}${t.models?t.books?'':' · 仅卖价':t.count?' · 报价不全':t.series?' · 待导入':' · 暂无报价'}</option>`).join('')}</optgroup>`
 }).join('')
}

function listingInfo(items){
 const lines=['US','HK','KR'].map(m=>{
  const arr=items.filter(t=>t.market===m)
  return [MARKET[m],arr.length,arr.filter(t=>t.count).length,arr.filter(t=>t.books).length,arr.filter(t=>t.models).length,fmt(arr.reduce((s,x)=>s+x.models,0),0)]
 })
 const missing=items.filter(a=>!a.models)
 return `<details><summary>各市场覆盖和缺价记录</summary>
 ${table(['市场','标的数','有记录','有买卖价','可估价','可估价合约'],lines)}
 <p>美股和 ETF 收录公开期权链中未来约半年内能核实的标准合约。默认比较接近现价、上下约 2.5% 和 5% 的行权价，并补充附近有买卖价及差价较小的合约。其他行权价也可手选。港股先取一至三个月附近的三个到期日，每个方向选接近现价的三个行权价。买卖盘欠缺时，进一步查询其他有交易记录的行权价和到期日。港股只在距现价 8% 以内自动挑选。</p>
 <p>没有买价时，用卖方报价单独估算，在合约旁标明，不参与自动挑选。每次更新重新核对本机资产名单。韩股按证券公司公布的名录核对合约，再用本机导入的买卖盘计算。</p>
 ${missing.length?`<div class="excluded">${missing.map(t=>kv(`<a class="external" href="#options/${t.asset}">${t.asset}</a>`,esc(t.note))).join('')}</div>`:''}</details>`
}

function koreaForm(series,x){
 const rows=series?.rows||[]
 return `<section class="panel padded"><div class="between"><h2>韩股期权买卖盘</h2>${tag('本机导入')}</div>
 <p>${rows.length?`${esc(x.name)} 在 ${esc(series.date)} 的名录中有 ${rows.length} 张标准合约。每张对应 10 股，到期按差额结算。`:'本期名录中没有匹配的标准合约。'} 韩国投资证券的公开名录只列合约条款。导入同一交易日的券商买卖盘后可试算。</p>
 <div class="links">${rows.length?btn('importKR','导入买卖盘 CSV','','primary')+'<input type="file" id="krQuotes" accept=".csv,text/csv" hidden>'+btn('exportKR','导出列名和合约代码','download'):''}${external(series?.source,'合约名录')}</div>
 <p class="hint" id="krStatus" role="status">只需公开报价字段。文件留在本机，请移除交易账号和个人信息。</p>
 <details><summary>券商字段和已挂牌合约</summary><p>按 KIS 逐笔买卖盘的格式，附上交易日。依次为韩国交易日 YYYYMMDD、时间 HHMMSS、合约短代码、第一档买价、第一档卖价、买方张数、卖方张数。使用 UTF-8 文件和标的最近收盘日的记录。每份文件可以包含多只韩股，同一代码取最后一条有效报价。</p>
 ${external('https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/domestic_futureoption/stock_option_asking_price/stock_option_asking_price.py','KIS 报价字段')}
 <div class="excluded">${table(['合约代码','方向','到期日','行权价'],rows.map(v=>[esc(v.code),sideName(v),esc(v.date),prices(v.K,'KRW')]))}</div></details></section>`
}
function setupPicker(items,ctx,x){
 const input=$('#chainSearch'),select=$('#chainSymbol'),results=$('#chainMatches')
 const recent=searchFor(items.map(t=>ctx.get(t.asset)).filter(Boolean),'')
 const choose=symbol=>{if(symbol&&items.some(t=>t.asset===symbol)){expiry=0;ctx.go('options/'+symbol)}}
 select.onchange=e=>choose(e.target.value)
 let hits=[]
 input.oninput=()=>{
  const val=input.value.trim()
  hits=val?searchFor(recent,val).sort((a,b)=>Number(b.symbol===val.toUpperCase())-Number(a.symbol===val.toUpperCase())).slice(0,7):[]
  results.innerHTML=hits.map(y=>`<button type="button" class="searchRow" data-do="chooseListed" data-value="${y.symbol}">${ident(y,26)}${icon('arrow-right',14)}</button>`).join('')||(val?'<p>没有匹配的证券</p>':'')
  results.hidden=!val
 }
 input.onkeydown=e=>{
  if(e.key==='Enter'&&hits.length){e.preventDefault();choose(hits[0].symbol)}
  if(e.key==='Escape'){results.hidden=true;input.blur()}
  if(e.key==='ArrowDown'&&hits.length){e.preventDefault();results.querySelector('button').focus()}
 }
 $('#listedSearch').onfocusout=e=>{if(!$('#listedSearch')?.contains(e.relatedTarget))results.hidden=true}
 if($('#opExpiry'))$('#opExpiry').onchange=e=>{expiry=+e.target.value;ctx.go('options/'+x.symbol)}
 if($('#contractSelect'))$('#contractSelect').onchange=e=>ctx.go('options/'+e.target.value+'/'+target)
 if($('#krQuotes'))$('#krQuotes').onchange=async e=>{
  const file=e.target.files[0],status=$('#krStatus')
  if(!file)return
  if(file.size>1800000){status.textContent='请将 CSV 缩小至 1.8 MB 以内。';return}
  try{
   status.textContent='正在核对合约和买卖价…'
   const r=await ctx.api('import-kr',{csv:await file.text()})
   if(!status.isConnected)return
   if(r.ok){toast(r.message);ctx.render()}
   else status.textContent=r.message
  }catch{status.textContent='读取失败，请检查文件列名、日期和编码。'}
  e.target.value=''
 }
}

export async function openListed(ctx,items,source){
 const {st,main,get}=ctx
 const item=items.find(t=>t.asset===source)
 if(!item||!get(source)){
  main.innerHTML=optionModes('stock',items.filter(t=>t.offers).length)+'<div class="panel padded"><h2>当前没有对应的证券期权资料</h2><a class="external" href="#options/AAPL">查看股票期权</a>　<a class="external" href="#options/SPY">查看 ETF 期权</a></div>'
  return
 }
 const x=get(item.asset),symbol=item.asset
 const switched=previous!==symbol
 if(switched){expiry=0;previous=symbol}
 const head=optionModes(item.kind==='ETF'?'etf':'stock',items.filter(t=>t.offers>0).length)
 const [data,kr]=await Promise.all([loadListed(ctx,symbol),x.market==='KR'?ctx.api('kr-series/'+symbol).catch(()=>null):null])
 if(!ctx.valid())return
 const {quotes,history,series,meta}=data
 const incoming=symbolFromId(st.code),requested=quotes.find(q=>q.id===st.code)
 if(requested){
  side=requested.side;expiry=requested.expiry
  if([5,10,20].includes(st.target))target=st.target
 }
 if(!quotes.some(q=>q.side===side)&&quotes.length)side=quotes[0].side
 if(switched&&!incoming&&!quotes.some(q=>q.side===side&&modelReady(q)))side=quotes.find(q=>modelReady(q))?.side||side
 const available=quotes.filter(q=>q.side===side)
 const dates=[...new Set(available.map(q=>q.expiry))].sort((a,b)=>a-b)
 if(!dates.includes(expiry))expiry=defaultListedExpiry(available)
 const base=available.find(v=>v.expiry===expiry)
 const account=optionAccount(st.account)
 const group=base?compareListed(quotes,history,base,target,Date.now(),requested?.id,false,account):null
 const a=group&&(group.rows.find(v=>v.q.id===requested?.id)||group.pick||
  group.rows.slice().sort((a,b)=>Number(!!listedProblem(a.q,Date.now(),false))-Number(!!listedProblem(b.q,Date.now(),false))||Number(!modelReady(a.q))-Number(!modelReady(b.q))||Number(!a.q.ask)-Number(!b.q.ask)||Number(!a.q.bid)-Number(!b.q.bid)||Math.abs(a.q.K/a.q.S-1)-Math.abs(b.q.K/b.q.S-1))[0])
 const q=a?.q
 current={symbol,q,quotes,history,kr,account,pack:data.pack,expanded:false}
 const dateLabels=Object.fromEntries(dates.map(t=>{
  const row=available.find(v=>v.expiry===t)
  return [t,row.expiryDay+' · '+row.D+' 天'+(available.some(v=>v.expiry===t&&modelReady(v))?'':' · 暂无估价')]
 }))
 const picker=`<div class="listedLookup">
 <div id="listedSearch"><label class="search">${icon('search',17)}<input id="chainSearch" type="search" autocomplete="off" aria-label="搜索股票或 ETF" placeholder="输入代码或名称"></label><div class="dropdown" id="chainMatches" hidden></div></div>
 <select class="basic" aria-label="选择股票或 ETF" id="chainSymbol">${catalogOptions(items.filter(t=>t.kind===item.kind),get,symbol)}</select>
 ${item.market!=='KR'?btn('refreshListed',busy?'更新中…':'更新报价','refresh-cw','',busy?'disabled':''):''}</div>`
 const controls=q?`<div class="optionFilters listedControls">
 <div><small>方向</small>${seg([...new Set(quotes.map(k=>k.side))].map(k=>[k,sideName({side:k})]),side,'listedSide','期权方向')}</div>
 <label class="field">到期日<select id="opExpiry" aria-label="到期日">${opt(dateLabels,String(expiry))}</select></label>
 <label class="field">行权价<select id="contractSelect" aria-label="行权价">${opt(Object.fromEntries(group.all.map(v=>[v.id,per(v,v.K)+(v.id===group.pick?.q.id?' · 优先':!v.ask?' · 缺卖价':!modelReady(v)?' · 缺估价':!v.bid?' · 仅卖价':'')])),q.id)}</select></label>
 <div><small>假设到期时${side==='put'?'下跌':'上涨'}</small>${seg([5,10,20].map(v=>[v,v+'%']),target,'listedTarget','假设涨跌幅')}</div></div>`:''
 main.innerHTML=head+`<div class="stack">
 <section class="panel padded listedTop">
 <div class="between"><a href="#asset/${symbol}">${ident(x,40)}</a><small>${q?esc(q.source)+(q.imported?'':' 延迟报价')+' · '+esc(quoteLabel(q))+' · '+CUR[q.ccy]:'未取得期权买卖盘'}</small></div>
 ${picker}${controls}
 ${incoming&&!requested?'<div class="callout warn">原合约不在当前报价中。下方显示同一标的的其他合约，未自动替换组合持仓。</div>':''}
 ${a?quotePanel(a,group.pick,target):x.market!=='KR'?`<p class="callout">${esc(item.note||'暂时没有标准合约报价')}。本次没有用标的历史波动代替期权价格。</p>`:''}
 </section>
 ${q&&modelReady(q)?'<section class="panel padded" id="op"></section>':''}
 ${kr?koreaForm(kr,x):''}
 ${a?comparison(group,a,target)+listedRisk(a)+listedGreeks(q):''}
 <section class="panel padded"><div class="between"><h2>行情范围与下载</h2>${q?btn('listedCSV','导出 '+symbol+' 期权试算','download','ghost'):''}</div>
 ${meta?`<p>${symbol} 收录 ${fmt(quotes.length,0)} 份合约，其中 ${fmt(quotes.filter(t=>modelReady(t)).length,0)} 份能计算价格变化率。${meta.excluded?'另有 '+meta.excluded+' 行代码或行权条件需核对，未作为标准合约使用。':''}</p>`:''}
 ${listingInfo(items)}</section></div>`
 setupPicker(items,ctx,x)
 if(q&&modelReady(q))listedBoard($('#op'),q,series,null,ctx.api)
}
async function chainCSV({pack,quotes,history,account}){
 const now=Date.now()
 if(quotes.length>250&&typeof Worker==='function'){
  let worker
  try{
   worker=new Worker(new URL('./listed-worker.js',import.meta.url),{type:'module'})
   return await new Promise((resolve,reject)=>{
    worker.onmessage=e=>resolve(e.data)
    worker.onerror=e=>{e.preventDefault();reject()}
    worker.onmessageerror=reject
    worker.postMessage({pack,history,now,account})
   })
  }catch{
   // Local browsers without module workers can still export the same CSV.
  }finally{worker?.terminate()}
 }
 return listedRows(quotes,history,now,account)
}
export async function handleListed(action,b,ctx){
 if(!current)return
 const v=b.dataset.value,{symbol,q,quotes,history,kr}=current
 if(action==='chooseListed'){expiry=0;ctx.go('options/'+v)}
 if(action==='listedSide'){side=v;ctx.go('options/'+symbol)}
 if(action==='listedTarget'){
  target=+v
  // Select a new comparison winner without replacing the contract on screen.
  if(q)ctx.go('options/'+q.id+'/'+target)
 }
 if(action==='listedRange'&&q){
  current.expanded=!current.expanded
  const group=compareListed(quotes,history,q,target,Date.now(),q.id,current.expanded,current.account)
  const host=$('#listedComparison')
  host.outerHTML=comparison(group,group.rows.find(a=>a.q.id===q.id),target)
  const wrap=$('#listedComparison .listedStrikes'),row=wrap.querySelector('.chosen')
  if(row&&current.expanded)wrap.scrollTop=row.getBoundingClientRect().top-wrap.getBoundingClientRect().top-wrap.clientHeight/2
  $('#listedComparison button')?.focus({preventScroll:true})
 }
 if(action==='listedCSV'&&q){
  b.disabled=true;b.textContent='正在生成…'
  try{csvFile('观澜-'+symbol+(current.account?'-税后':'')+'-期权试算-'+q.date,await chainCSV(current))}
  finally{b.disabled=false;b.textContent='导出 '+symbol+' 期权试算'}
 }
 if(action==='importKR')$('#krQuotes').click()
 if(action==='exportKR'&&kr)csvFile('观澜-'+symbol+'-韩股期权买卖盘',[KIS_FIELDS,...kr.rows.map(t=>['','',t.code,'','','',''])])
 if(action==='refreshListed'&&!busy){
  busy=true;b.disabled=true;b.textContent='更新中…'
  try{const r=await ctx.api('refresh-chain/'+symbol,{});toast(r.message)}
  catch{toast('更新未完成，已保留上次报价。')}
  finally{busy=false;if(ctx.st.route==='options')ctx.render()}
 }
}
