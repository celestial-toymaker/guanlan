// European calls and puts with optional continuous dividend yield, quoted per unit. Separate from the drawing sample.
export const h=1/Math.sqrt(1460)
export const phi=z=>Math.exp(-.5*z*z)/Math.sqrt(2*Math.PI)
export function Phi(z){
 if(z>=8.3)return 1
 if(z<=-8.3)return 0
 let sum=z,t=z
 for(let i=1;i<150;i++){
  t*=z*z/(2*i+1);sum+=t
  if(Math.abs(t)<1e-18)break
 }
 return Math.min(1,Math.max(0,.5+phi(z)*sum))
}
export function price(D,sigma,S=100,r=0,K=100,ref=100,side='call',dividend=0){
 if(!(S>0&&K>0&&ref>0&&D>=0&&sigma>=0&&[S,K,ref,D,sigma,r,dividend].every(Number.isFinite)&&['call','put'].includes(side)))throw Error('合约参数无效')
 const T=D/365,u=Math.sqrt(T),w=sigma*u,x0=Math.log(S/ref),b=Math.log(K/ref)-(r-dividend+sigma*sigma/2)*T,B=K*Math.exp(-r*T),discount=Math.exp(-dividend*T)
 const m0=w*w/(h*h),m=Math.abs(m0-Math.round(m0))<1e-9?Math.round(m0):m0
 const n=Math.floor(m),f=m-n
 const p={S,D,K,r,T,dividend,discount,w,sigma,x0,b,B,m,n,f,side,density:sigma*sigma/(365*h*h)},sign=side==='put'?-1:1
 if(w===0)return {...p,C:Math.max(0,sign*(S*discount-B)),delta:S*discount===B?null:sign*(S*discount-B)>0?sign*discount:0,gamma:null,theta:null,vega:null,rho:null,exercise:+(sign*(S*discount-B)>0)}
 const d1=(x0-b)/w,d2=d1-w,delta=sign*discount*Phi(sign*d1),exercise=Phi(sign*d2),pv=sign*B*exercise
 return {...p,d1,d2,delta,exercise,C:Math.max(0,S*delta-pv),gamma:discount*phi(d1)/(S*w),theta:-(S*discount*sigma*phi(d1)/(2*u)+r*pv-dividend*S*delta)/365,vega:S*discount*phi(d1)*u/100,rho:pv*T/100}
}
export const dayChange=q=>price(Math.max(q.D-1,0),q.sigma,q.S,q.r,q.K,q.S,q.side,q.dividend).C-q.C
export const contractPrice=(c,over={})=>{
 const {D,sigma,S,r,K,side,dividend}={...c,...over}
 return price(D,sigma,S,r,K,c.S,side,dividend)
}
export const TOTAL=512
// A balanced drawing sample. The same choices are reused for an equal total variance.
export function paths(maxN,count=TOTAL){
 let rng=79713
 function random(){rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)/4294967296}
 const paths=Array.from({length:count},(_,id)=>({id,k:new Int16Array(maxN+1)}))
 for(let n=0;n<maxN;n++){
  // A remote strike may imply thousands of pin rows. Only occupied
  // nodes need random choices. The step size and collision law stay fixed.
  const bins=new Map()
  for(const p of paths){
   const key=p.k[n]
   if(!bins.has(key))bins.set(key,[])
   bins.get(key).push(p)
  }
  for(const bin of bins.values()){
   for(let i=bin.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[bin[i],bin[j]]=[bin[j],bin[i]]
   }
   const flip=random()<.5?1:-1
   bin.forEach((p,i)=>p.k[n+1]=p.k[n]+(i%2?flip:-flip))
  }
 }
 return paths
}
export function batch(q,walks){
 const extra=Math.round(walks.length*q.f),bins=new Map()
 const balls=walks.map(p=>{
  const n=q.n+Number((p.id*293)%walks.length<extra)
  const j=p.k[n],num=bins.get(j)||0
  bins.set(j,num+1)
  return {id:p.id,n,k:p.k,j,num}
 })
 return {bins,balls}
}
export const gravity=3700
export function travel(b,age,top,deck,hub,dx,x,y,pegRadius,ballRadius,gap){
 const s=Math.sqrt(2*gap/gravity),t=b.n*s
 if(age<t){
  const row=Math.min(b.n-1,Math.floor(age/s)),v=age/s-row
  return [hub+dx*(b.k[row]+(b.k[row+1]-b.k[row])*v),top+gap*(row+v*v)-pegRadius-ballRadius,false]
 }
 const dt=age-t,exit=top+gap*b.n-pegRadius-ballRadius
 const yy=exit+gravity*s*dt+gravity*dt*dt/2
 if(yy>=y)return [x,y,true]
 const u=Math.max(0,Math.min(1,(yy-exit)/(y-exit)))
 const xx=hub+b.j*dx
 return [xx+(x-xx)*u*(2-u),yy,false]
}
export function distribution(r,range=6,steps=720){
 const out=[]
 for(let i=0;i<=steps;i++){
  const x=range*(i*2/steps-1)
  let d=0
  for(const v of r){const t=(x-v)/.15;if(Math.abs(t)<12)d+=phi(t)}
  out.push([x,d/(r.length*.15),phi(x)])
 }
 return out
}

// Sliders express rates in percentage points. The pricing model uses fractions.
export function sliderSpecs(c){
 const percent=x=>+(100*x).toFixed(7)
 const quote=(key,label)=>{
  const x=c[key],step=c.ccy==='KRW'?1:x<5?.001:.01
  return {key,label,low:Math.max(step,Math.floor(x*.7/step)*step),high:Math.ceil(x*1.3/step)*step,step,value:x}
 }
 const rates=(key,label,low,high,step)=>({key,label,low,high,step,value:percent(c[key]||0),percent:true})
 return [quote('S','标的现价'),quote('K','行权价'),
  {key:'D',label:'距到期',low:Math.min(1,c.D),high:Math.max(100,Math.ceil(c.D)),step:Number.isInteger(c.D)?1:.01,value:c.D},
  rates('sigma','年波动率',.05,Math.min(400,Math.max(80,Math.ceil(c.sigma*200))),.01),
  rates('r',c.listed||c.example?'年利率':'隐含年利率',Math.min(-5,Math.floor(c.r*100)),Math.max(12,Math.ceil(c.r*100+6)),.01),
  ...(c.listed?[rates('dividend','年派息率',0,Math.min(99,Math.max(12,Math.ceil(c.dividend*150))),.01)]:[])]
}
export function changeSlider(c,prior,key,value){
 const spec=sliderSpecs(c).find(v=>v.key===key)
 if(!spec||!Number.isFinite(value))throw Error('试算值不正确')
 const bounded=Math.max(spec.low,Math.min(spec.high,value))
 // Returning to the displayed initial tick should restore the unrounded quote.
 const tick=x=>Math.round((x-spec.low)/spec.step)
 if(tick(bounded)===tick(spec.value))return {...prior,[key]:c[key]??0}
 return {...prior,[key]:spec.percent?bounded/100:bounded}
}
export function boardTrial(c,inputs={}){
 const p=contractPrice(c,inputs)
 const next=dayChange(p)
 return {...p,dayChange:next}
}
