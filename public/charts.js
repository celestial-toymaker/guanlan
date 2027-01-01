import {day,clamp,esc,fmt,colors,pct,prices,icon,short,lookup,ddCurve,positive,returnPct,normalize} from './base.js'
let chartID=0
export function spark(arr,up=true){
 if(!arr?.length)return '—'
 const lo=Math.min(...arr),span=Math.max(...arr)-lo||1
 const path=arr.map((v,i)=>`${i?'L':'M'}${(i*100/(arr.length-1)).toFixed(1)} ${(31-28*(v-lo)/span).toFixed(1)}`).join(' ')
 const id='sp'+(++chartID)
 return `<svg width="103" height="36" class="spark ${up?'gain':'loss'}" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="currentColor" stop-opacity=".15"/><stop offset="100%" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs><path d="${path}V36H0Z" fill="url(#${id})"/><path d="${path}" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.65" vector-effect="non-scaling-stroke"/></svg>`
}
const plots=new Map()
const observer=new ResizeObserver(entries=>{
 for(const a of entries){const fn=plots.get(a.target);if(fn&&a.target.isConnected&&a.contentRect.width)fn()}
})
export function cleanPlots(){
 for(const [host] of plots)if(!host.isConnected){observer.unobserve(host);plots.delete(host)}
}
export function resize(host,fn){
 if(!host)return
 plots.set(host,fn);observer.observe(host);fn()
}
function ticks(low,high,n){
 const df=high-low||1,raw=df/n,dec=10**Math.floor(Math.log10(raw))
 const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(z=>raw<=z*dec)*dec||raw
 let from=Math.ceil((low-1e-10)/step)*step
 let list=[]
 for(let x=from;x<=high+step*.01&&list.length<16;x+=step)list.push(Math.abs(x)<1e-10?0:x)
 return {list,step}
}
function cut(arr,n){
 if(arr.length<=n)return arr
 const part=(arr.length-2)/Math.floor((n-2)/2),result=[arr[0]]
 for(let j=1;j<arr.length-1;j+=part){
  let a=arr[Math.floor(j)],b=a
  for(let k=Math.floor(j);k<Math.min(Math.floor(j+part),arr.length-1);k++){
   if(arr[k][1]>a[1])a=arr[k]
   if(arr[k][1]<b[1])b=arr[k]
  }
  if(a[0]<b[0])result.push(a,b);else result.push(b,a)
 }
 result.push(arr.at(-1));return result
}
export function lines(host,series,opts={}){
 if(!host||!series?.[0]?.values?.length)return
 const list=series.filter(k=>k&&k.values?.length)
 const label=opts.format||((x)=>pct(x,2))
 const parts=list.map((z,i)=>({...z,color:z.color||colors[i]}))
 host.classList.add('plot')
 host.setAttribute('role','img')
 host.setAttribute('aria-label',opts.aria||parts.map(p=>p.name+'从 '+label(p.values[0])+' 到 '+label(p.values.at(-1))).join('，'))
 const chartId='lg'+ ++chartID
 let cursor=null
 function draw(){
  const width=host.clientWidth,height=host.clientHeight
  if(width<50||height<30)return
  const narrow=width<420
  let min=Math.min(...parts.map(z=>Math.min(...z.values))),max=Math.max(...parts.map(z=>Math.max(...z.values)))
  if(opts.includeZero){min=Math.min(0,min);max=Math.max(0,max)}
  const extent=max-min||Math.max(Math.abs(max)*.03,.01)
  min-=extent*.08;max+=extent*.08
  const start=Math.min(...parts.map(z=>z.dates[0])),end=Math.max(...parts.map(z=>z.dates.at(-1)))
  const {list:marks,step}=ticks(min,max,height>230?5:4)
  const decimals=Math.min(5,Math.max(0,Math.ceil(-Math.log10(step))+(Math.abs(Math.round(step)-step)>.00001?1:0)))
  const yt=marks.map(k=>opts.axis?opts.axis(k,decimals):Math.abs(k)>=1000000?short(k):fmt(k,decimals))
  const L=Math.max(20,...yt.map(a=>a.length*6.55))+9,R=9,T=10,B=25
  const W=width-L-R,H=height-B-T
  const X=t=>L+W*(t-start)/(end-start||1),Y=v=>T+H*(1-(v-min)/(max-min))
  let content=`<defs><linearGradient id="${chartId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${parts[0].color}" stop-opacity=".2"/><stop offset="1" stop-color="${parts[0].color}" stop-opacity=".015"/></linearGradient></defs>`
  marks.forEach((v,i)=>{
   const y=Y(v)
   content+=`<line x1="${L}" y1="${y}" x2="${width-R}" y2="${y}" stroke="${v===0?'#c9d1df':'#e9edf3'}" stroke-width="1"/><text x="${L-9}" y="${y+3.8}" text-anchor="end">${yt[i]}</text>`
  })
  const count=Math.min(narrow?5:8,Math.max(3,Math.floor(W/58)))
  for(let i=0;i<count;i++){
   const v=start+Math.round((end-start)*i/(count-1))
   const txt=end-start>515?day(v).slice(2,7).replace('-','/'):day(v).slice(5).replace('-','/')
   content+=`<text x="${X(v)}" y="${height-4}" text-anchor="${!i?'start':i===count-1?'end':'middle'}">${txt}</text>`
  }
  if(opts.band){
   const [lo,hi]=opts.band
   if(lo>=start&&hi<=end)content+=`<rect x="${X(lo)}" y="${T}" width="${X(hi)-X(lo)}" height="${H}" fill="#df6454" fill-opacity=".065"/>`
  }
  for(let i=parts.length-1;i>=0;i--){
   const s=parts[i],points=cut(s.dates.map((t,j)=>[X(t),Y(s.values[j])]),Math.ceil(W*1.65))
   const path=points.map(([x,y],j)=>`${j?'L':'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('')
   if(!i&&opts.area!==false)content+=`<path d="${path}V${height-B}H${points[0][0]}Z" fill="url(#${chartId})"/>`
   const z=points.at(-1)
   content+=`<path d="${path}" stroke="${s.color}" stroke-width="${i===0?1.85:1.6}" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${z[0]}" cy="${z[1]}" r="3.4" fill="${s.color}" stroke="white" stroke-width="1.6"/>`
  }
  host.innerHTML=`<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" aria-hidden="true">${content}<g class="guides"></g></svg><div class="tip" hidden></div>`
  const tip=host.lastElementChild,g=host.querySelector('.guides')
  function move(offset){
   const t=Math.round(start+clamp((offset-L)/W)*(end-start))
   const x=X(t)
   let guide=`<line x1="${x}" y1="${T}" x2="${x}" y2="${height-B}" stroke="#abb8c8"/>`, cap=''
   for(const p of parts){
    const k=lookup(p,t)
    if(p.dates[k]>t)continue
    const v=p.values[k]
    guide+=`<circle cx="${x}" cy="${Y(v)}" r="4" fill="${p.color}" stroke="white" stroke-width="1.6"/>`
    cap+=`<div><i style="background:${p.color}"></i>${esc(p.name)}<b>${label(v)}</b></div>`
   }
   g.innerHTML=guide;tip.hidden=false;tip.innerHTML=`<time>${parts.length===1?day(parts[0].dates[lookup(parts[0],t)]):day(t)+' · 当日或此前收盘'}</time>${cap}`
   tip.style.left=clamp(x+(x>width*.55?-tip.offsetWidth-10:10),2,width-tip.offsetWidth-2)+'px'
  }
  host.onpointermove=e=>move(e.clientX-host.getBoundingClientRect().left)
  host.onpointerleave=()=>{tip.hidden=true;g.innerHTML=''}
  if(!host.hasAttribute('tabindex'))host.tabIndex=0
  host.onkeydown=e=>{
   if(e.key==='Escape'){host.onpointerleave();cursor=null}
   if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();cursor=clamp((cursor??end)+(e.key==='ArrowLeft'?-1:1),start,end);move(X(cursor))}
  }
  host.onblur=host.onpointerleave
 }
 resize(host,draw)
}
export function legend(series){
 return `<div class="legend">${series.map((p,i)=>`<span><i style="background:${p.color||colors[i]}"></i>${esc(p.name)}</span>`).join('')}</div>`
}
export function scatter(host,all,term,selected=[]){
 resize(host,()=>{
   const w=host.clientWidth,h=host.clientHeight,L=49,R=20,T=20,B=36
   if(w<80)return
   const data=all.filter(x=>x.stats[term]?.rank)
   if(!data.length)return
   const map=x=>x.stats[term]
   const maxX=Math.max(...data.map(x=>map(x).vol))*1.08||1,maxY=Math.max(0,...data.map(x=>map(x).ret))+3,minY=Math.min(0,...data.map(x=>map(x).ret))-3
   const X=v=>L+(w-L-R)*v/maxX,Y=v=>T+(h-T-B)*(maxY-v)/(maxY-minY)
   const categories=[...new Set(data.map(x=>x.category))],isOn=x=>selected.includes(x.symbol)
   const scatterSvg=ticks(minY,maxY,5).list.map(t=>`<line x1="${L}" y1="${Y(t)}" x2="${w-R}" y2="${Y(t)}" stroke="${t===0?'#aabaCF':'#e8edf3'}"/><text x="${L-7}" text-anchor="end" y="${Y(t)+4}">${fmt(t,Math.abs(t)<1&&t!==0?1:0)}%</text>`).join('')+
   ticks(0,maxX,w<450?4:8).list.map(t=>`<text x="${X(t)}" y="${h-12}" text-anchor="middle">${fmt(t,Math.abs(t)<1&&t!==0?1:0)}%</text>`).join('')+
   data.slice().sort((x,y)=>Number(isOn(x))-Number(isOn(y))).map(x=>{
    const u=map(x),a=X(u.vol),b=Y(u.ret),name=esc(x.symbol)
    return `<circle cx="${a}" cy="${b}" r="${isOn(x)?7:4.8}" fill="${colors[categories.indexOf(x.category)]}" fill-opacity="${isOn(x)?1:.68}" stroke="#fff" stroke-width="1.2" data-do="asset" data-sym="${name}" style="cursor:pointer"><title>${esc(x.name)} · 回报 ${pct(u.ret)} · 波动 ${pct(u.vol,2,false)}</title></circle>${isOn(x)?`<text x="${a+6}" y="${b-8}" style="fill:#263049;font-weight:600">${name}</text>`:''}`
   }).join('')
   host.innerHTML=`<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%">${scatterSvg}</svg>`
   const key=host.nextElementSibling;if(key)key.innerHTML=legend(categories.map(name=>({name})))
 })
}
