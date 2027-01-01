// Estimate risk on the same observed weeks for every holding. All weights are fractions of total capital.
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length
const product=(M,x)=>M.map(row=>dot(row,x))
export const sigma=(M,x)=>Math.sqrt(Math.max(0,dot(x,product(M,x))))
export function covariance(items,t,weekly){
 const p=items.length
 if(!weekly||p<2)return null
 const series=items.map(x=>weekly[x.index])
 if(series.some(r=>!r))return null
 const keep=series[0].map((_,j)=>j).filter(j=>series.every(r=>Number.isFinite(r[j])))
 const n=keep.length
 if(n<80)return null
 const centered=series.map(row=>{
  const a=keep.map(i=>row[i]),m=mean(a)
  return a.map(v=>v-m)
 })
 const sd=centered.map(r=>Math.sqrt(dot(r,r)/n))
 if(sd.some(v=>v<1e-12))return null
 const z=centered.map((r,i)=>r.map(v=>v/sd[i]))
 const corr=z.map(r=>z.map(c=>dot(r,c)/n))
 // Ledoit–Wolf on standardized returns. Target mu I with mu=1.
 const fourth=mean(keep.map((_,i)=>z.reduce((s,r)=>s+r[i]**2,0)**2))
 const sq=corr.reduce((s,row)=>s+dot(row,row),0)
 const den=Math.max(0,sq-p)
 const shrink=den<1e-12?1:Math.min(1,Math.max(0,(fourth-sq)/(n*den)))
 const vol=sd.map((v,i)=>Math.sqrt(.5*(items[i].stats[t].vol/100)**2+.5*52*v*v*n/(n-1)))
 const matrix=corr.map((row,i)=>row.map((c,j)=>vol[i]*vol[j]*(i===j?1:c*(1-shrink))))
 return {matrix,shrink,n,vol}
}
export function riskWeights(matrix){
 const p=matrix.length
 const x=matrix.map((r,i)=>1/Math.sqrt(r[i]*p))
 for(let k=0;k<500;k++){
  for(let i=0;i<p;i++){
   const a=matrix[i][i],b=dot(matrix[i],x)-a*x[i]
   const d=Math.sqrt(b*b+4*a/p)
   x[i]=b>0?2/(p*(b+d)):(d-b)/(2*a)
  }
  const err=Math.max(...product(matrix,x).map((v,i)=>Math.abs(v*x[i]-1/p)))
  if(err<1e-10){
   const total=x.reduce((s,v)=>s+v,0)
   return x.map(v=>v/total)
  }
 }
 return null
}
export function portfolioImpact(model,selected,lines){
 if(!model||!lines.length)return null
 const w=selected.map(x=>lines.find(l=>l.x.symbol===x.symbol)?.weight||0)
 const mx=product(model.matrix,w),risk=sigma(model.matrix,w)
 if(!(risk>0))return null
 const rows=lines.map(l=>{
  const i=selected.findIndex(x=>x.symbol===l.x.symbol)
  const without=sigma(model.matrix,w.map((v,j)=>j===i?0:v))
  return {x:l.x,weight:w[i],contribution:w[i]*mx[i]/(risk*risk),without,increment:risk-without}
 })
 return {risk,n:model.n,shrink:model.shrink,rows,largest:rows.reduce((a,b)=>a.contribution>b.contribution?a:b)}
}
export function coveredScenarios(lines,details,environment){
 const included=[],omitted=[]
 for(const l of lines){
  const v=details[l.x.symbol]?.exposures
  if(v?.available&&v.impact?.length===4&&v.impact.every(Number.isFinite))included.push({...l,impact:v.impact})
  else omitted.push(l.x.symbol)
 }
 const covered=included.reduce((s,l)=>s+l.value,0)
 const cases=environment.shocks.map(({name,sd},i)=>{
  const effects=included.map(l=>({symbol:l.x.symbol,change:l.value*l.impact[i]/100})).sort((a,b)=>a.change-b.change)
  return {name,sd,effects,impact:effects.reduce((s,v)=>s+v.change,0)}
 })
 return {covered,omitted,cases}
}
