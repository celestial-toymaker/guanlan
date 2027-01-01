import {$,$$,day,compareParts,colors,esc,fmt,pct,tag,CUR,gains} from './base.js'
import {resize,legend} from './charts.js'
import {distribution} from './pricing.js'
export function groupDistributions(host,groups,ds,dates,matrix,c){
 const series=groups.map(items=>items.map((x,i)=>{
  const d=ds[x.symbol],byDate=new Map(d.dates.map((v,j)=>[v,d.values[j]]))
  const values=gains(dates.map(t=>byDate.get(t)))
  return {name:x.symbol,color:colors[i],data:distribution(values),x,extreme:values.filter(v=>Math.abs(v)>6).length}
 }))
 const refs={name:'标准正态',color:'#67758b'}
 host.innerHTML=`<div class="between"><h2>按涨跌关系分组</h2>${tag(groups.length+' 组 · '+CUR[c]+'计价')}</div>
 <p>同一张图中，任意两项近两年周回报的相关系数绝对值都大于 0.5。正数表示倾向于同向，负数表示倾向于反向。等于 0.5、缺少记录或不符合条件的两项分开画。</p>
 <div class="splitViews">${series.map((ss,j)=>{
  const pairs=ss.flatMap((a,i)=>ss.slice(i+1).map(b=>a.name+' / '+b.name+'　'+fmt(compareParts(a.x,b.x,matrix).corr,5)))
  return `<article><h3>${ss.map(v=>v.name).join(' · ')}</h3>${legend([...ss,refs])}<div class="plot curves" id="group-${j}"></div><p class="hint">${ss.map(v=>esc(v.x.name)).join('、')} · 超出 ±6% 的记录 ${ss.reduce((n,v)=>n+v.extreme,0)} 次</p><p class="hint">${pairs.length?'组内每对的相关系数　'+pairs.join('，'):'单独展示'}</p></article>`
 }).join('')}</div>
 <details><summary>分组和画图规则</summary><p>${day(dates[0])} 至 ${day(dates.at(-1))}，仅使用组合的共同交易日。每条彩线保留对应资产的原始涨跌幅，灰线为固定的标准正态参照。与组合总图使用相同坐标和平滑宽度。分组时遍历所有合格组合，优先使用尽量少的图。若有多种组合，再选择组内两两相关系数绝对值之和较大的一种。每项只出现一次。分组不影响金额分配。</p></details>`
 series.forEach((list,j)=>{
  const el=$('#group-'+j,host)
  resize(el,()=>{
   const w=el.clientWidth,h=el.clientHeight,L=38,R=w-16,T=12,B=h-24
   const X=x=>L+(R-L)*(x+6)/12,Y=y=>B-(B-T)*Math.sqrt(y/2.75)
   const grid=[0,.1,.4,1,2,2.7].map(y=>`<line x1="${L}" y1="${Y(y)}" x2="${R}" y2="${Y(y)}" stroke="#e4e9f1"/><text x="${L-5}" y="${Y(y)+3}" text-anchor="end">${y}</text>`).join('')+[-6,-4,-2,0,2,4,6].map(x=>`<text x="${X(x)}" y="${B+17}" text-anchor="middle">${x}%</text>`).join('')
   const paths=[...list,{...refs,data:list[0].data}].map((item,k)=>`<path d="${item.data.map(([x,y,z],i)=>(i?'L':'M')+X(x).toFixed(2)+' '+Y(k===list.length?z:y).toFixed(2)).join('')}" stroke="${item.color}" stroke-width="${k===list.length?1.45:2}" fill="none"><title>${item.name}</title></path>`).join('')
   el.innerHTML=`<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}">${grid}${paths}</svg>`
  })
 })
}
