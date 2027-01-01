import {h,batch,gravity,Phi} from './pricing.js'

// Track a whole adjustment, including a drag that finishes outside the range
// control and a held arrow key. One commit clears all pending end events.
export function replayOnAdjustment(sliders,preview,release,scope=window){
 let pointer=null,keyboard=false,dirty=false,timer,active=null
 function cancel(){
  clearTimeout(timer)
  dirty=keyboard=false
  pointer=active=null
  scope.removeEventListener('pointerup',finishPointer,true)
  scope.removeEventListener('pointercancel',finishPointer,true)
  scope.removeEventListener('blur',finish)
 }
 function finish(){
  const again=dirty
  cancel()
  if(again)release()
 }
 function finishPointer(event){
  if(event.pointerId===pointer)finish()
 }
 for(const slider of sliders){
  slider.onpointerdown=event=>{
   if(event.isPrimary===false||event.button!==0)return
   clearTimeout(timer)
   active=slider
   keyboard=false
   pointer=event.pointerId
   scope.addEventListener('pointerup',finishPointer,true)
   scope.addEventListener('pointercancel',finishPointer,true)
   scope.addEventListener('blur',finish)
  }
  slider.onkeydown=event=>{
   if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(event.key)){
    active=slider
    keyboard=true
    clearTimeout(timer)
   }
  }
  slider.oninput=()=>{
   active=slider
   dirty=true
   preview(slider)
   clearTimeout(timer)
   // Voice control and some assistive inputs only send an input event.
   if(pointer===null&&!keyboard)timer=setTimeout(finish,170)
  }
  slider.onchange=()=>{if(active===slider&&pointer===null&&!keyboard)finish()}
  slider.onkeyup=()=>{if(active===slider&&keyboard)finish()}
  slider.onblur=()=>{if(active===slider)finish()}
 }
 return cancel
}

// A finite lattice puts every other terminal bin at exactly the same x.
// In the collection tray only, split tied landings by stable path ID and
// project each rank to the midpoint of an equal-mass normal interval.
// These positions depend on the walk's rank, never on strike, r or Delta.
// The unprojected endpoints stay available for the discretization audit.
const quantiles=new Map()
function midpoints(n){
 if(quantiles.has(n))return quantiles.get(n)
 const z=Array.from({length:n},(_,i)=>{
  const u=(i+.5)/n
  let lo=-7,hi=7
  for(let j=0;j<42;j++){
   const m=(hi+lo)/2
   if(Phi(m)<u)lo=m
   else hi=m
  }
  return (hi+lo)/2
 })
 quantiles.set(n,z)
 return z
}
export function collection(q,walks){
 const {balls,bins}=batch(q,walks)
 const ordered=balls.slice().sort((a,b)=>a.j-b.j||((a.id*197)%balls.length)-((b.id*197)%balls.length))
 const z=midpoints(balls.length),sign=q.side==='put'?-1:1
 let rawPassed=0
 for(const [i,b] of ordered.entries()){
  b.z=z[i]
  b.end=q.x0+q.w*b.z
  if(sign*(q.x0+b.j*h-q.b)>0)rawPassed++
 }
 return {balls,bins,rawPassed}
}

// The same physical step, radius, gravity and time scale apply to each asset.
// Zoom out together only for boundaries or paths outside the usual range.
export function geometry(width,q,start,walks,maxDays){
 const small=width<480,L=small?36:48,R=width-11,M=(L+R)/2
 const dy=small?1.78:2.24,deck=42+maxDays*dy,top=deck-q.D*dy
 const rows=Math.ceil(q.m),gap=(deck-top)/Math.max(1,rows)
 const pitch=small?2.65:3.65,radius=pitch*.425,peg=small?1:1.35
 const pileTop=deck+12,pileHeight=small?99:128,floor=pileTop+pileHeight
 const {balls,bins,rawPassed}=collection(q,walks)
 const extent=Math.max(18,Math.abs(q.b/h)+2,Math.abs(q.x0/h)+4,
   Math.abs(q.x0/h)+4.2*q.w/h,4.2*start.w/h,
   ...[...bins.keys()].map(j=>Math.abs(j+q.x0/h)+1))
 const dx=(R-L)/(2*extent),hub=M+q.x0*dx/h,gate=M+q.b*dx/h
 const slots=new Map(),travelTime=Math.sqrt(2*gap/gravity)
 const release=.005
 let last=0
 for(const b of balls){
  // Anchor columns to the entry, independent of which side is paid.
  const col=Math.round(b.z*q.w*dx/(h*pitch))
  const at=b.id*release+b.n*travelTime
  const slot={b,col,at,paid:q.side==='put'?b.end<q.b:b.end>q.b}
  if(!slots.has(col))slots.set(col,[])
  slots.get(col).push(slot)
 }
 const targets=[]
 // A very narrow distribution may be taller than the tray. Compress
 // the vertical axis only. Never move a resting ball to an adjacent bin.
 const peak=Math.max(1,...[...slots.values()].map(v=>v.length))
 const level=Math.min(pitch,(pileHeight-2*radius-1)/peak)
 for(const [col,list] of slots){
  list.sort((a,b)=>a.at-b.at)
  list.forEach(({b,paid,at},k)=>{
   targets.push({b,paid,x:hub+col*pitch,y:floor-radius-k*level})
   last=Math.max(last,at+Math.sqrt(2*(floor-top+peg+radius)/gravity))
  })
 }
 targets.sort((a,b)=>a.b.id-b.b.id)
 return {small,L,R,M,dx,hub,gate,deck,top,dy,rows,gap,radius,peg,pileTop,pileHeight,floor,targets,release,last,height:floor+42,rawPassed,level}
}
