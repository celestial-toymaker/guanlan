import {$,CUR,SIG,fmt,signed,pct,esc,clamp,day,gains,mean,std,kv,metric,external,icon,tag,prices,positive} from './base.js'
import {resize} from './charts.js'
import {h,phi,price,dayChange,TOTAL,paths,batch,travel,distribution,sliderSpecs,changeSlider,boardTrial} from './pricing.js'
const ink='#172942',muted='#64758d',blue='#215ede',gray='#788faa',line='#dfe6f0',pale='#eaf1ff'
const field=(key,val='')=>`<b data-k="${key}">${val}</b>`
const pairRows=[
 ['年波动率',p=>pct(p.sigma*100,2,false)],['平均碰撞次数',p=>fmt(p.m,4)],['每过一天少碰的次数',p=>fmt(p.density,5)],['期权价格 · 元',p=>fmt(p.C,6)],
 ['跟着标的涨多少 · Delta',p=>fmt(p.delta,6)],['跟涨幅度的变化 · Gamma / 元',p=>fmt(p.gamma,6)],['一天的价格变化速度 · Theta 元 / 天',p=>fmt(p.theta,6)],
 ['波动率升一个百分点 · Vega 元',p=>fmt(p.vega,6)],['利率升一个百分点 · Rho 元',p=>fmt(p.rho,6)],['过完一天的实际价差 · 元',p=>fmt(dayChange(p),6)]
]
export function machineTable(A,B){
 return `<div class="scroll"><table class="dataTable"><thead><tr><th>每单位标的</th><th>A · 100 天</th><th>B · 25 天</th></tr></thead><tbody>${pairRows.map(([label,f])=>`<tr><td>${label}</td><td>${f(A)}</td><td>${f(B)}</td></tr>`).join('')}</tbody></table></div>`
}
export function narrative(A,B){
 return `今天股价 100 元。买下这份权利，到期股价涨到 110 元，你仍能花 100 元买。跌到 90 元，你可以不买。股价越有机会涨得高，这份权利就越值钱。A 还能等 100 天。B 只能等 25 天，但股价每天起伏大得多。两头正好抵消，今天这份权利都值 ${fmt(A.C,4)} 元。图里用钉板的长短表示还要等多久。球碰一次钉子，就往左或往右走一步。B 的板只有四分之一长，钉子却密四倍，球一路碰的次数相同，两堆球就一样宽。一天过去，两块板缩短一样长，B 少掉的碰撞机会是 A 的四倍。其他条件不变，此刻 B 这份权利降价的速度是 A 的四倍。B 过一天就降到 ${fmt(price(24,B.sigma).C,4)} 元，A 得过四天。`
}
function mathNotes(A,B){
 return `<details><summary>精确数值、公式与落球误差</summary>${machineTable(A,B)}
 <p>按 365 天计一年。假设标的不分红，持有人只能在到期日按 100 元买入一份。每个例子均从价格 100 元、年利率 0 开始，单独改变一个条件。波动率和利率每次增加一个百分点的数值是当前的变化率，完整价差要按新条件重算。</p>
 <p>切换 A、B 可看同样 16 次碰撞怎样分布在不同长度的板上。下面的公式针对这两组示例，滑杆改变行权价后的计算方式见钉板下方。</p>
 <p>股价 S，参考价和行权价均为 100。剩余年数 T，年化波动率 σ，连续复利年利率 r。入口 x₀ = ln(S/100)，隔板 b = −(r + σ²/2)T。以股票计价时 X = x₀ + wZ，w = σ√T，Z 服从标准正态分布。落点贡献 S × max(1 − exp(b − X), 0) 的期望给出理论价格。</p>
 <p>设 d₁ = (x₀ − b)/w，d₂ = d₁ − w，B₀ = 100exp(−rT)，Φ 表示标准正态的累计概率，φ 表示密度。价格 C = SΦ(d₁) − B₀Φ(d₂)。以股票计价时，右侧概率 Δ = Φ(d₁)。以现金计价时，到期行权的概率为 Φ(d₂)。两者都不能当作未来上涨概率。</p>
 <p>Γ = φ(d₁)/(Sw)。每日 Θ = −[Sσφ(d₁)/(2√T) + rB₀Φ(d₂)]/365。每个百分点 Vega = Sφ(d₁)√T/100，Rho = TB₀Φ(d₂)/100。模型按 Black–Scholes 公式独立计算，和球数无关。</p>
 <div class="links">${external('https://utstat.utoronto.ca/sjaimung/courses/mmf1928/notes/2014/sta2503-6.pdf#page=12','多伦多大学 · 计价基准')}${external('https://www.columbia.edu/~mh2078/FoundationsFE/BlackScholes.pdf#page=7','哥伦比亚大学 · 期权定价')}</div></details>`
}
export function historyCaption(returns){
 const calm=returns.filter(x=>Math.abs(x)<=.5).length
 return `蓝线画的是这项投资过去每天的涨跌。在 ${returns.length} 天里，有 ${calm} 天涨跌都没超过 0.5%，相当于每 100 天约 ${fmt(calm*100/returns.length,0)} 天。灰线用同一个数学公式画出来，跟哪只股票、哪只基金的历史都无关。它假设小涨小跌常见，大涨大跌少见。照这个公式算，每 100 天约有 38 天涨跌不超过 0.5%。每项投资都和这条灰线比。`
}
function historyHTML(series,returns){
 const mu=mean(returns),dev=Math.sqrt(mean(returns.map(x=>(x-mu)**2)))
 const skew=dev?mean(returns.map(x=>((x-mu)/dev)**3)):null,excess=dev?mean(returns.map(x=>((x-mu)/dev)**4))-3:null
 const extreme=returns.filter(x=>Math.abs(x)>6).length
 return `<div class="distribution"><div class="between"><h3>过去每天的涨跌</h3><div class="keylines"><span>历史记录</span><span>标准正态 N(0,1)</span></div></div>
 <p>${historyCaption(returns)}</p>
 <div class="plot curves" data-k="history" role="img" aria-label="${historyCaption(returns)}"></div>
 <div class="between hint"><span>${day(series.dates[0])} 至 ${day(series.dates.at(-1))} · ${esc(series.unit)}</span><span>日涨跌幅，每单位为一个百分点</span></div>
 <p class="hint">最大单日跌幅 ${pct(Math.min(...returns))}，最大单日涨幅 ${pct(Math.max(...returns))}。${extreme?`有 ${extreme} 次超过 ±6%，已计入统计。`:''}</p>
 <details><summary>涨跌幅的分布、极端记录和平滑方式</summary>
 <div class="metrics">${metric('日均涨跌',pct(mu,3))}${metric('日波动',pct(std(returns),3,false))}${metric('左右是否对称 · 偏度',fmt(skew,3),skew<0?'下跌一侧尾巴更长':'上涨一侧尾巴更长')}${metric('极端变化 · 超额峰度',fmt(excess,3),'标准正态为 0')}</div>
 <p>每次计算相邻两个有效观察日的简单涨跌幅 x = 100 × (本次价值 / 上次价值 − 1)。所有资产沿用相同坐标，不按各自波动率缩放。蓝线用每次记录为中心的小钟形曲线取平均，宽度固定为 0.15 个百分点。灰线密度 φ(x) = exp(−x²/2)/√(2π)，蓝线密度为 Σφ((x−xᵢ)/0.15)/(0.15n)。各自的总面积均为 1。频次直接数原始记录。</p>
 <p>图中两条曲线共用 ±6% 的横轴，纵轴按相同的平方根刻度标出每个百分点的概率密度，以便同时看清峰顶和尾部。偏度和超额峰度按中心矩计算。下表保留最极端的 6 天。</p>
 <div class="scroll"><table class="dataTable"><thead><tr><th>日期</th><th>涨跌幅</th></tr></thead><tbody>${returns.map((v,i)=>[v,day(series.dates[i+1])]).sort((a,b)=>Math.abs(b[0])-Math.abs(a[0])).slice(0,6).map(([v,d])=>`<tr><td>${d}</td><td class="${v>=0?'gain':'loss'}">${pct(v,3)}</td></tr>`).join('')}</tbody></table></div></details></div>`
}
function historyPlot(host,r){
 const points=distribution(r)
 resize(host,()=>{
  const w=host.clientWidth,height=host.clientHeight,L=45,R=w-20,T=13,B=height-26
  const X=x=>L+(R-L)*(x+6)/12,Y=y=>B-(B-T)*Math.sqrt(y/2.75)
  const path=k=>points.map((p,i)=>(i?'L':'M')+X(p[0]).toFixed(2)+' '+Y(p[k]).toFixed(2)).join('')
  const axis=[0,.1,.4,1,2,2.7].map(v=>`<line x1="${L}" y1="${Y(v)}" x2="${R}" y2="${Y(v)}" stroke="${line}"/><text x="${L-8}" y="${Y(v)+4}" text-anchor="end">${v}</text>`).join('')+
   [-6,-4,-2,0,2,4,6].map(v=>`<text x="${X(v)}" y="${B+20}" text-anchor="middle">${v}%</text>`).join('')
  host.innerHTML=`<svg width="100%" height="100%" viewBox="0 0 ${w} ${height}">${axis}<rect x="${X(-.5)}" y="${T}" width="${X(.5)-X(-.5)}" height="${B-T}" fill="${pale}" opacity=".65"/><text x="${L+6}" y="${T+14}">密度 · 平方根刻度</text><path d="${path(1)}V${B}H${L}Z" fill="${blue}" fill-opacity=".09"/><path d="${path(1)}" fill="none" stroke="${blue}" stroke-width="2.35"/><path d="${path(2)}" fill="none" stroke="#657387" stroke-width="1.7"/></svg>`
 })
}
export function historicalDistribution(host,series){
 if(!host||series.values.length<3)return
 const r=gains(series.values)
 host.innerHTML=historyHTML(series,r)
 historyPlot($('[data-k="history"]',host),r)
}

