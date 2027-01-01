import {$,$$,esc,icon,fmt,prices,short,pct,positive,signed,ymd,btn,tool,logo,ident,seg,tag,kv,opt,read,write,toast,csvFile,searchFor,sliceData,ranges,TERM,CUR,MARKET,CAT,returnPct,clamp,symbolOf} from './base.js'
import {summary,contributions,labels,caution,exportColumns,exportValues} from './rating.js'
import {fourScores,dimensions} from './asset-view.js'
import {spark,lines,scatter,cleanPlots} from './charts.js'
import {taxStrip,openTax,disableTax,initCash,loadPreferences} from './tax-form.js'
import {netRanks,assetCash,netCurve,netBrief,netSummary,netColumns,netExport,scatterAssets,adjustedRisk,riskColumns,riskExport} from './net-view.js'
const main=$('#main'),dialog=$('#dialog'),header=$('#header'),tray=$('#tray')
const menu={rank:'资产排行',watch:'我的自选',compare:'资产对比',portfolio:'投资组合',options:'期权分析',methods:'评分方法'}
const st={cur:'USD',term:'mid',cat:'全部',market:'',sort:'score',dir:-1,view:'list',page:1,size:12,sym:'',favorite:read('stars',[]),comp:read('comparison',[]),history:12,lastTerm:null,search:'',status:{},profile:read('profile',null),previous:'rank'}
st.tax=loadPreferences()
if(st.tax){st.cur=st.tax.currency;st.sort='ret'}
const cache=new Map()
let revision=0,seq=0,subpage=null,searchIndex=-1,showResults=''
const api=async(path,post)=>{
 const send=()=>fetch('/api/'+path,post?{method:'POST',headers:{'Content-Type':'application/json','X-Vista':st.status.token},body:JSON.stringify(post),redirect:'error',cache:'no-store'}:{cache:'no-store',redirect:'error'})
 let r=await send()
 // A service restart invalidates the local form token. Only retry a request
 // that the local server rejected before reading the payload.
 if(post&&r.status===403){
  const fresh=await api('status')
  if(!fresh.token||fresh.snapshot?.updated!==st.data?.updated)throw new Error('本机行情已更新，请刷新页面。')
  st.status=fresh
  r=await send()
 }
 if(!r.ok)throw new Error('行情暂时无法读取')
 return r.json()
}
function cached(path){
 if(!cache.has(path))cache.set(path,api(path).catch(e=>{cache.delete(path);throw e}))
 return cache.get(path)
}
const detail=(s,c=st.cur)=>cached(c+'/'+s)
const universe=(c=st.cur)=>cached(c)
const get=s=>st.by[s]
const go=route=>{if(location.hash==='#'+route)render(true);else location.hash=route}
const termPicker=()=>seg(Object.entries(TERM).map(([k,a])=>[k,a[0]+`<small>${a[1]}</small>`]),st.term,'term','计划持有时间','terms')
const starBtn=(x,size=17)=>tool('star',(st.favorite.includes(x.symbol)?'移出':'加入')+'自选 · '+x.name,'star','star'+(st.favorite.includes(x.symbol)?' checked':''),symbolOf(x)+' aria-pressed="'+st.favorite.includes(x.symbol)+'"',size)
function cmpBtn(x,large=false){
 const added=st.comp.includes(x.symbol)
 return large?btn('compare',added?'已加入对比':'加入对比',added?'check':'git-compare-arrows',added?'tint':'',symbolOf(x)):tool('compare',(added?'移出':'加入')+'对比 · '+x.name,added?'circle-check':'circle-plus',added?'checked':'',symbolOf(x))
}
function modal(title,body){
 dialog.innerHTML=`<div class="between modal-head"><h2 id="dialogTitle">${title}</h2>${tool('close','关闭','x')}</div>${body}`
 if(!dialog.open)dialog.showModal()
}
function close(){if(dialog.open)dialog.close()}
function searchBox(id,ph='搜索名称或代码'){
 return `<label class="search">${icon('search',17)}<input type="search" autocomplete="off" id="${id}" aria-label="${ph}" placeholder="${ph}">${id==='find'?'<kbd>/</kbd>':''}</label>`
}
function renderNav(){
 const nav=Object.entries(menu).map(([k,v])=>`<a href="#${k}" ${(st.route==='asset'?st.previous:st.route)===k?'aria-current="page"':''}>${v}${k==='compare'&&st.comp.length?`<sup>${st.comp.length}</sup>`:''}</a>`).join('')
 header.innerHTML=`<div class="wrap navline"><a class="brand" href="#rank"><img src="guanlan.svg" width="38" height="38" alt=""><b>观澜</b></a><nav>${nav}</nav><div class="actions"><div class="finder">${searchBox('find')}<div id="results" class="dropdown" hidden></div></div>${tool('mobile-search','搜索','search','mobileSearch')}<label class="currency">${icon('globe',16)}<b>${st.cur}</b>${icon('chevron-down',14)}<select id="currency" aria-label="切换计价货币">${opt(Object.fromEntries(Object.entries(CUR).map(([id,name])=>[id,id+' · '+name])),st.cur)}</select></label>${tool('data','数据和设置','settings','settings', '',20)}</div></div>`
 header.insertAdjacentHTML('beforeend',taxStrip(st))
 $('#footer').innerHTML=`<div class="wrap between"><span>观澜 &nbsp; · &nbsp; ${st.route==='options'?'按合约标示的货币计价':'以'+CUR[st.cur]+'计价'}，历史表现仅供参考。</span><div class="flex"><a href="#methods">评分与研究依据</a><a href="#data">${icon('database',14)} 数据与设置</a></div></div>`
}
function showTray(){
 tray.innerHTML=!['compare','portfolio','methods','data'].includes(st.route)&&st.comp.length?
 `<div class="compareTray"><span>已选 ${st.comp.length}/4</span>${st.comp.map(s=>`<button data-do="compare" data-sym="${s}" aria-label="移除 ${s}">${logo(get(s),22)}<span>${s}</span>${icon('x',13)}</button>`).join('')}${btn('goCompare',st.comp.length>=2?'开始对比':'再选一项','git-compare-arrows','primary') }${tool('clearCompare','清空对比','x')}</div>`:''
 document.body.classList.toggle('hastray',!!tray.innerHTML)
}
function shortlist(q){
 return searchFor(st.data.assets,q).sort((a,b)=>{
  const priority=x=>x.symbol===q.toUpperCase()?0:x.name===q?1:x.symbol.startsWith(q.toUpperCase())?2:3
  return priority(a)-priority(b)||(st.account?(assetCash(st,a).rank||999)-(assetCash(st,b).rank||999):(a.stats[st.term].rank||999)-(b.stats[st.term].rank||999))
 })
}
function quickList(q,action='asset',skip=[],max=8){
 const items=shortlist(q).filter(x=>!skip.includes(x.symbol)).slice(0,max)
 return items.map(x=>`<button type="button" class="searchRow" data-do="${action}" ${symbolOf(x)}>${ident(x,31)}<em>${x.category}</em>${icon(action==='asset'?'arrow-up-right':'plus',16)}</button>`).join('')||'<p class="muted center">未找到匹配项，试试名称或交易代码。</p>'
}
function find(e){
 searchIndex=-1
 const q=e.target.value.trim(),result=$('#results')
 showResults=q
 result.innerHTML=`<small>${q?'搜索结果':'当前排名靠前'}</small>${quickList(q)}`
 result.hidden=false
}
function hideSearch(){const el=$('#results');if(el)el.hidden=true;searchIndex=-1}
function pickCompare(){
 modal('选择对比资产',`${searchBox('pick','搜索 240 种资产')}<div id="pickList">${quickList('','pickCompare',st.comp,10)}</div>`)
 $('#pick').focus()
}
function compareChange(s,addOnly=false){
 if(!get(s))return
 if(st.comp.includes(s)){if(addOnly)return;st.comp=st.comp.filter(i=>i!==s)}
 else if(st.comp.length>=4){toast('最多对比 4 项，先移除其中一项。');return}
 else st.comp.push(s)
 write('comparison',st.comp)
 if(st.route==='compare'){render();return}
 renderNav();showTray()
 $$('[data-do="compare"]').filter(z=>!tray.contains(z)).forEach(z=>{z.outerHTML=cmpBtn(get(z.dataset.sym),z.classList.contains('btn'))})
}
function saveStar(s){
 if(!get(s))return
 const existing=st.favorite.includes(s)
 if(existing)st.favorite=st.favorite.filter(i=>i!==s);else st.favorite.push(s)
 if(!write('stars',st.favorite))toast('自选只保留在当前页面。')
 if(st.route==='watch'){rank();return}
 $$('[data-do="star"]').filter(el=>el.dataset.sym===s).forEach(el=>el.outerHTML=starBtn(get(s),Number(el.firstChild.getAttribute('width'))))
 toast((existing?'已移出自选 · ':'已加入自选 · ')+get(s).name)
}
const isWatch=()=>st.route==='watch'
function listed(){
 const all=st.data.assets.filter(x=>(!isWatch()||st.favorite.includes(x.symbol))&&(st.cat==='全部'||x.category===st.cat)&&(!st.market||st.market===x.market))
 const net=netRanks(st)
 const val=x=>{
  if(st.sort==='dd'&&net){
   const r=adjustedRisk(st.account,x,TERM[st.term][5])
   return r.error?null:-r.dd
  }
  return st.sort==='ret'&&net?net.by[x.symbol].ret:st.sort==='price'?x.price:st.sort==='daily'?x.daily:x.stats[st.term][st.sort]
 }
 return all.sort((x,y)=>{
  const a=val(x),b=val(y)
  return (net?(net.by[x.symbol].rank===null)-(net.by[y.symbol].rank===null):0)||(a==null)-(b==null)||(a-b)*st.dir||(x.stats[st.term].rank||999)-(y.stats[st.term].rank||999)||x.symbol.localeCompare(y.symbol)
 })
}
function sortBtn(k,name,cls=''){
 const active=st.sort===k
 return `<th class="${cls}" aria-sort="${active?st.dir>0?'ascending':'descending':'none'}"><button data-do="sort" data-value="${k}" class="${active?'sortOn':''}">${name}${icon(active?(st.dir>0?'arrow-up':'arrow-down'):'chevrons-up-down',13)}</button></th>`
}
function rankTable(group){
 const t=st.term,net=netRanks(st)
 return `<table class="ranking ${net?'netRanking':''}"><thead><tr><th class="rankNo">排名</th><th class="assetName">资产名称</th>${sortBtn('score',net?'研究分':'综合分','scoreCell')}${sortBtn('ret',net?'税后回报':TERM[t][2]+'回报','returnCell')}${sortBtn('dd',net?'税后跌幅':'最大跌幅','dropCell')}<th class="sparkCell">${TERM[t][2]}走势</th><th class="watchCell">自选<span> / 对比</span></th></tr></thead><tbody>${group.map(x=>{
 const y=x.stats[t],s=x.symbol
 const active=net?net.by[s]:y
 const z=st.lastTerm&&(net?assetCash(st,x,st.lastTerm):x.stats[st.lastTerm])
 const shift=z?.rank&&active.rank?z.rank-active.rank:0
 const dd=net?(active.rank?adjustedRisk(st.account,x,TERM[t][5]).dd:null):-y.dd
 const sparkline=net?active.rank?netCurve(st.account,x,TERM[t][4],st.account.day,52).values:null:y.spark
 return `<tr class="${st.sym===s?'selected':''}" data-row="${s}" data-do="select" data-sym="${s}">
 <td class="rankNo"><b>${active.rank??'—'}</b>${shift?`<small class="${positive(shift)}" title="比${TERM[st.lastTerm][0]}榜变化">${shift>0?'↑':'↓'}${Math.abs(shift)}</small>`:''}</td>
 <td class="assetName"><button type="button" data-do="select" data-sym="${s}" aria-label="查看${esc(x.name)}">${ident(x)}</button></td>
 <td class="scoreCell"><div class="scoreline"><b>${fmt(y.score,1)}</b><span class="bar"><i style="width:${y.score||0}%"></i></span></div></td>
 <td class="returnCell ${positive(active.ret)}">${net&&active.error?`<button data-do="tax" data-sym="${s}" title="${esc(active.error)}">待核对</button>`:pct(active.ret)}</td>
 <td class="dropCell">${(net||y.dd!=null)&&Number.isFinite(dd)?pct(dd):'—'}</td>
 <td class="sparkCell">${spark(sparkline,active.ret>=0)}</td>
 <td class="watchCell"><div>${starBtn(x)}${cmpBtn(x)}</div></td></tr>`
 }).join('')}</tbody></table>`
}
function pager(total){
 const max=Math.ceil(total/st.size)
 let start=clamp(st.page-2,1,Math.max(1,max-4))
 const page=(i,label)=>`<button data-do="page" data-value="${i}" ${i===st.page?'aria-current="page"':''} ${i<1||i>max?'disabled':''}>${label}</button>`
 return `<div class="pager between"><small>共 ${total} 项</small><div>${page(st.page-1,icon('chevron-left',15))}${start>1?page(1,1)+(start>2?'…':''):''}${Array.from({length:Math.min(max,5)},(_,i)=>page(start+i,start+i)).join('')}${start+4<max?(start+5<max?'…':'')+page(max,max):''}${page(st.page+1,icon('chevron-right',15))}</div></div>`
}
let refreshTimer,startingRefresh=false
const onRank=()=>st.route==='rank'||st.route==='watch'
function updateButton(){
 const busy=startingRefresh||st.status.busy
 return btn('updateData',busy?'更新中':'更新数据','refresh-cw','tint updateData',busy?'disabled aria-busy="true"':'')
}
function showUpdate(){
 const button=$('.updateData'),note=$('#rankUpdate')
 if(button)button.outerHTML=updateButton()
 if(!note)return
 const busy=startingRefresh||st.status.busy
 const last=st.status.history?.[0]
 const partial=last&&(last.ok===false||Object.values(last.jobs||{}).some(v=>v!=='完成'))
 note.hidden=!busy&&!partial
 if(busy){
  note.textContent=st.status.phase||'正在连接行情源'
  if(!startingRefresh)checkLater()
 }else if(partial)note.textContent=last.ok===false?'保留上次数据 · 查看原因':'部分资料未更新 · 查看详情'
}
function checkLater(){
 clearTimeout(refreshTimer)
 refreshTimer=setTimeout(async()=>{
  if(!onRank())return
  try{
   const s=await api('status')
   if(!onRank())return
   st.status=s
   showUpdate()
   if(!s.busy){
    await load(st.cur,true)
    toast(s.result||'已读取本机最新数据。')
   }
  }catch{
   const note=$('#rankUpdate')
   if(note){note.textContent='等待本机服务恢复…';checkLater()}
  }
 },2600)
}
async function updateData(){
 if(startingRefresh||st.status.busy)return
 startingRefresh=true
 showUpdate()
 try{
  st.status=await api('refresh',{})
  toast(st.status.busy?'正在更新，可继续浏览。':st.status.result||'已检查更新。')
  if(!st.status.busy&&onRank())await load(st.cur,true)
 }catch{toast('未能启动更新，请检查本机服务。')}
 finally{startingRefresh=false;showUpdate()}
}
function rank(){
 const l=listed(),t=st.term
 st.page=Math.min(st.page,Math.ceil(l.length/st.size)||1)
 const group=st.view==='list'?l.slice((st.page-1)*st.size,st.page*st.size):l
 if(!group.some(x=>x.symbol===st.sym))st.sym=group[0]?.symbol||''
 const watch=isWatch(),net=netRanks(st)
 const title=watch?'我的自选':'全球资产排行'
 document.title=title+' · 观澜'
 main.innerHTML=`<div class="pageHead between rankHead"><div><h1>${title}</h1><div class="subtitle"><a href="#data" class="feed"><i class="statusDot ${st.stale?'old':''}"></i>${st.stale?'历史快照':'行情截至'} ${ymd(st.data.asOf)}</a><i>·</i>${watch?'已收藏 '+st.favorite.length:st.data.counts[t]+' 项参评'}${watch?' 项':''}<i>·</i>${CUR[st.cur]}计价</div><a id="rankUpdate" href="#data" class="external" role="status" aria-live="polite" hidden></a></div><div class="headActions">${btn('methods','评分说明','book-open','ghost')}${updateButton()}${btn('portfolio','配置我的组合','chart-pie','primary')}</div></div>
 ${netSummary(st,net)}<div class="dashboard"><section class="panel listPanel"><div class="between controls">${termPicker()}
 <div class="flex filters">${seg([['list',icon('rows-3',17)+'<span class="sr">排行表</span>'],['plot',icon('chart-scatter',18)+'<span class="sr">收益与波动</span>']],st.view,'view','图表类型','displayMode')}
 <label class="market"><span>${icon('sliders-horizontal',15)}${MARKET[st.market]||'全部市场'}${icon('chevron-down',13)}</span><select id="market" aria-label="筛选市场">${opt({'':'全部市场',...MARKET},st.market)}</select></label>
 ${tool('csv','导出当前筛选结果','download','export')}</div></div>
 <div class="tabs" role="group" aria-label="资产类别">${CAT.map(k=>`<button data-do="category" data-value="${k}" aria-pressed="${k===st.cat}">${k}</button>`).join('')}</div>
 ${group.length?st.view==='list'?rankTable(group)+pager(l.length):`<div class="padded"><h3>${net?'税后净回报与波动':'回报与波动'}</h3><p>每个点代表一项资产。越往右，${TERM[t][3]}的波动越大。越往上，${TERM[t][2]}回报越高。</p><div class="scatter plot" id="scatter"></div><div></div><p class="hint">横轴为${net?'税后余额的':''}年化波动，纵轴为${net?'税后净回报':'累计回报'}。点选资产可查看完整分析。${net?'缺少完整区间，或可取金额曾降到零及以下的资产不在图中。':''}</p></div>`:
 `<div class="empty">${icon(watch?'star':'funnel',32)}<h3>${watch&&!st.favorite.length?'自选清单还是空的':'没有符合条件的资产'}</h3><p>${watch&&!st.favorite.length?'点击资产旁的星标，就能在这里跟踪。':'调整市场或类别后再试。'}</p>${btn('resetFilter',watch&&!st.favorite.length?'浏览资产排行':'清除筛选','rotate-ccw')}</div>`}</section>
 <aside id="preview" class="panel preview"></aside></div><p class="hint bottomNote">${net?'各用同一本金按最小交易单位买入，分红留作现金。跌幅按'+TERM[t][3]+'每天卖出后的可取金额和此前高点比较，包含往返税费。':TERM[t][2]+'回报包含分红再投入。最大跌幅按'+TERM[t][3]+'各日收盘价计算。'}${st.lastTerm?'名次箭头表示相较'+TERM[st.lastTerm][0]+'榜的变化。':''}切换筛选条件后仍保留全榜名次。</p>`
 if(startingRefresh||st.status.busy||st.status.history?.length)showUpdate()
 if(st.view==='plot')scatter($('#scatter'),scatterAssets(st,l),t,[st.sym])
 if(st.sym)preview();else $('#preview').innerHTML=`<div class="padded"><h2>市场范围</h2><p>可跨市场筛选 ${st.data.assets.length} 项资产。</p>${CAT.slice(1).map(k=>kv(k,st.data.assets.filter(x=>x.category===k).length+' 项')).join('')}</div>`
 cleanPlots()
}
async function miniChart(){
 const s=st.sym,x=get(s),host=$('#mini')
 if(!host||!s)return
 try{
  const full=await detail(s)
  if(!host.isConnected||s!==st.sym)return
  const d=st.account?netCurve(st.account,x,st.history):sliceData(full,st.history,st.data.asOf)
  if(d.error){host.innerHTML=`<div class="netBlank">${esc(d.error)}</div>`;$('#miniYield').textContent='';return}
  const ret=st.account?d.final.roi*100:returnPct(d.values)
  lines(host,[{...d,name:x.name}],{format:n=>prices(n,st.cur)})
  $('#miniYield').innerHTML=`<span class="muted">${ranges.find(([i])=>i===st.history)[1]}${st.account?'税后':''}回报</span> <b class="${positive(ret)}">${pct(ret)}</b>`
 }catch{host.innerHTML='暂时无法读取走势。'}
}
function preview(){
 const x=get(st.sym),host=$('#preview')
 if(!host||!x)return
 const s=x.symbol,y=x.stats[st.term],why=y.rank?contributions(y,st.data.terms[st.term][2],labels(st.data,x))+caution(x,st.term):summary(x,st.term,st.cur)
 host.innerHTML=`<div class="between previewTop"><a href="#asset/${s}">${ident(x,44)}</a><div class="flex">${starBtn(x,19)}${tool('asset','打开完整分析','arrow-up-right','',symbolOf(x),20)}</div></div>
 <div class="priceLine"><strong>${prices(x.price,st.cur)}</strong><b class="${positive(x.daily)}">${x.daily?icon(x.daily>0?'trending-up':'trending-down',17):''}${pct(x.daily)}</b><small>当日</small></div>
 ${y.rank?fourScores(dimensions(y,st.data.terms[st.term][2])):''}
 ${netBrief(assetCash(st,x),st.cur,x.symbol)}<div class="between subchart"><span>${ymd(x.latest)} ${st.account?'可取金额':'收盘'}</span><span id="miniYield"></span></div>
 <div id="mini" class="plot mini"></div>${seg(ranges,st.history,'miniRange','价格区间','miniRange')}
 <div class="divider"></div>
 <div class="between"><h3>${TERM[st.term][0]}${st.account?'研究分':'综合分'}</h3><strong class="scoreBig">${fmt(y.score,1)}<small> / 100</small></strong></div>
 <p class="previewWhy">${esc(why)}分数用来比较过去的表现和现有资料，不能当作赚钱的几率。</p>
 <div class="riskText"><b>主要风险</b>${esc(x.risk)}</div>
 <div class="previewBtns">${btn('asset','完整分析 '+icon('arrow-right',16),'','primary',symbolOf(x))}${cmpBtn(x,true)}</div>`
 miniChart();cleanPlots()
}
function exportList(){
 const t=st.term,net=netRanks(st)
 csvFile('观澜-'+(net?'税后-':'')+TERM[t][0]+'-'+st.cur+'-'+st.data.asOf,[['代码','名称','市场','类别','行业','日期','货币','价格',...(net?[...netColumns(),...riskColumns]:[]),...exportColumns(st.data),net?'市场总回报%':'总回报%',net?'市场最大跌幅%':'最大跌幅%',net?'市场年化波动%':'年化波动%',net?'市场夏普比率':'夏普比率','简介','风险','来源','缺项原因'],...listed().map(x=>{
 const y=x.stats[t];return [x.symbol,x.name,MARKET[x.market],x.category,x.sector,x.latest,st.cur,x.price,...(net?[...netExport(net.by[x.symbol]),...riskExport(st,x)]:[]),...exportValues(y,st.data),y.ret,y.dd,y.vol,y.sharpe,x.about,x.risk,x.feed,y.issue]
 })]);toast('已导出当前列表。')
}
function fail(){
 main.innerHTML=`<div class="panel empty">${icon('database',32)}<h2>暂时读不到本机行情</h2><p>请确认观澜服务已启动，或重新更新数据。</p>${btn('retry','重新读取','refresh-cw','primary')} ${btn('data','查看更新状态','database')}</div>`
}
const pages={asset:'detail',compare:'compare',portfolio:'portfolio',methods:'info',data:'info',options:'options'}
const ctx={st,get,api,cached,detail,universe,main,go,modal,close,termPicker,starBtn,cmpBtn,quickList,searchBox,pickCompare,render,load,compareChange,exportList}
async function render(top=false){
 const id=++revision
 close();subpage=null
 const [route,code,target]=location.hash.slice(1).split('/')
 const next=Object.hasOwn(pages,route)||route==='watch'?route:'rank'
 if(['rank','watch'].includes(next)&&next!==st.previous){st.page=1;st.market='';st.cat='全部';st.sym='';st.previous=next}
 if(top)window.scrollTo(0,0)
 st.returning=st.route!==next||st.code!==code||!Object.is(st.target,Number(target))
 st.route=next;st.code=code;st.target=Number(target)
 renderNav();showTray()
 if(!st.data&&next!=='data'){fail();return}
 if(st.taxIssue&&next!=='data'){
  main.innerHTML=`<div class="panel empty"><h2>税后试算暂时无法更新</h2><p>${esc(st.taxIssue)}。可以保留设置并重试，也可以恢复统一榜。</p>${btn('retry','重新读取','refresh-cw','primary')} ${btn('data','数据与设置','database')} ${btn('taxOff','恢复统一榜')}</div>`
  return
 }
 if(!pages[next]){rank();return}
 if(next==='asset'&&!Object.hasOwn(st.by,code)){go('rank');return}
 document.title=(get(code)?.name||menu[next]||'数据与设置')+' · 观澜'
 if(top)main.innerHTML='<div class="loading">读取本机数据…</div>'
 try{
  const view=await import('./'+pages[next]+'.js')
  if(id!==revision)return
  subpage=view;await view.openPage({...ctx,valid:()=>id===revision})
 }catch(err){console.error(err);if(id===revision)fail()}
 cleanPlots()
}
async function load(c=st.cur,clear=false){
 const job=++seq
 if(clear)cache.clear()
 try{
  const [u,status]=await Promise.all([universe(c),api('status')])
  if(job!==seq)return
  Object.assign(st,{data:u,status,cur:c,by:Object.fromEntries(u.assets.map(x=>[x.symbol,x])),stale:u.asOf<status.today})
  await initCash(st,api)
  if(job!==seq)return
  for(const key of ['favorite','comp'])st[key]=st[key].filter(s=>Object.hasOwn(st.by,s))
  await render()
 }catch(err){console.error(err);if(st.data){toast('无法更新，继续显示上一次的数据。');renderNav()}else{st.by={};await render()}}
}
function refreshRank(){st.page=1;st.sym='';rank()}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-do]')
 if(!e.target.closest('.finder'))hideSearch()
 if(e.target===dialog&&!e.target.closest('.modal-head')){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}
 if(!b)return
 const {do:a,value:v,sym:s}=b.dataset
 if(['data','methods','portfolio','rank','watch'].includes(a)){go(a);return}
 switch(a){
 case 'tax':openTax(ctx,s);break
 case 'taxOff':disableTax(ctx);break
 case 'updateData':updateData();break
 case 'retry':load(st.cur,true);break
 case 'close':close();break
 case 'star':saveStar(s);break
 case 'compare':compareChange(s);break
 case 'goCompare':if(st.comp.length<2)pickCompare();else go('compare');break
 case 'clearCompare':st.comp=[];write('comparison',[]);render();break
 case 'addCompare':pickCompare();break
 case 'pickCompare':close();compareChange(s,true);if(st.route!=='compare'&&st.comp.length===2)go('compare');break
 case 'mobile-search':modal('搜索资产',searchBox('mobileFind')+'<div id="mobileList">'+quickList('')+'</div>');$('#mobileFind').focus();break
 case 'asset':hideSearch();close();go('asset/'+s);break
 case 'select':
  if(window.innerWidth<1020||s===st.sym){go('asset/'+s);return}
  st.sym=s;$$('[data-row]').forEach(row=>row.classList.toggle('selected',row.dataset.row===s));preview();break
 case 'miniRange':st.history=+v;$$('.miniRange button').forEach(el=>el.setAttribute('aria-pressed',el===b));miniChart();break
 case 'term':
  if(st.term===v)return
  st.lastTerm=st.term;st.term=v;st.history=TERM[v][4];st.page=1;st.sym='';render();break
 case 'view':st.view=v;st.page=1;rank();break
 case 'category':st.cat=v;refreshRank();break
 case 'sort':st.dir=st.sort===v?-st.dir:v==='dd'?1:-1;st.sort=v;refreshRank();break
 case 'resetFilter':st.market='';st.cat='全部';if(isWatch()&&!st.favorite.length)go('rank');else refreshRank();break
 case 'page':st.page=+v;rank();if($('.listPanel').getBoundingClientRect().top<0)$('.listPanel').scrollIntoView();break
 case 'csv':exportList();break
 default:Promise.resolve(subpage?.action?.(a,b,ctx)).catch(err=>{console.error(err);toast('数据读取失败，请稍后重试。')})
 }
})
document.addEventListener('change',e=>{
 const v=e.target.value
 if(e.target.id==='currency'){st.sym='';st.page=1;load(v)}
 if(e.target.id==='market'){st.market=v;refreshRank()}
})
document.addEventListener('input',e=>{
 if(e.target.id==='find')find(e)
 if(e.target.id==='mobileFind')$('#mobileList').innerHTML=quickList(e.target.value)
 if(e.target.id==='pick')$('#pickList').innerHTML=quickList(e.target.value,'pickCompare',st.comp,12)
})
document.addEventListener('focusin',e=>{if(e.target.id==='find')find(e);else if(!e.target.closest('.finder'))hideSearch()})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')hideSearch()
 if(e.key==='/'&&!dialog.open&&!e.ctrlKey&&!e.metaKey&&!e.target.matches('input,textarea,select')&&$('#find')){
  e.preventDefault();if($('#find').offsetWidth)$('#find').focus();else $('.mobileSearch').click()
 }
 if(e.target.id==='find'&&!$('#results').hidden){
  const options=$$('#results button')
  if(['ArrowUp','ArrowDown'].includes(e.key)&&options.length){
   e.preventDefault();searchIndex=(searchIndex+(e.key==='ArrowDown'?1:-1)+options.length)%options.length
   options.forEach((el,i)=>el.classList.toggle('focus',i===searchIndex));options[searchIndex].scrollIntoView({block:'nearest'})
  }
  if(e.key==='Enter')options[Math.max(0,searchIndex)]?.click()
 }
})
window.addEventListener('hashchange',()=>render(true))
load()
