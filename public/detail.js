import {$,$$,fmt,esc,prices,short,pct,signed,positive,day,dateNum,ymd,TERM,MARKET,CUR,colors,seg,tag,btn,icon,logo,ident,kv,metric,external,sliceData,normalize,ddCurve,returnPct,ranges,csvFile,gains,std,toast} from './base.js'
import {lines,legend,cleanPlots} from './charts.js'
import {historicalDistribution} from './machine.js'
import {spotRisk} from './sensitivity.js'
import {scoreCard,timingHTML,selectTrial,extraCards,exportColumns,exportValues} from './rating.js'
import {fourScores,dimensions,axisContent} from './asset-view.js'
import {assetCash,netStatement,netDrawdown,netCurve,netAssetChart,taxNotice,netExport,netColumns,embeddedCost,cashFlowCSV} from './net-view.js'
let activeAxis=1,assetKey=''
let chart='value',range=12,record=null,last=''
const table=(head,rows)=>`<div class="scroll"><table class="dataTable"><thead><tr>${head.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
const versus=(v,label)=>`<b class="${positive(v)}">${signed(v)} ${label}</b>`
function draw(){
 const {st,x,d,b,bName}=record,cur=st.cur
 if(st.account){
  const active=chart==='value',pack=netAssetChart(st,x,b,range,chart,bName)
  $('#accountPanel').innerHTML=`<div class="between"><h2>${active?'税后可取金额':'税后余额跌幅'}</h2>${seg([['value','税后余额'],['loss','下跌与恢复']],chart,'chart','图表内容')}</div>
  ${pack.error?taxNotice(pack,x.symbol):`<p>${pack.desc}</p>${legend(pack.series)}<div class="plot" id="account"></div>`}
  <div class="between chartBottom">${seg(ranges,range,'range','走势区间','periods')}<small>截至 ${st.data.asOf} · ${cur}</small></div>
  <p class="hint">每个点都按当天卖出试算，买入数量固定。交易费只在买入和假设卖出时各算一次，分红留作现金。</p>`
  if(!pack.error)lines($('#account'),pack.series,{format:n=>active?prices(n,cur):pct(n),area:true,axis:(a,n)=>active?fmt(a,n):fmt(a,n)+'%'})
  cleanPlots()
  return
 }
 const sets=[sliceData(d,range,st.data.asOf),b?sliceData(b,range,st.data.asOf):null].filter(Boolean)
 const series=sets.map((v,i)=>({dates:v.dates,values:chart==='value'?normalize(v.values,10000):ddCurve(v.values),name:i?bName:x.name,color:i?'#8796ab':colors[0]}))
 const active=chart==='value',y=x.stats[st.term]
 const value=k=>active?prices(k,cur):pct(k)
 const band=range===TERM[st.term][5]&&y.peak?[dateNum(y.peak),dateNum(y.trough)]:null
 const s=series[0],bench=series[1],delta=bench?returnPct(s.values)-returnPct(bench.values):null
 const desc=active?`各投入 ${prices(10000,cur,0)}，期末${esc(x.name)}为 <b>${value(s.values.at(-1))}</b>${bench?'，'+esc(bName)+' 为 '+value(bench.values.at(-1))+'。回报相差 '+versus(delta,'个百分点')+'。':'。'}`:
 `每一天都与此前的高点相比。${esc(x.name)}在这段时间从高点最多跌了 <b>${pct(-Math.min(...s.values),2,false)}</b>。`
 $('#accountPanel').innerHTML=`<div class="between"><h2>${active?'账户余额':'相对高点的跌幅'}</h2>${seg([['value','账户余额'],['loss','下跌与恢复']],chart,'chart','图表内容')}</div>
 <p>${desc}</p>${legend(series)}<div class="plot" id="account"></div>
 <div class="between chartBottom">${seg(ranges,range,'range','走势区间','periods')}<small>${day(s.dates[0])} 至 ${day(s.dates.at(-1))}</small></div>
 <p class="hint">${band?'浅红色区域标出从高点跌到最低点的区间。':''}${bench?esc(bName)+' 用作可交易的参照，走势包含产品费用，可能与指数有偏差。':''}均用${CUR[cur]}计价，按当地有效收盘日计入分红，未扣交易费用、换汇成本和个人税款。</p>`
 lines($('#account'),series,{format:value,area:true,band,axis:(a,n)=>active?fmt(a,n):fmt(a,n)+'%'})
 cleanPlots()
}
function drawdownText(y,cur){
 if(!y.rank)return ''
 const amount=10000*y.dd/100
 return `<h3>跌幅最大的一段</h3>
 <p>如果在 ${y.peak} 持有 ${prices(10000,cur,0)}，到 ${y.trough} 就剩 <b>${prices(10000-amount,cur)}</b>，少了 <b class="loss">${prices(amount,cur)}</b>。${y.recover?'到 '+y.recover+' 回到原来的高点，共用 '+(dateNum(y.recover)-dateNum(y.peak))+' 天。':'截至最近收盘，离原来的高点还差 '+pct(Math.abs(y.gap),2,false)+'。'}</p>
 <div class="metrics">${metric('从高点最多下跌',pct(-y.dd),'最大回撤','loss')}${metric('最差的一天',pct(y.worst),'','loss')}${metric('最好的一天',pct(y.best),'','gain')}${metric('上涨的天数',pct(y.up,1,false),y.n+' 次涨跌')}</div>`
}
function fundSection(f,x,ctx){
 const similar=ctx.st.data.assets.filter(v=>v.fund&&v.symbol!==x.symbol&&v.family===x.family)
 const hidden=f.scope==='top25'
 const expense=ctx.st.account?embeddedCost(ctx.st.account,x):Number.isFinite(x.fee)?`费率为每年 ${fmt(x.fee,4).replace(/0+$/,'').replace(/\.$/,'')}%。如果一年中平均持有 1 万元，按此估算约 ${fmt(100*x.fee)} 元。基金已从净值中扣除费用。`:'费用资料暂缺。'
 return `<h2>费用与实际持仓</h2><p>${expense}</p>
 ${kv('费用资料',external(f.feeUrl,f.feeSource||'公开资料'))}${kv(f.feeAsOf?'费率日期':'最近核对',ymd(f.feeAsOf||f.feeFetchedAt))}
 ${x.duration?kv('利率上升 1 个百分点的估计影响',pct(-x.duration)+' · 假设其他条件相同'):''}
 ${f.holdings?.length?`<h3 class="blockHead">主要持仓</h3><p class="hint">${ymd(f.asOf)} · ${hidden?'公开摘要只含可识别的前 25 项':'取发行商文件中可识别的正持仓'}，合计覆盖 ${pct(f.coverage,2,false)}。下表列出前 ${f.holdings.length} 项。</p>
 ${table(['资产','代码','占基金比例'],f.holdings.map(([s,n,a])=>[esc(n),esc(s),pct(a,3,false)]))}
 <div class="links">${external(f.url,f.source+' · 持仓来源')}${btn('holdingsCSV','导出已披露持仓','download','ghost')}</div>`:
 `<p class="hint">${f.scope==='commodity'?'产品主要持有实物或通过合约交易，未取得可比的逐项头寸。':'没有足够的公开持仓资料。'} ${external(f.url,f.source||'产品资料')}</p>`}
 ${similar.length?`<h3 class="blockHead">相同或相近的投资方向</h3>${similar.map(z=>kv(`<a href="#asset/${z.symbol}">${esc(z.name)} · ${z.symbol}</a>`,pct(z.fee,3,false)+' / 年')).join('')}`:''}`
}
function companySection(f,x){
 if(!f?.period)return `<h2>交易信息</h2><p>${x.market==='CR'?'每天按世界时 00:00 至次日 00:00 的现货成交记录取收盘价。周末也会交易，其他市场休市时，汇率沿用最近一次公布值。':'暂时没有可比的公司报表。'}</p>`
 const no='未披露可比数据'
 return `<h2>公司经营情况</h2><p>${f.pb>0?'每 1 元账面净资产，当前股价相当于 '+fmt(f.pb)+' 元。':'每股净资产暂不适合用来比价。'}${f.roe!=null?'在最近一份完整年报里，每 100 元平均股东权益对应 '+fmt(f.roe)+' 元净利润。':''}</p>
 ${kv('股价相当于每股净资产的倍数 · 市净率',f.pb>0?fmt(f.pb)+' 倍':'—')}
 ${kv('每股净资产 · '+ymd(f.bookDate),prices(f.bookPerShare,f.bookCurrency||x.ccy))}
 ${kv('净利润占平均股东权益的比例',pct(f.roe,2,false))}
 ${kv('营业利润占平均股东权益的比例',f.profitability==null?no:pct(f.profitability,2,false))}
 ${kv('一年内总资产的变化',pct(f.growth))}
 ${kv('财年截止日',f.period)}${f.filing?kv('披露日期',f.filing):''}
 <details><summary>报表口径和资料来源</summary><p>${esc(f.note||'营业利润和净利润取最近完整财年。每股净资产使用最近可用的股东权益和股数，由于双方公布时间可能不同，所得数值为估算。')}</p>
 <div class="links">${external(f.source,f.cik?'美国 SEC · 公司报表':'年度财务资料')}${external(f.balanceSource,'资产负债表')}${external(f.bookSource,'每股净资产')}${external(f.fxSource,'报表汇率')}</div></details>`
}
function sourceDetail(x,d,ctx){
 const {st,cmpBtn,get}=ctx,s=d.source||{},c=st.cur,bench=get(x.bench)
 const vol=x.dailyVolume?short(x.dailyVolume)+' '+x.ccy:'未取得可靠成交额'
 return `<h2>价格与数据来源</h2><p>${esc(x.english)}</p>
 ${kv('交易场所',esc(x.exchange)+' · '+x.ccy)}${kv('当地收盘价格 · '+ymd(x.latest),prices(x.close,x.ccy))}
 ${x.ccy!==c?kv('1 '+x.ccy+' 换算',fmt(x.fx,6)+' '+c):''}
 ${kv('最小数量',Number(x.lot).toLocaleString('en-US',{maximumFractionDigits:9})+(x.minUSD?' · 至少 '+x.minUSD+' 美元':''))}
 ${kv('近 20 次交易日的成交额中位数',vol)}
 ${kv('行情记录',x.first+' 起 · '+x.n+' 天')}
 ${kv('比较对象',esc(record.bName)+' · '+esc(x.bench))}
 ${bench?.fee!=null?kv('对照产品年费率',pct(bench.fee,3,false)):''}
 <div class="links">${external(s.url,x.feed+' · 行情')}${external(s.secondaryUrl,'补充行情')}${external(s.lotUrl||s.lotURL,'交易单位')}${external(st.data.method.rates.url,'现金基准')}</div>
 <p class="hint">${esc(st.account?'统一研究分使用含分红的价格。税后到手金额用拆股调整后的收盘计算，现金分配另计。'+(s.note||''):s.note||'使用实际收盘记录，收益按经拆股和分红调整的价格计算。')}${x.market==='CR'?'全天交易。最小金额和数量以报价交易场所最新规则为准。':''}</p>
 <div class="flex blockHead">${btn('pricesCSV','导出历史记录','file-down')}${bench?cmpBtn(bench,true):''}</div>${bench?`<p class="hint">可将对照产品 ${bench.symbol} 加入对比。</p>`:''}`
}
export async function openPage(ctx){
 const {st,main,termPicker,get,starBtn,cmpBtn,detail,valid}=ctx,x=get(st.code),y=x.stats[st.term],t=st.term,c=st.cur
 if(last!==x.symbol+t){range=TERM[t][4];chart='value';last=x.symbol+t}
 const [d,b,cat]=await Promise.all([detail(x.symbol),detail(x.bench).catch(()=>null),ctx.api('listed').catch(()=>({items:[]}))])
 const chain=cat.items.find(item=>item.asset===x.symbol)
 const opLink=x.market==='CR'?(['BTC-USD','ETH-USD'].includes(x.symbol)?x.symbol.slice(0,3):''):chain&&(chain.count||chain.series)?x.symbol:''
 if(!valid())return
 const bName=get(x.bench)?.name||st.data.extra[x.bench]||x.bench
 if(assetKey!==x.symbol){activeAxis=1;assetKey=x.symbol}
 record={x,y,d,b,bName,st}
 main.innerHTML=`<a class="back" href="#${st.previous}">${icon('arrow-left',16)} 返回${st.previous==='watch'?'我的自选':'资产排行'}</a>
 <div class="between pageHead detailHead"><div class="flex">${logo(x,52)}<div><h1>${esc(x.name)}</h1><div class="subtitle">${x.symbol} · ${MARKET[x.market]} · ${esc(x.sector)} · ${ymd(x.latest)} 收盘</div></div></div><div class="flex">${starBtn(x,20)}${cmpBtn(x,true)}${opLink?`<a class="btn" href="#options/${opLink}">${chain&&!chain.count?'期权名录':'查看期权'} ${icon('arrow-right',15)}</a>`:''}${btn('portfolio','配置组合','chart-pie','primary')}</div></div>
 <div class="stack"><section class="panel padded">
 <div class="between"><div class="priceLine compactPrice"><strong>${prices(x.price,c)}</strong><b class="${positive(x.daily)}">${pct(x.daily)}</b><small>当日 · ${c}</small></div>${termPicker()}</div>
 ${fourScores(dimensions(y,st.data.terms[t][2]),activeAxis)}
 ${st.account?netStatement(assetCash(st,x),x.symbol,TERM[t][2]+' · 税后净回报'):''}
 <div class="between axisIntro"><p>${esc(x.about)}</p>${y.rank?tag(TERM[t][0]+(st.account?'研究分 ':'综合分 ')+fmt(y.score,1)+' · 第 '+y.rank+' 名','blue'):''}</div>
 <div id="axisReader" aria-live="polite">${axisContent(x,d,st.data,t,activeAxis,st)}</div>
 </section>
 <div class="wideSide"><section class="panel padded"><div id="accountPanel"></div>${y.rank?'<div class="divider"></div>'+ (st.account?netDrawdown(st,x):drawdownText(y,c)):''}</section>
 <section class="panel padded">${scoreCard(ctx,x,y,d)}</section></div>
 ${timingHTML(x,t,c,d,st)}
 ${extraCards(st.data,x,t,d,st)}
 ${spotRisk(x,c,st.account)}
 <div class="dual"><section class="panel padded">${x.fund?fundSection(d.fund,x,ctx):companySection(d.fact,x)}</section>
 <section class="panel padded">${sourceDetail(x,d,ctx)}</section></div>
 ${y.rank?'<section class="panel padded" id="historyOnly"></section>':''}</div>`
 draw()
 if(y.rank)historicalDistribution($('#historyOnly'),{...sliceData(d,TERM[t][5],st.data.asOf),name:x.name,unit:CUR[c]+'计价 · '+x.feed})
}
export async function action(a,b,ctx){
 const {st,x,d}=record
 if(a==='axis'){
  activeAxis=+b.dataset.value
  $$('[data-do="axis"]').forEach(el=>el.setAttribute('aria-pressed',String(el===b)))
  $('#axisReader').innerHTML=axisContent(x,d,st.data,st.term,activeAxis,st)
 }
 if(a==='range'){range=+b.dataset.value;draw()}
 if(a==='chart'){chart=b.dataset.value;draw()}
 if(a==='cashCSV'&&st.account){
  const z=assetCash(st,x)
  if(!z?.rank)return toast(z?.error||'暂无可导出的流水')
  return csvFile(x.symbol+'-资金流水-'+st.cur+'-'+z.from+'-'+z.to,cashFlowCSV(z))
 }
 if(a==='pricesCSV'&&st.account){
  const z=netCurve(st.account,x,range)
  if(z?.error)return toast(z.error)
  return csvFile(x.symbol+'-税后-'+st.cur,[['日期','可取金额 '+st.cur,'扣费前盈亏','过程费用','税款','净回报%'],...z.dates.map((dt,i)=>[day(dt),z.values[i],z.gross[i],z.charges[i],z.taxes[i],100*(z.values[i]/st.account.amount-1)])])
 }
 if(a==='pricesCSV')csvFile(x.symbol+'-'+st.cur,[['日期','调整后价值 '+st.cur,'本地收盘 '+x.ccy,'本地复权 '+x.ccy],...d.dates.map((v,i)=>[day(v),d.values[i],d.native[i],d.adjusted[i]])])
 if(a==='readTrial')selectTrial(b,ctx.main,x,d,st.term,st.cur,st)
 if(a==='peers')csvFile('评分明细-'+st.term+'-'+st.cur,[['代码','名称',...(st.account?netColumns():[]),...exportColumns(st.data)],...st.data.assets.filter(z=>z.stats[st.term].rank).map(z=>[z.symbol,z.name,...(st.account?netExport(assetCash(st,z)):[]),...exportValues(z.stats[st.term],st.data)])])
 if(a==='holdingsCSV'){const data=await ctx.cached('holdings');if(!data[x.symbol])return toast('暂时没有持仓记录。');csvFile(x.symbol+'-持仓',[['代码','名称','权重%'],...data[x.symbol]])}
}