export function movement(c,old,key,q,defaultText){
 if(key==='b')return '板长是 A 的四分之一，钉子密度是四倍。两次估价相同，B 此刻降价的速度是 A 的四倍。'
 if(!Object.hasOwn(old,key)||q[key]===old[key])return defaultText
 const up=q[key]>old[key]
 const daily=x=>signed(x,Math.abs(x)<.0001?8:5)
 if(key==='sigma'){
  const ratio=q.density/old.density,change=Math.abs(1-ratio)*100
  const phrase=ratio>=2?'变为原来的 '+fmt(ratio,2)+' 倍':(up?'增加':'减少')+' '+pct(change,change<.1?3:2,false)
  return '板长不变。波动率从 '+pct(old.sigma*100,2,false)+' 调到 '+pct(q.sigma*100,2,false)+'，每天平均碰撞次数'+phrase+'，球堆变'+(up?'宽':'窄')+'。'
 }
 if(key==='D'){
  const days=x=>fmt(x,Number.isInteger(x)?0:2)+' 天'
  return '剩余时间从 '+days(old.D)+' 调到 '+days(q.D)+'，钉板变'+(up?'长':'短')+'。每天平均碰撞次数不变。按到期行权算，估价每天的变化从 '+daily(old.theta)+' 变成 '+daily(q.theta)+' '+unitsFor(c)+'。'
 }
 if(key==='S')return '入口向'+(up?'右':'左')+'移。标的涨 1 '+unitsFor(c)+'，到期行权的估价原先约变 '+daily(old.delta)+'，现在约变 '+daily(q.delta)+' '+unitsFor(c)+'。'
 const name={K:'行权价',r:'利率',dividend:'派息率'}[key],left=q.b<old.b
 return name+(up?'升高':'降低')+'，隔板向'+(left?'左':'右')+'移，落点不变。'+(key==='dividend'?'派息率也会改变底部刻度。':'到期能收到钱的那一侧变'+(left===(q.side==='call')?'宽':'窄')+'。')
}
const unitsFor=c=>c.example?'元':CUR[c.ccy||'USD']
const amount=(c,x,n=4)=>c.example?fmt(x,n)+' 元':prices(x,c.ccy||'USD',n)
const sliderRead=(spec,c,x)=>spec.percent?pct(x*100,2,false):spec.key==='D'?fmt(x,Number.isInteger(x)?0:2)+' 天':amount(c,x,c.ccy==='KRW'?0:spec.step<.01?3:2)
const digitsFor=x=>Math.abs(x)<.0001&&Math.abs(x)>0?8:Math.abs(x)<1?5:3
const resultsFor=(c,values,base,plan,isAmerican)=>{
 const u=unitsFor(c)
 const change=values.C-base.C
 const compare=Math.abs(change)<1e-8?'和起点相同':(change>0?'比起点贵 ':'比起点便宜 ')+amount(c,Math.abs(change),digitsFor(change))
 const op=plan?.op,same=plan?.lines.find(l=>l.x.symbol===(c.listed?c.asset:c.asset+'-USD'))
 const exposure=(op?.quantity||0)*c.size
 const cash=op?op.rate*(change*exposure+(same?.quantity||0)*(values.S-c.S)):0
 const label=isAmerican?'可提前行权':c.example?'示例估价':'到期行权'
 const show=x=>signed(x,digitsFor(x))
 const cells=[
  ['标的涨 1 '+u+'，期权约变','Delta',values.delta],
  ['再涨 1 '+u+'，上项约增加','Gamma',values.gamma],
  ['照现在的速度，每天约变','Theta',values.theta],
  ['波动率升 1 个百分点，约变','Vega',values.vega],
  ['利率升 1 个百分点，约变','Rho',values.rho]
 ]
 return `<div class="liveTop between"><span>${label} · ${c.listed?'每股':'每份'}</span><strong>${amount(c,values.C,c.ccy==='KRW'?2:4)}</strong></div>
 <p class="valueCompare">${compare}。${isAmerican&&values.exercise===true?'已接近立即行权的价值。':''}</p>
 ${op?`<div class="scopeChange">${esc(c.asset)} 期权${same?'和同一标的的现货':''}合计变化 <b class="${positive(cash)}">${prices(cash,plan.currency)}</b>。其他持仓和汇率不动。</div>`:''}
 <div class="liveList">${cells.map(([plain,greek,x])=>`<div><span>${plain} <small>${greek}</small></span><b>${show(x)}</b></div>`).join('')}</div>
 <p class="hint">单位为${u}。时间走完${values.D>=1?'一天':'剩下的 '+fmt(values.D,2)+' 天'}后，重算的价差是 <b>${show(values.dayChange)} ${u}</b>。</p>`
}
function mathBoard(c){
 return `<details><summary>钉板的计算方式与落球误差</summary>
 <p>每碰一次钉子，球向左或向右走固定一步。相同步数复用同一批路径。入口表示现价，隔板分开到期时能拿到钱和拿不到钱的落点。看涨看右侧，看跌看左侧。球堆画的是用于估价的分布，不能用它估计未来赚钱的机会。</p>
 <p>按 365 天计一年，T 为剩余年数，σ 是年化波动率，r 是连续复利年利率，q 是年派息率。每步 h = √(1/1460)，平均碰撞数 m = σ²T/h²，方差为 mh²。整数排全部生效，最后不足一排的部分按相应比例多走一步。图上每个分叉尽量平分。相邻钉子间距不足半个像素时合并显示，仍按实际排数计算。</p>
 <p>入口 x₀ = ln(S/S₀)，隔板 b = ln(K/S₀) − (r − q + σ²/2)T。以标的为计价基准，X = x₀ + σ√T Z，其中 Z 服从标准正态分布。η 在看涨时为 1，在看跌时为 −1。到期行权估值为 Se⁻ᑫᵀ E[max(η(1 − exp(b−X)), 0)]，刻度为 Δ = η exp(−qT) Φ(η(x₀−b)/(σ√T))。模型估价和刻度由公式独立算出。</p>
 <p>${field('error')} 钉子只有有限排，许多球会从同一个出口出来。接球槽把它们按出口从左到右排列，同一出口的球用固定顺序排开。每颗球占模型分布中相同的一小份，以这一份的中间位置落地。第 i 颗的横坐标为 x₀ + σ√T Φ⁻¹((i − 0.5) / 512)。移动隔板不会改变这批落点。堆得过高时只压缩层间距。灰色曲线是起点的模型分布，蓝色曲线随滑杆改变。两条曲线均按相同的高度换算，峰顶过高时一起缩小。</p>
 ${c.style==='american'?'<p>可提前行权的结果由本机 QuantLib 按美式合约重估。钉板按到期行权的公式绘制，所以底部刻度与美式合约的变化率可能不同。派息按连续年率估算。</p>':''}
 <div class="links">${external('https://utstat.utoronto.ca/sjaimung/courses/mmf1928/notes/2014/sta2503-6.pdf#page=12','多伦多大学 · 计价基准')}${external('https://www.columbia.edu/~mh2078/FoundationsFE/BlackScholes.pdf#page=7','哥伦比亚大学 · 定价模型')}</div></details>`
}

