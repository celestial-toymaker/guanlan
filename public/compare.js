import {$,$$,btn,tool,icon,tag,logo,ident,esc,pct,fmt,positive,prices,ymd,dateNum,day,TERM,CUR,MARKET,colors,seg,kv,metric,normalize,ddCurve,returnPct,clamp,lookup,compareParts,sliceData,ranges,write,csvFile,external,toast} from './base.js'
import {legend,lines,cleanPlots,resize,scatter} from './charts.js'
import {assetCash,adjustedRisk,netCurve,drawdownAfter,netExport,netColumns,taxNotice,riskColumns,riskExport} from './net-view.js'
let rec,mode='balance',period=12,pair=[0,1],termKey=''
export function sharedHoldings(items,holdings,weights=null){
 const map=new Map()
 items.forEach((x,i)=>{
  const list=holdings[x.symbol]||(!x.fund&&x.market!=='CR'?[[x.symbol,x.name,100]]:[])
  for(const [sym,n,w] of list){
   if(w<=0||!sym)continue
   const k=sym.toUpperCase().replace('BRK.B','BRK-B')
   if(!map.has(k))map.set(k,{sym:k,n,each:items.map(()=>0)})
   map.get(k).each[i]+=w
  }
 })
 return [...map.values()].filter(v=>v.each.filter(w=>w>0).length>=2).map(v=>({...v,total:v.each.reduce((a,w,i)=>a+w*(weights?weights[i]:1/items.length),0)})).sort((a,b)=>b.total-a.total)
}
export function weekPairs(series,end){
 const output=[]
 for(let j=103;j>=0;j--){
  const b=end-j*7,a=b-7
  const pair=series.map(d=>{
   const i=lookup(d,a),k=lookup(d,b)
   if(a-d.dates[i]>6||b-d.dates[k]>6||d.dates[i]>a)return null
   return 100*(d.values[k]/d.values[i]-1)
  })
  if(pair.every(Number.isFinite))output.push([pair[0],pair[1],day(b)])
 }
 return output
}
function weeklyScatter(host,points,names){
 resize(host,()=>{
  const w=host.clientWidth,h=host.clientHeight,L=44,R=w-28,T=15,B=h-42
  if(!w)return
  const bound=Math.max(2,Math.ceil(Math.max(...points.flatMap(p=>p.slice(0,2).map(Math.abs)))/2)*2)
  const X=x=>(R+L)/2+(R-L)*x/(2*bound),Y=y=>(B+T)/2-(B-T)*y/(2*bound)
  const axis=[-bound,-bound/2,0,bound/2,bound].map(v=>`<line x1="${X(v)}" y1="${T}" x2="${X(v)}" y2="${B}" stroke="${v?'#e6eaf2':'#aeb8cc'}"/><line x1="${L}" y1="${Y(v)}" x2="${R}" y2="${Y(v)}" stroke="${v?'#e6eaf2':'#aeb8cc'}"/><text x="${X(v)}" y="${B+18}" text-anchor="middle">${v}%</text><text x="${L-6}" y="${Y(v)+3}" text-anchor="end">${v}%</text>`).join('')
  const dots=points.map(([a,b,d])=>`<circle cx="${X(a)}" cy="${Y(b)}" r="3.6" opacity=".78" fill="${a<0&&b<0?'#d54f54':colors[0]}" stroke="#fff" stroke-width=".7"><title>${d} · ${names[0]} ${pct(a)} · ${names[1]} ${pct(b)}</title></circle>`).join('')
  host.innerHTML=`<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}"><rect x="${L}" y="${Y(0)}" width="${X(0)-L}" height="${B-Y(0)}" fill="#fff1f1"/>${axis}${dots}<text x="${X(0)}" y="${h-3}" text-anchor="middle">${names[0]} 周涨跌</text><text x="${L+7}" y="${T+14}">${names[1]} 周涨跌</text></svg>`
 })
}
function table(cols,rows){
 return `<div class="scroll"><table class="dataTable"><thead><tr>${cols.map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}
function netPlots(){
 const {st,items}=rec,a=st.account,c=st.cur,value=mode==='balance'
 const sets=items.map((x,i)=>({...netCurve(a,x,period),name:x.symbol,color:colors[i]}))
 const series=sets.filter(p=>!p.error).map(p=>({...p,values:value?p.values:drawdownAfter(p.values,a.amount)}))
 $('#performance').innerHTML=`<div class="between"><h2>${value?'各投 '+prices(a.amount,c)+' 后能取回的钱':'税后金额从高点下跌的幅度'}</h2>${seg([['balance','税后余额'],['decline','下跌与恢复']],mode,'cmpMode','图表类型')}</div>
 ${series.length?legend(series)+'<div class="plot" id="multi"></div>':''}
 <div class="between chartBottom">${seg(ranges,period,'cmpPeriod','走势区间','periods')}<small>截至 ${st.data.asOf} · ${CUR[c]}计价</small></div>
 <div class="metrics">${series.map(p=>metric(p.name,value?prices(p.values.at(-1),c):pct(Math.min(...p.values)),value?'税后回报 '+pct(p.final.roi*100):'最大跌幅',positive(value?p.final.roi:-1))).join('')}</div>
 ${sets.filter(v=>v.error).map(v=>taxNotice({error:v.name+' · '+v.error},v.name)).join('')}
 <p class="hint">各算一笔完整的投资。按实际可买数量持有至图中各日，分红留作现金，已扣交易、换汇、持有、转账费用和税款。下方相关性与持仓重合度只看市场走势和公开持仓。</p>`
 if(series.length)lines($('#multi'),series,{area:false,format:v=>value?prices(v,c):pct(v),axis:(v,n)=>fmt(v,n)+(value?'':'%')})
 cleanPlots()
}
function comparePlots(){
 if(rec.st.account)return netPlots()
 const {items,ds,st}=rec,c=st.cur
 const parts=ds.map((d,i)=>({...sliceData(d,period,st.data.asOf),name:items[i].symbol}))
 const value=mode==='balance'
 const series=parts.map(p=>({...p,values:value?normalize(p.values,10000):ddCurve(p.values)}))
 $('#performance').innerHTML=`<div class="between"><h2>${value?'期初各投 '+prices(10000,c,0):'从高点下跌的幅度'}</h2>${seg([['balance','账户余额'],['decline','下跌与恢复']],mode,'cmpMode','图表类型')}</div>${legend(series)}<div class="plot" id="multi"></div>
 <div class="between chartBottom">${seg(ranges,period,'cmpPeriod','走势区间','periods')}<small>截至 ${st.data.asOf} · ${CUR[c]}计价</small></div>
 <div class="metrics">${parts.map((p,i)=>metric(p.name,value?prices(series[i].values.at(-1),c):pct(Math.min(...series[i].values)),value?'累计回报 '+pct(returnPct(p.values)):'最大跌幅',positive(value?returnPct(p.values):-1))).join('')}</div>
 <p class="hint">各用区间起始日当天或之前最近的收盘价计算。按分红再投入处理，未扣个人交易费、换汇费和税款。跨市场收盘时间不同。</p>`
 lines($('#multi'),series,{area:false,format:v=>value?prices(v,c):pct(v),axis:(v,n)=>fmt(v,n)+(value?'':'%')})
 cleanPlots()
}
function pairsHTML(){
 const {items,matrix,st,ds,holdings}=rec
 const [i,j]=pair,x=items[i],y=items[j]
 const {corr,common}=compareParts(x,y,matrix)
 const points=weekPairs([ds[i],ds[j]],dateNum(st.data.asOf))
 const falling=points.filter(([a,b])=>a<0&&b<0).length
 const matrixGrid=items.map((a,k)=>[a.symbol,...items.map((b,t)=>{
  const n=compareParts(a,b,matrix).corr
  if(k===t)return '<span class="diag">'+(n<-1?'—':'1.00')+'</span>'
  return `<button data-do="pair" data-values="${k},${t}" aria-label="对比 ${a.symbol} 和 ${b.symbol}" style="background:rgba(${n<0?'181,106,39':'42,104,240'},${Math.abs(n)*.17+.035})" class="${i===k&&j===t?'on':''}">${n<-1?'—':fmt(n,2)}</button>`
 })])
 const symbolList=items.map(a=>a.symbol)
 const a=ds[i].fund,b=ds[j].fund
 const alternatives=st.data.assets.filter(z=>(!st.account||assetCash(st,z)?.rank)&&z.fund&&z.holdingDate&&z.category===x.category&&!symbolList.includes(z.symbol)&&z.family!==x.family&&z.stats[st.term]?.rank).map(z=>({z,...compareParts(x,z,matrix)})).filter(k=>k.corr>=-1&&k.common<common&&k.corr<corr).sort((a,b)=>st.account?assetCash(st,a.z).rank-assetCash(st,b.z).rank:b.z.stats[st.term].score-a.z.stats[st.term].score).slice(0,3)
 const paired=!!(holdings[x.symbol]||!x.fund&&x.market!=='CR')&&!!(holdings[y.symbol]||!y.fund&&y.market!=='CR')&&(x.fund||y.fund)
 const shared=sharedHoldings(items,holdings)
 const compared=`<strong>${x.symbol} 与 ${y.symbol}</strong>`
 $('#pairView').innerHTML=`<div class="dual"><section class="panel padded"><h2>一起涨跌的程度</h2>
 <p>${compared} 在可比较的 ${points.length} 周里，有 <b class="loss">${falling} 周一起下跌</b>。${corr>=-1?'两者的周回报相关系数是 '+fmt(corr,2)+'。':'共同数据不足 99 周，暂不计算相关系数。'}</p>
 <div class="heatmap">${table(['周回报',...symbolList],matrixGrid)}</div>
 <p class="hint">选中方格查看对应的两项。越接近 1，涨跌步调越一致。接近 0，直线关系越弱。负数表示更常往相反方向变动。</p>
 <details><summary>每周的取价和计算方式</summary><p>从 ${st.data.asOf} 每次往前推 7 天，各取当周最后一条有效收盘价。对两边都有记录的周涨跌幅，分别减去均值，再算两列乘积之和，除以各自离差平方和的平方根之积。这里使用近 104 周的皮尔逊相关系数。</p></details>
 </section><section class="panel padded"><h2>每个点代表一周</h2><p class="hint">红色的 ${falling} 个点表示这两项当周都下跌。其余为蓝色。</p><div class="plot" id="weekly"></div></section></div>
 <section class="panel padded"><div class="between"><h2>共同持有的资产</h2>${shared.length?btn('overlapCSV','导出明细','download'):''}</div>
 <p>${compared}${paired?' 在已披露的记录中有 '+pct(common,2,false)+' 的持仓重合。对每项相同持仓，按两边较小的占比相加。':' 没有可用于核算持仓重合度的两份明细。'}</p>
 <p class="hint">${ds.map((d,k)=>d.fund?.holdings?.length?`${symbolList[k]} · ${ymd(d.fund.asOf)}，${d.fund.scope==='top25'?'仅前 25 项摘要':'发行商记录'}覆盖 ${pct(d.fund.coverage,2,false)}`:null).filter(Boolean).join('。')} 部分持仓未披露，实际重合可能更多。不同日期的持仓也可能已经变化。</p>
 ${shared.length?`<div class="blockHead">${table(['共同资产',...symbolList,'等额合并占比'],shared.slice(0,12).map(v=>[esc(v.n)+' · '+esc(v.sym),...v.each.map(p=>p?pct(p,2,false):'—'),pct(v.total,2,false)]))}</div><p class="hint">假设给每项投资分配相同金额，按代码匹配。共 ${shared.length} 项相同记录，这里列出前 ${Math.min(12,shared.length)} 项。</p>`:'<p class="hint">现有记录里没有找到相同代码。</p>'}
 ${x.fund&&paired&&alternatives.length?`<h3 class="blockHead">和 ${x.symbol} 重复较少的同类备选</h3>${alternatives.map(({z,common,corr})=>`<div class="alternative"><a href="#asset/${z.symbol}">${ident(z,32)}</a><span>已知重合 ${pct(common,2,false)} · 相关系数 ${fmt(corr,2)}${st.account?' · 税后回报 '+pct(assetCash(st,z).ret):''}</span>${btn('replace','替换 '+y.symbol,'arrow-right-left','',`data-sym="${z.symbol}"`)}</div>`).join('')}`:''}
 </section>`
 rec.shared=shared;weeklyScatter($('#weekly'),points,[x.symbol,y.symbol]);cleanPlots()
}
export function compareSummary(items,t,c){
 if(items.some(v=>!v.stats[t].rank))return '有项目暂缺可比较数据。'
 const best=[...items].sort((a,b)=>b.stats[t].ret-a.stats[t].ret)
 const safe=[...items].sort((a,b)=>a.stats[t].dd-b.stats[t].dd)
 const name=x=>x.name.replace(/\s*ETF$/,'基金')+'（'+x.symbol+'）'
 const cash=v=>fmt(v,2)+' '+CUR[c]
 const goal=best[0].stats[t].ret
 const equal=best.at(-1).stats[t].ret===goal
 return `${{short:'三个月前',mid:'一年前',long:'三年前'}[t]}每项各投 1 万${CUR[c]}。${best.map(x=>name(x)+'现在有 '+cash(10000+100*x.stats[t].ret)).join('，')}。${equal?'余额相同。':best[0].name.replace(/\s*ETF$/,'基金')+(goal>0?'赚得最多。':'亏得最少。')}再单算一笔。看${TERM[t][3]}里各自跌得最厉害的那一段，假如在各自的高点都有 1 万${CUR[c]}，到低点时，${safe.map(x=>x.symbol+' 少了 '+cash(x.stats[t].dd*100)).join('，')}。${safe.at(-1).stats[t].dd===safe[0].stats[t].dd?'跌幅一样。':safe[0].name.replace(/\s*ETF$/,'基金')+'跌得最少。'}`
}
export function personalComparison(items,st){
 const t=st.term,c=st.cur,a=st.account
 const rows=items.map(x=>({x,v:assetCash(st,x),risk:adjustedRisk(a,x,TERM[t][5])}))
 const available=rows.filter(l=>l.v?.rank).sort((p,q)=>q.v.balance-p.v.balance)
 const money=n=>prices(n,c)
 const cell=(name,f,field='v')=>[name,...rows.map(r=>r[field]?.error?'—':f(r[field]))]
 const max=available[0],min=available.at(-1),spread=available.length?max.v.balance-min.v.balance:0
 const line=available.length>1?`${TERM[t][2]}每项各投 ${money(a.amount)}。${spread<1e-6?'扣掉所有已知税费，收回的钱一样多。':max.x.symbol+' 可取 '+money(max.v.balance)+'，比 '+min.x.symbol+' 多 '+money(spread)+'。'}`:'能试算的资产不足两项，暂不比较高低。'
 return `<p class="callout">${esc(line)}</p>${table(['每笔独立计算',...items.map(x=>x.symbol)],[
  cell('税后榜名次',v=>v.rank||'—'),cell(TERM[t][2]+'税后回报',v=>`<b class="${positive(v.ret)}">${pct(v.ret)}</b>`),
  cell('可取金额',v=>money(v.balance)),cell('净盈亏',v=>money(v.profit)),cell('扣费前盈亏',v=>money(v.gross)),
  cell('其中现金分配',v=>money(v.dividends)),cell('过程费用',v=>money(v.costs)),cell('税款',v=>money(v.tax)),
  cell('未投入的现金',v=>money(v.idle)),cell(TERM[t][3]+'最大跌幅',v=>pct(v.dd),'risk'),cell('税后余额的年化波动',v=>pct(v.vol,2,false),'risk'),cell('从高点到低点少了',v=>money(v.peak-v.low),'risk'),cell('回到此前高点',v=>v.recover||'尚未恢复','risk')
 ])}
 ${rows.filter(r=>r.v.error||r.risk.error).map(r=>taxNotice({error:r.x.symbol+' · '+(r.v.error||r.risk.error)},r.x.symbol)).join('')}
 <div class="between"><p class="hint">单项对比各自使用同一笔本金和相同的免税额度。一起持有时到配置组合查看，免税额和固定费用合并计算。</p>${btn('cmpTaxCSV','导出税后对比','download','ghost')}</div>`
}
export async function openPage(ctx){
 const {st,main,get,valid,detail,cached,termPicker}=ctx,items=st.comp.map(get),t=st.term
 if(termKey!==t){termKey=t;period=TERM[t][4]}
 const top=`<div class="between pageHead"><div><h1>资产对比</h1><div class="subtitle">选择 2–4 项 · ${ymd(st.data.asOf)} · ${CUR[st.cur]}计价</div></div><div class="flex">${items.length?btn('clearCompare','清空','rotate-ccw','ghost'):''}${items.length<4?btn('addCompare','添加资产','plus','primary'):''}</div></div>
 <div class="compareCards">${items.map((x,i)=>`<div class="panel compareCard"><div class="between"><a href="#asset/${x.symbol}">${ident(x,36)}</a>${tool('compare','移除 '+x.symbol,'x','',`data-sym="${x.symbol}"`)}</div><div class="between"><b style="color:${colors[i]}">${st.account?'税后 '+pct(assetCash(st,x).ret):fmt(x.stats[t].score,1)+' 分'}</b><span>${prices(x.price,st.cur)}</span></div></div>`).join('')}${items.length<4?`<button class="addCard" data-do="addCompare">${icon('circle-plus',21)} 选择资产</button>`:''}</div>`
 if(items.length<2){
  main.innerHTML=top+`<section class="panel padded"><h2>常用对比</h2><p>选一组直接查看，也可以按名称和代码添加。</p><div class="examples">${[['SPY','VTI','美国大盘与全市场'],['SCHD','VIG','两种美股红利策略'],['VT','BND','全球股票与美国债券'],['GLD','BTC-USD','黄金与比特币']].map(([a,b,title])=>`<button data-do="example" data-values="${a},${b}"><div>${logo(get(a),33)}${logo(get(b),33)}</div><b>${title}</b><small>${a} · ${b}</small></button>`).join('')}</div></section>`
  return
 }
 const [ds,matrix,holdings]=await Promise.all([Promise.all(items.map(x=>detail(x.symbol))),detail('matrix'),cached('holdings')])
 if(!valid())return
 rec={items,matrix,ds,holdings,st}
 const stats=items.map(x=>x.stats[t])
 const cells=(name,fn)=>[name,...items.map((x,i)=>fn(x,stats[i]))]
 main.innerHTML=top+`<div class="stack"><section class="panel padded"><div class="between"><h2>表现与风险</h2>${termPicker()}</div>
 ${st.account?personalComparison(items,st)+'<details><summary>公开市场数据和研究分 · 未计个人税费</summary>':`<p class="callout">${esc(compareSummary(items,t,st.cur))}</p>`}${table(['同币种比较',...items.map(x=>x.symbol)],[
 cells('综合分 / 100',(x,y)=>fmt(y.score,1)),cells('全榜名次',(x,y)=>y.rank||'—'),
 cells(TERM[t][2]+'回报',(x,y)=>`<b class="${positive(y.ret)}">${pct(y.ret)}</b>`),cells(TERM[t][3]+'最大跌幅',(x,y)=>pct(-y.dd)),
 cells('高点 1 万时少了',(x,y)=>prices(y.dd*100,st.cur)),cells('回到原高点',(x,y)=>y.recover||'尚未恢复'),
 cells('年化波动',(x,y)=>pct(y.vol,2,false)),cells('相对现金的回报 / 波动',(x,y)=>fmt(y.sharpe,3)),
 cells('基金年费率',x=>x.fee==null?'—':pct(x.fee,4,false)),cells('所在市场',x=>MARKET[x.market])
 ])}<details><summary>六项得分明细</summary>${table(['计入总分',...items.map(x=>x.symbol)],[
 ...st.data.policy.labels.map((v,i)=>cells(v+' / '+st.data.terms[t][2][i],(x,y)=>fmt(y.parts?.[i]*st.data.terms[t][2][i]/100,2))),
 cells('买入后超过同期利息的次数',(x,y)=>y.rank?y.wins+' / '+y.trials:'—'),
 cells('最差 5% 的日子平均亏损',(x,y)=>pct(y.tail,2,false)),
 cells('改动比重后的名次',(x,y)=>y.rank?y.minRank+' – '+y.maxRank:'—'),
 cells('有资料支持的比重',(x,y)=>pct(y.support,1,false))
 ])}</details>${st.account?'</details>':''}<details><summary>每项投资的用途和主要风险</summary>${items.map(x=>`<p><b>${esc(x.name)}</b>　${esc(x.about)}${esc(x.risk)}</p>`).join('')}</details></section>
 <section class="panel padded" id="performance"></section><div class="stack" id="pairView"></div></div>`
 pair=[0,1];comparePlots();pairsHTML()
}
export function action(a,b,ctx){
 const {st,render}=ctx
 if(a==='example'){st.comp=b.dataset.values.split(',');write('comparison',st.comp);render()}
 if(a==='cmpMode'){mode=b.dataset.value;comparePlots()}
 if(a==='cmpPeriod'){period=+b.dataset.value;comparePlots()}
 if(a==='pair'){pair=b.dataset.values.split(',').map(Number);pairsHTML()}
 if(a==='replace'){st.comp[pair[1]]=b.dataset.sym;write('comparison',st.comp);render()}
 if(a==='cmpTaxCSV'&&st.account)csvFile('税后对比-'+st.cur+'-'+st.data.asOf,[['代码','名称',...netColumns(),...riskColumns],...rec.items.map(x=>[x.symbol,x.name,...netExport(assetCash(st,x)),...riskExport(st,x)])])
 if(a==='overlapCSV')csvFile('共同持仓-'+st.data.asOf,[['代码','名称',...st.comp,'等额合计%'],...rec.shared.map(s=>[s.sym,s.n,...s.each,s.total])])
}
