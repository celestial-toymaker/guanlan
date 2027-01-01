import assert from 'node:assert/strict'
import {h,price,phi,Phi,dayChange,paths,batch,travel,sliderSpecs,changeSlider,boardTrial,distribution,gravity} from '../public/pricing.js'
import {geometry,replayOnAdjustment} from '../public/peg-motion.js'
import {chartGroups,selectAssets,makePlan,percentages,cap} from '../public/allocation.js'
import {compareParts,day,dateNum,gains,mean,TERM,amountDigits} from '../public/base.js'
import {holdingExposure} from '../public/sensitivity.js'
const host=process.argv[2]||'http://127.0.0.1:4399'
async function data(s){
 const r=await fetch(host+'/api/'+s)
 assert.equal(r.status,200,s);return r.json()
}
const near=(a,b,n=1e-7)=>assert(Math.abs(a-b)<=n,'mismatch '+a+' vs '+b+' tolerance '+n)
import {covariance,riskWeights,sigma,portfolioImpact} from '../public/risk-model.js'
import {exportValues,exportColumns,scoreCard,timingHTML,extraCards} from '../public/rating.js'
import {studyHTML,regimes} from '../public/replay.js'
import {coveredScenarios} from '../public/risk-model.js'
globalThis.ResizeObserver=class{}
const {marketView}=await import('../public/portfolio.js')
import {openPage as openInfo} from '../public/info.js'
const verifyPage=html=>{
 assert(typeof html==='string'&&html.length>50)
 assert(!/\b(undefined|NaN|Infinity|null)\b/.test(html),'missing value '+html.slice(0,120))
}
// A drag can lose focus or end outside the input. Native change and blur
// frequently follow pointerup. A held arrow key also sends repeated changes.
{
 const hooks=new Map()
 const scope={addEventListener:(k,fn)=>hooks.set(k,fn),removeEventListener:k=>hooks.delete(k)}
 const a={},b={}
 let previews=0,starts=0
 const stop=replayOnAdjustment([a,b],()=>previews++,()=>starts++,scope)
 const press=()=>a.onpointerdown({pointerId:42,button:0})
 press()
 b.onblur()
 for(let i=0;i<20;i++){a.oninput();a.onchange()}
 assert.equal(previews,20)
 assert.equal(starts,0)
 hooks.get('pointerup')({pointerId:101})
 assert.equal(starts,0)
 hooks.get('pointerup')({pointerId:42})
 a.onchange();a.onblur()
 assert.equal(starts,1)
 assert.equal(hooks.size,0)
 press();hooks.get('pointerup')({pointerId:42})
 assert.equal(starts,1)
 for(let i=0;i<7;i++){b.onkeydown({key:'ArrowRight'});b.oninput();b.onchange()}
 assert.equal(starts,1)
 b.onkeyup();b.onchange()
 assert.equal(starts,2)
 press();a.oninput();hooks.get('pointercancel')({pointerId:42});a.onblur()
 assert.equal(starts,3)
 press();a.oninput();hooks.get('blur')();a.onblur()
 assert.equal(starts,4)
 a.oninput();a.onchange();a.onchange()
 assert.equal(starts,5)
 a.oninput();stop()
 await new Promise(resolve=>setTimeout(resolve,200))
 assert.equal(starts,5)
 b.oninput();b.oninput()
 await new Promise(resolve=>setTimeout(resolve,200))
 assert.equal(starts,6)
 assert.equal(hooks.size,0)
 console.log('Board: one replay per drag, held key, cancel, loss of focus or assistive change. No replays from stale events.')
}
const matrix2=[[.04,0],[0,.01]]
const analytical=riskWeights(matrix2)
near(analytical[0],1/3,1e-9)
near(analytical[1],2/3,1e-9)
near(sigma(matrix2,analytical),Math.sqrt(2)/15,1e-9)
const testItems=[0,1].map(index=>({index,symbol:'ABC'[index],stats:{mid:{vol:12}}}))
assert.equal(covariance(testItems,'mid',[Array(78).fill(1),Array(78).fill(1)]),null)
const sample=Array.from({length:104},(_,i)=>Math.sin(i/4)*.012)
const perfect=covariance(testItems,'mid',[sample,sample])
assert(perfect.shrink>0&&perfect.shrink<=1)
near(riskWeights(perfect.matrix)[0],.5,1e-7)
const A=price(100,.2),B=price(25,.4)
near(A.m,16);near(B.m,16);near(A.density,.16);near(B.density,.64);near(A.w,B.w)
for(const [k,x,y] of [['C',4.174412,4.174412],['delta',.520872,.520872],['gamma',.038057,.038057],['theta',-.020853,-.083412],['vega',.208530,.104265],['rho',.131268,.032817]]){
 near(A[k],x,5e-7);near(B[k],y,5e-7)
}
near(A.theta*4,B.theta);near(price(96,.2).C,price(24,.4).C)
near(dayChange(A),-.02090554612);near(dayChange(B),-.08426558026)
near(price(100,.2,100,.06).C,5.0065,5e-5)
assert.equal(price(0,.2,110).C,10)
assert.equal(price(0,.2,100).delta,null)
function derivatives(q){
 const {S,r,D,sigma,K}=q
 const dx=.00002*S,dt=.001,dv=.00001,dr=.00001
 const f=(s=S,d=D,v=sigma,i=r)=>price(d,v,s,i,K,S,q.side).C
 near(q.delta,(f(S+dx)-f(S-dx))/(2*dx),1e-7)
 const second=d=>(f(S+d)-2*q.C+f(S-d))/d**2
 near(q.gamma,(4*second(dx)-second(2*dx))/3,3e-7)
 near(q.theta,(f(S,D-dt)-f(S,D+dt))/(2*dt),Math.max(3e-8,S*1e-8))
 near(q.vega,(f(S,D,sigma+dv)-f(S,D,sigma-dv))/(200*dv),Math.max(3e-8,S*1e-9))
 near(q.rho,(f(S,D,sigma,r+dr)-f(S,D,sigma,r-dr))/(200*dr),Math.max(3e-8,S*1e-9))
}
function integral(q){
 // Simpson integration starting at the kink, no derivative formula used.
 const sign=q.side==='put'?-1:1,n=12000,lo=Math.max(-10,sign*(q.b-q.x0)/q.w),step=(10-lo)/n
 let integral=0
 for(let j=0;j<=n;j++){
  const x=lo+j*step
  integral+=(j===0||j===n?1:j%2?4:2)*phi(x)*q.S*Math.max(0,sign*(1-Math.exp(q.b-q.x0-sign*q.w*x)))
 }
 near(q.C,integral*step/3,1e-7)
}
function trajectories(q){
 const nw=paths(Math.ceil(q.m)),part=batch(q,nw)
 const n=part.balls.reduce((s,x)=>s+x.n,0)/512
 near(n,q.m,1/1024+1e-7)
 assert.equal(part.balls.length,512)
 const top=295-q.D*2.46,deck=295,gap=(deck-top)/Math.max(Math.ceil(q.m),1)
 for(const b of part.balls){
  let prior=-Infinity,atRest=false
  const finalY=437-Math.floor(b.num/4)*2.3
  for(let i=0;i<600;i++){
   const pos=travel(b,i/60,top,deck,320,5,320+5*b.j,finalY,1.1,1.4,gap)
   assert(pos[1]+1e-7>=prior,'ball moves upward')
   prior=pos[1]
   if(pos[2]){
    assert.equal(prior,finalY)
    atRest=true
    break
   }
  }
  assert(atRest)
 }
}
for(let d=1;d<=100;d++)for(const s of [.10,.20,.40,.65])derivatives(price(d,s))
for(const q of [A,B,price(25,.2),price(100,.2,101),price(100,.2,100,.06)]){integral(q);trajectories(q)}
const p=paths(16)
assert.deepEqual(batch(A,p).bins,batch(B,p).bins)
for(const n of [256,512,1024]){const a=batch(A,paths(16,n));assert.equal(a.balls.length,n);near(A.C,4.174412454512407,1e-10)}
for(const width of [282,360,720]){
 const a=geometry(width,A,A,p,100),b=geometry(width,B,A,p,100)
 near(a.deck-a.top,4*(b.deck-b.top));near(a.gap,4*b.gap)
 near(a.radius,b.radius);near(a.dx,b.dx)
 assert.deepEqual(a.targets,b.targets)
 assert(a.targets.every(t=>t.y>=a.pileTop))
 assert.equal(a.targets.filter(t=>t.paid).length,267)
 for(const q of [A,B,price(1,.4),price(1,.0005),price(100,.8),price(100,.2,75,.04,100,100,'put',.025),price(30,.15,110,-.02,100,100,'call',.01)]){
  const walks=paths(Math.ceil(q.m))
  const layout=geometry(width,q,A,walks,100)
  const {top,deck,hub,dx,peg,radius,gap,targets,pileTop,floor,last,release}=layout
  const passed=targets.filter(t=>t.paid).length
  near(q.discount*passed/targets.length,Math.abs(q.delta),.5/targets.length+1e-9)
  const moved=price(q.D,q.sigma,q.S,q.r+.01,q.K,100,q.side,q.dividend)
  const changed=geometry(width,moved,A,walks,100)
  assert(changed.gate<layout.gate)
  assert.deepEqual(targets.map(t=>[t.x,t.y]),changed.targets.map(t=>[t.x,t.y]))
  for(const {b,x,y} of targets){
   assert(y>=pileTop&&y<floor)
   assert(x>=layout.L&&x<=layout.R)
   let before=-Infinity,stopped=false
   for(let i=0;i<=65;i++){
    const [u,v,settled]=travel(b,(last-b.id*release)*i/65,top,deck,hub,dx,x,y,peg,radius,gap)
    assert(Number.isFinite(u)&&v>=before-1e-8)
    if(stopped)assert(settled&&u===x&&v===y)
    before=v;stopped=settled
   }
   assert(stopped)
  }
 }
}
const quotes=await data('options')
assert(quotes.length>0)
const partial={D:29,S:723.41,K:705,sigma:.1681765,r:.043642,dividend:.011,side:'call',listed:true,ccy:'USD'}
const exactVol=sliderSpecs(partial).find(s=>s.key==='sigma')
assert.equal(exactVol.step,.01)
const increased=changeSlider(partial,{},'sigma',16.83)
near(increased.sigma,.1683,1e-12)
assert.deepEqual(boardTrial(partial,changeSlider(partial,increased,'sigma',16.82)),boardTrial(partial))
for(const c of quotes){
 const q=price(c.D,c.sigma,c.S,c.r,c.K,c.S,c.side)
 near(q.C/c.S,c.mark,.001)
 derivatives(q);integral(q);trajectories(q)
 for(const spec of sliderSpecs(c)){
  const edits=changeSlider(c,{},spec.key,spec.value*.99)
  assert.deepEqual(Object.keys(edits),[spec.key])
  const d=boardTrial(c,edits)
  assert(Number.isFinite(d.C))
  derivatives(d)
 }
}
const d1=distribution([-.1,.1]),d2=distribution([-1,1])
assert.deepEqual(d1.map(p=>[p[0],p[2]]),d2.map(p=>[p[0],p[2]]))
assert.notDeepEqual(d1.map(p=>p[1]),d2.map(p=>p[1]))
for(const k of [1,2])near(d1.reduce((s,v)=>s+v[k],0)*12/720,1,1e-7)
console.log('Pricing and downward trajectories: 2 reference scenarios and',quotes.length,'exchange-listed calls and puts passed')
const abcs=['A','B','C'].map((symbol,index)=>({symbol,index}))
function grouping(ab,bc,ac){
 const u=chartGroups(abcs,{cor:[[1,ab,ac],[ab,1,bc],[ac,bc,1]],overlap:{}})
 return u.map(group=>group.map(z=>z.symbol).join('')).join('|')
}
assert.equal(grouping(.72,.81,.49),'A|BC')
assert.equal(grouping(.92,.81,.5),'AB|C')
assert.equal(grouping(.52,-.76,-.51),'ABC')
assert.equal(grouping(-.5,.5,-2),'A|B|C')
assert.equal(grouping(NaN,0,null),'A|B|C')
assert.equal(grouping(.50000001,-.50000001,.50000001),'ABC')
console.log('No chained grouping. Positive, negative, boundary and missing data passed.')
let count=0,invested=0
for(const c of ['USD','EUR','CNY','JPY','HKD','KRW']){
 const [a,m]=await Promise.all([data(c),data(c+'/matrix')])
 const by=Object.fromEntries(a.assets.map(x=>[x.symbol,x]))
 for(const t of Object.keys(TERM)){
  const main={};const st={data:a,route:'methods',cur:c,term:t,by}
  await openInfo({main,st,termPicker:()=>''})
  verifyPage(main.innerHTML)
  for(const x of a.assets)assert.equal(exportColumns(a).length,exportValues(x.stats[t],a).length)
 }
 for(const z of a.study){
  verifyPage(studyHTML(a,z.period))
  const groups=regimes(z.points)
  assert.equal(groups.reduce((s,g)=>s+g.n,0),z.points.length)
  for(let k=0;k<4;k++)near(groups.reduce((s,g)=>s+g.n*g.av[k],0)/z.points.length,z.avg[k],.00001)
 }
 const chosen=c==='USD'?a.assets:['VTV','BND','GLD','VNQ','PLD','KO','BTC-USD','0005.HK','005930.KS'].map(s=>by[s])
 for(let j=0;j<chosen.length;j+=5)await Promise.all(chosen.slice(j,j+5).map(async x=>{
  if(!x||x.issue)return
  const d=await data(c+'/'+x.symbol)
  for(const t of Object.keys(TERM)){
   const y=x.stats[t]
   if(!y.rank)continue
   verifyPage(scoreCard({st:{data:a,term:t,cur:c}},x,y,d))
   verifyPage(timingHTML(x,t,c,d))
   verifyPage(extraCards(a,x,t,d))
  }
 }))
 const spot=a.assets.find(z=>z.symbol==='KO')
 near(holdingExposure(spot,100,c).unit,100*spot.fx)
 const raw={},all=new Set()
 const cases=[]
 for(const term of ['short','mid','long']){
  for(const [dollars,loss,cost,markets] of [[10000,.1,0,['US','HK','KR']],[20000,.02,.2,['US','HK','KR','CR']],[3000,.15,1,['US']],[10000,0,0,['HK','KR']],[1,.1,0,['US']],[50000,.4,0,['US','HK','KR','CR']],[100000,.2,.1,['HK']],[50000,.2,0,['KR']],[100,.01,.1,['CR']],[100000,.16,1.5,['US','HK','KR','CR']]]){
   const amount=Math.max(1,Math.round(dollars*(a.method.fx[c]?.value||1)))
   const input={term,currency:c,skip:['AAPL'],cost,markets,amount,limit:Math.round(loss*amount)}
   const choice=selectAssets(a,m,input)
   cases.push([input,choice])
   choice.selected.forEach(x=>all.add(x.symbol))
  }
 }
 const syms=[...all]
 for(let i=0;i<syms.length;i+=5)await Promise.all(syms.slice(i,i+5).map(async s=>raw[s]=await data(c+'/'+s)))
 for(const [input,choice] of cases){
  count++
  const result=makePlan(a,choice,input,raw),lines=result.lines
  near(result.fees+result.invested+result.cash,input.amount,1e-5)
  assert(result.cash>=0)
  assert(!lines.some(l=>l.x.symbol==='AAPL'||!input.markets.includes(l.x.market)))
  if(input.limit===0)assert(!lines.length)
  if(lines.length){
   invested++
   verifyPage(marketView(result,a,raw))
   const macro=coveredScenarios(lines,raw,a.policy.environment)
   near(macro.covered+lines.filter(l=>macro.omitted.includes(l.x.symbol)).reduce((s,l)=>s+l.value,0),result.invested,1e-4)
   macro.cases.forEach((v,k)=>near(v.impact,lines.reduce((s,l)=>s+(raw[l.x.symbol].exposures.available?l.value*raw[l.x.symbol].exposures.impact[k]/100:0),0),1e-6))
   if(result.impact){
    const z=result.impact
    near(z.rows.reduce((s,r)=>s+r.contribution,0),1,1e-8)
    assert(z.n>=80&&z.shrink>=0&&z.shrink<=1)
    const m=choice.model.matrix
    const base=choice.selected.map(x=>lines.find(l=>l.x.symbol===x.symbol)?.weight||0)
    for(const r of z.rows){
     const i=choice.selected.findIndex(k=>k.symbol===r.x.symbol)
     const vol=bump=>sigma(m,base.map((w,k)=>k===i?w+bump:w))
     near(vol(-base[i]),r.without,1e-9)
     near(base[i]*(vol(1e-6)-vol(-1e-6))/2e-6/z.risk,r.contribution,1e-6)
    }
    const erc=riskWeights(m)
    if(erc){
     const variance=sigma(m,erc)**2
     erc.forEach((w,i)=>near(w*m[i].reduce((s,v,j)=>s+v*erc[j],0)/variance,1/erc.length,1e-7))
    }
   }
   assert(result.worst.loss<=input.limit+1e-6)
   near(lines.reduce((s,l)=>s+l.portion,0)+result.costPortion+result.cashPortion,100,1e-8)
   near(result.series.values[0],input.amount-result.fees,1e-5)
   for(const l of lines){
    assert(l.weight<=cap(l.x)+1e-9)
    near(l.quantity/l.x.lot,Math.round(l.quantity/l.x.lot),.0001)
    assert(l.x.pairReady)
   }
   const chars=chartGroups(lines.map(l=>l.x),m)
   assert.equal(new Set(chars.flat().map(x=>x.symbol)).size,lines.length)
   for(const g of chars)for(const x of g)for(const y of g)if(x!==y){
    const r=compareParts(x,y,m).corr
    assert(Math.abs(r)>.5&&Math.abs(r)<=1)
   }
   if(c==='USD'&&input.term==='long'&&input.amount===10000)console.log('USD scenario',result.cash,result.worst.loss,chars.map(g=>g.map(x=>x.symbol)))
  }
 }
}
console.log('Checked',count,'combinations including',invested,'invested and',count-invested,'cash-only cases. All passed.')