function lab(host,c,history,plan,api){
 if(!host)return
 const american=c.style==='american',put=c.side==='put',unit=unitsFor(c)
 const start=boardTrial(c),specs=sliderSpecs(c)
 const first=american?{...start,...c.model}:start
 const buttons=c.example?`<div class="labCases"><button type="button" class="btn" data-case="a">A · 100 天 / 20%</button><button type="button" class="btn" data-case="b">B · 25 天 / 40%</button></div>`:''
 const label=c.example?'看涨期权':esc(c.asset)+' · '+(put?'看跌':'看涨')+(plan?' · '+plan.op.quantity+(c.listed?' 张':' 份'):'')
 host.innerHTML=`<div class="between labHeading"><div><h2>期权价格试算</h2><small>${label} · ${unit}</small></div>
 <button type="button" class="btn" data-reset>${icon('rotate-ccw',14)}${c.example?'恢复起点':'恢复报价条件'}</button></div>
 <p class="labIntro">${c.example?'切换 A 和 B，比较球堆的宽度和每天的价格变化。':''}拖动滑杆时，估价随之更新。松开后，球会按新条件重新落下。${c.example?'':'原报价和持仓不变。'}${american?'钉板只算到期行权，另列允许提前行权时的估价。':''}</p>
 ${buttons}
 <div class="machineGrid">
  <div class="boardWrap">
   <div class="boardStrip"><div><small>每天平均碰撞</small>${field('density')}</div><div><small>全程平均碰撞</small>${field('collisions')}</div><div><small>到期行权估价</small>${field('european')}</div></div>
   <canvas data-k="board" role="img" aria-label="512 颗球从入口向下落，落地后逐层堆起。时间决定板长，波动率决定钉子密度，隔板下方是价格变化率刻度。"></canvas>
   <div class="boardBottom"><div class="between"><span data-k="count"></span>${field('delta')}</div><p data-k="explain"></p></div>
   <div class="between boardFooter"><div class="keylines"><span>试算分布</span><span>起点分布</span></div><button class="btn ghost" type="button" data-replay>重新落球</button></div>
  </div>
  <div class="labSide">
   <div class="sliders">${specs.map(s=>`<label class="tune"><span>${s.label}<output data-reading="${s.key}"></output></span><input type="range" aria-label="${s.label}" data-slider="${s.key}" min="${s.low}" max="${s.high}" step="${s.step}" value="${s.value}"></label>`).join('')}</div>
   <div class="liveSensitivity" data-k="live" aria-live="polite"></div>
  </div>
 </div>
 ${mathBoard(c)}
 ${c.example?mathNotes(price(100,.2),price(25,.4)):''}
 ${history?.html||''}`
 const el=Object.fromEntries([...host.querySelectorAll('[data-k]')].map(node=>[node.dataset.k,node]))
 const board=drawMachine(el,start,c,specs.find(s=>s.key==='D').high)
 // Compare each gesture with the board at its start, including after preset B.
 // A long drag may send many previews before the next committed value.
 let edits={},timer,version=0,committed=start,shownTrial=start
 if(el.history&&history?.r?.length)historyPlot(el.history,history.r)
 const message=()=>put?'隔板左边的球越多，标的上涨时期权跌得越多。':'隔板右边的球越多，标的上涨时期权跟着涨得越多。'
 function display(key='',preview=false){
  const q=boardTrial(c,edits)
  for(const b of host.querySelectorAll('[data-case]')){
   const match=b.dataset.case==='a'?q.D===100&&q.sigma===.2:q.D===25&&q.sigma===.4
   b.setAttribute('aria-pressed',String(match&&q.S===100&&q.K===100&&q.r===0))
  }
  for(const s of specs){
   const slider=host.querySelector('[data-slider="'+s.key+'"]')
   const shown=sliderRead(s,c,q[s.key])
   host.querySelector('[data-reading="'+s.key+'"]').textContent=shown
   slider.value=s.percent?100*q[s.key]:q[s.key]
   slider.setAttribute('aria-valuetext',shown)
   slider.style.setProperty('--fill',100*clamp((+slider.value-s.low)/(s.high-s.low))+'%')
  }
  el.collisions.textContent=fmt(q.m,3)+' 次'
  el.density.textContent=fmt(q.density,q.density<.01?5:3)+' 次'
  el.european.textContent=amount(c,q.C,c.ccy==='KRW'?2:4)
  el.delta.textContent='Δ  '+fmt(q.delta,5)
  shownTrial=q
  el.explain.textContent=movement(c,committed,key,q,message())
  if(!preview)committed=q
  board.update(q,preview)
  clearTimeout(timer)
  const id=++version
  const original=specs.every(s=>q[s.key]===start[s.key])
  if(!american||original){
   el.live.innerHTML=resultsFor(c,original?first:q,first,plan,american)
   return
  }
  el.live.innerHTML=resultsFor(c,q,start,plan,false)+'<p class="hint">正在重算可提前行权的价值…</p>'
  timer=setTimeout(async()=>{
   if(!host.isConnected||id!==version)return
   try{
    const {D,S,K,r,dividend,sigma,side}=q
    const value=await api('american-value',{D,S,K,r,dividend,sigma,side})
    if(host.isConnected&&id===version)el.live.innerHTML=resultsFor(c,{...q,...value},first,plan,true)
   }catch{
    if(host.isConnected&&id===version)el.live.innerHTML=resultsFor(c,q,start,plan,false)+'<p class="hint">暂时无法稳定计算提前行权价值，以上只列到期行权的结果。</p>'
   }
  },130)
 }
 const cancelDrop=replayOnAdjustment(host.querySelectorAll('[data-slider]'),slider=>{
  const key=slider.dataset.slider
  edits=changeSlider(c,edits,key,+slider.value)
  display(key,true)
 },()=>{committed=shownTrial;if(el.board.isConnected)board.replay()})
 for(const b of host.querySelectorAll('[data-case]'))b.onclick=()=>{
  cancelDrop()
  edits=b.dataset.case==='b'?{D:25,sigma:.4}:{}
  display(b.dataset.case)
 }
 host.querySelector('[data-reset]').onclick=()=>{cancelDrop();edits={};display()}
 host.querySelector('[data-replay]').onclick=()=>{cancelDrop();board.replay()}
 display()
}

import {geometry,replayOnAdjustment} from './peg-motion.js'
function drawMachine(el,start,c,maxDays){
 const canvas=el.board,g=canvas.getContext('2d'),back=document.createElement('canvas'),bg=back.getContext('2d')
 const motion=matchMedia('(prefers-reduced-motion: reduce)')
 let walks=null,q=null,scene=null,elapsed=0,frame=0,prior=0,on=false,W=0,pixel=1,done=false,previewing=false
 const put=c.side==='put',edge=put?'左':'右'
 function stroke(p,x,y,u,v,color=line,thick=1){
  p.beginPath();p.strokeStyle=color;p.lineWidth=thick;p.moveTo(x,y);p.lineTo(u,v);p.stroke()
 }
 function text(p,v,x,y,color=muted,size=11,weight=480,align='center'){
  p.textBaseline='middle';p.textAlign=align;p.fillStyle=color;p.font=weight+' '+size+'px Inter,"PingFang SC",sans-serif';p.fillText(v,x,y)
 }
 function layout(){
  W=canvas.clientWidth
  if(!q||W<1)return
  const n=Math.ceil(q.m)
  if(!walks||walks[0].k.length<=n)walks=paths(Math.max(64,n,Math.ceil(n*1.16)))
  scene=geometry(W,q,start,walks,maxDays)
  const {small,L,R,M,top,deck,dx,dy,hub,rows,gap,peg,radius,floor,pileHeight,pileTop,gate,height}=scene
  pixel=Math.min(3,devicePixelRatio||1)
  canvas.style.height=height+'px'
  canvas.width=back.width=Math.round(W*pixel);canvas.height=back.height=Math.round(height*pixel)
  for(const p of [bg,g])p.setTransform(pixel,0,0,pixel,0,0)
  bg.fillStyle='#f6f9fe';bg.fillRect(L,top,R-L,deck-top)
  const step=maxDays<=100?25:Math.ceil(maxDays/4/10)*10
  for(let d=0;d<=maxDays;d+=step){
   const y=deck-dy*d
   stroke(bg,L,y,R,y,d?'#e8eef6':line)
   text(bg,d?d+'天':'到期',L-5,y,muted,small?10:11,460,'right')
  }
  stroke(bg,L,42,L,deck);stroke(bg,L,top,L,deck,blue,2)
  stroke(bg,L-3,top,L+3,top,blue,1.5);stroke(bg,L-3,deck,L+3,deck,blue,1.5)
  stroke(bg,L,top,hub-10,top);stroke(bg,hub+10,top,R,top)
  for(const sign of [-1,1]){
   stroke(bg,hub+sign*10,top-8,hub+sign*10,top,ink,1.4)
   stroke(bg,hub+sign*10,top,hub+sign*4,top,ink,1.4)
  }
  const entrance='入口 '+fmt(q.S,c.ccy==='KRW'?0:2)
  text(bg,entrance,clamp(hub,L+45,R-46),top-20,ink,small?11:12,610)
  // Empty height above the current top shows the time that is no longer available.
  if(top>121){
   text(bg,'还剩 '+fmt(q.D,Number.isInteger(q.D)?0:2)+' 天',L+12,58,muted,small?11:12,520,'left')
   text(bg,'每次横移相同',L+12,80,muted,small?10:11,460,'left')
  }
  bg.save();bg.beginPath();bg.rect(L-2,top-4,R-L+5,deck-top+7);bg.clip()
  const stride=gap<.5?Math.ceil(.5/gap):1
  for(let row=0;row<rows;row+=stride){
   const count=Math.min(row,Math.ceil(W/dx)),first=-count+((row-count)&1)
   bg.globalAlpha=(row===q.n?q.f:1)*Math.min(1,.48+gap/8)
   const r=Math.min(peg,gap*.43)
   bg.beginPath();bg.fillStyle=gray
   for(let j=first;j<=count;j+=stride>1?1:2){
    const px=hub+j*dx,py=top+row*gap
    if(px<L-1||px>R+1)continue
    if(r<.45)bg.rect(px-.45,py,.9,Math.max(.24,r*stride*2))
    else{bg.moveTo(px+r,py);bg.arc(px,py,r,0,Math.PI*2)}
   }
   bg.fill()
  }
  bg.restore()
  const span=q.w*dx/h
  const base=start.w*dx/h
  const heightUnit=Math.min(pileHeight*.90*Math.min(span,base),TOTAL*(radius/.425)**2/Math.sqrt(2*Math.PI))
  function outline(mid,sigma,color,shade){
   bg.beginPath()
   for(let i=-205;i<=205;i++){
    const z=i/46,x=mid+z*sigma,y=floor-heightUnit/sigma*Math.exp(-z*z/2)
    if(i===-205)bg.moveTo(x,y);else bg.lineTo(x,y)
   }
   bg.strokeStyle=color;bg.lineWidth=shade?1.65:1.45;bg.stroke()
   if(shade){bg.lineTo(mid+4.46*sigma,floor);bg.lineTo(mid-4.46*sigma,floor);bg.closePath();bg.fillStyle='#215ede12';bg.fill()}
  }
  bg.save()
  bg.beginPath();bg.rect(L,pileTop,R-L,pileHeight+1);bg.clip()
  outline(M,base,'#7f8da2',false)
  outline(hub,span,blue,true)
  bg.restore()
  stroke(bg,L,floor,R,floor,muted)
  const gapText=put?38:31
  let used=[]
  for(const [z,v] of [[0,.50],[-2.326348,.99],[2.326348,.01],[-1.281552,.90],[1.281552,.10],[-.67449,.75],[.67449,.25]]){
   const x=hub+z*span
   if(x<L+9||x>R-14||used.some(u=>Math.abs(x-u)<gapText))continue
   used.push(x)
   stroke(bg,x,floor,x,floor+5,muted)
   text(bg,fmt((v-(put?1:0))*q.discount,2),x,floor+18,muted,10.5)
  }
  text(bg,'Δ',L-18,floor+17,ink,14,640)
  render()
 }
 function render(){
  if(!scene||!W)return
  const {L,R,height,top,deck,hub,dx,gate,peg,radius,gap,pileTop,floor,release,targets}=scene
  const still=motion.matches||elapsed>=scene.last
  g.clearRect(0,0,W,height);g.drawImage(back,0,0,W,height)
  let count=0,passed=0
  for(const {b,x,y,paid} of targets){
   if(previewing&&!still)break
   const age=elapsed-b.id*release
   if(!still&&age<0)break
   const [u,v,land]=still?[x,y,true]:travel(b,age,top,deck,hub,dx,x,y,peg,radius,gap)
   if(land){count++;if(paid)passed++}
   g.beginPath();g.arc(u,v,radius,0,2*Math.PI);g.fillStyle=!land||paid?blue:'#94a9c6';g.fill()
  }
  stroke(g,gate,pileTop-5,gate,floor+6,ink,1.65)
  stroke(g,gate-4,pileTop-5,gate+4,pileTop-5,ink,1.7)
  el.count.textContent=previewing&&!still?'松开后重新落球':'落地 '+count+' 颗 · 隔板'+edge+'侧 '+passed+' 颗'+(count===TOTAL?'（'+pct(100*passed/count,1,false)+'）':'')
  done=count===TOTAL
  el.error.textContent=done?`本轮共有 ${passed} 颗球落在${edge}侧，比例为 ${pct(passed*100/TOTAL,2,false)}。按派息率折算并计入方向后，和公式算出的 Δ 相差 ${fmt(Math.abs(q.discount*passed/TOTAL-Math.abs(q.delta)),5)}。直接数钉板出口，${edge}侧有 ${scene.rawPassed} 颗（${pct(scene.rawPassed*100/TOTAL,2,false)}）。`:'落完后会列出这轮的误差。'
 }
 function frameAt(t){
  frame=0
  if(!canvas.isConnected){dispose();return}
  if(!on||done||motion.matches)return
  if(prior)elapsed+=Math.min(.08,(t-prior)/1000)
  prior=t
  render()
  if(!done)frame=requestAnimationFrame(frameAt)
 }
 function run(){
  if(frame)cancelAnimationFrame(frame)
  frame=prior=0
  if(on&&!done&&!motion.matches&&!previewing)frame=requestAnimationFrame(frameAt)
 }
 const io=new IntersectionObserver(([entry])=>{on=entry.isIntersecting;run()})
 const ro=new ResizeObserver(()=>{if(W!==canvas.clientWidth){layout();run()}})
 const mo=new MutationObserver(()=>{if(!canvas.isConnected)dispose()})
 function reduce(){render();run()}
 function dispose(){
  if(frame)cancelAnimationFrame(frame)
  io.disconnect();ro.disconnect();mo.disconnect();motion.removeEventListener('change',reduce)
 }
 io.observe(canvas);ro.observe(canvas);mo.observe(document.getElementById('main'),{childList:true,subtree:true})
 motion.addEventListener('change',reduce)
 return {
  update(next,preview){q=next;elapsed=0;previewing=preview;done=false;layout();run()},
  replay(){previewing=false;elapsed=0;done=false;render();run()}
 }
}
function historyOf(s){
 if(!s?.values||s.values.length<3)return null
 const r=gains(s.values)
 return {r,html:historyHTML(s,r)}
}
export function machine(host,series,sigma,example=false){
 if(!host)return
 if(!(sigma>0&&sigma<2.5)){historicalDistribution(host,series);return}
 lab(host,{example:true,side:'call',K:100,S:100,D:100,sigma:example?.2:sigma,r:0,dividend:0,size:1},historyOf(series))
}
export function contractBoard(host,c,plan){
 const pairs=c.daily.slice(1).map(([t,v],i)=>({t,ret:100*(v/c.daily[i][1]-1),prior:c.daily[i][0]})).filter(a=>a.t===a.prior+1)
 const r=pairs.map(a=>a.ret)
 const html=r.length>1?historyHTML({dates:[pairs[0].prior,...pairs.map(v=>v.t)],unit:c.asset+' 计价 · 合约成交价 · 仅相邻两天均有成交的记录'},r):'<p>相邻成交记录不足，暂不绘制历史分布。</p>'
 lab(host,c,{r,html},plan)
}
export function listedBoard(host,c,series,plan=null,api=null){
 const cutoff=Math.floor(Date.parse(c.date)/86400000)
 const dates=series?.dates||[],values=series?.native||[]
 const end=dates.length===values.length?dates.filter(d=>d<=cutoff).length:0
 const history=historyOf({dates:dates.slice(Math.max(0,end-253),end),values:values.slice(Math.max(0,end-253),end),unit:c.asset+' · '+unitsFor(c)+'收盘价 · 不含分红'})
 lab(host,c,history,plan,api)
}
