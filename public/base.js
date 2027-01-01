import shapes from './icons.js'
export const $=(sel,el=document)=>el.querySelector(sel)
export const $$=(sel,el=document)=>[...el.querySelectorAll(sel)]
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
export function icon(name,px=17,cls=''){
  return `<svg class="ic ${cls}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name]||''}</svg>`
}
export const CUR={USD:'美元',CNY:'人民币',HKD:'港元',KRW:'韩元',EUR:'欧元',JPY:'日元'}
export const SIG={USD:'$',CNY:'¥',HKD:'HK$',KRW:'₩',EUR:'€',JPY:'JP¥'}
export const MARKET={US:'美股',HK:'港股',KR:'韩股',CR:'加密现货'}
export const CAT=['全部','股票','股票基金','债券','商品','房地产','加密资产']
export const TERM={short:['短期','1 个月','近 3 月','近 6 月',3,6],mid:['中期','6–12 个月','近 1 年','近 1 年',12,12],long:['长期','3–5 年','近 3 年','近 3 年',36,36]}
export const colors=['#205ffc','#e28c27','#129c8b','#7d55c7','#dd647d','#4c7288','#8c9e33','#7a8394']
export const amountDigits=c=>['KRW','JPY'].includes(c)?0:2
export const fmt=(x,n=2)=>Number.isFinite(x)?Number(x).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}).replace('-','−'):'—'
export const signed=(n,d=2)=>Number.isFinite(n)?(n>0?'+':'')+fmt(n,d):'—'
export const pct=(x,n=2,sign=true)=>Number.isFinite(x)?(sign?signed(x,n):fmt(x,n))+'%':'—'
export const positive=x=>x>0?'gain':x<0?'loss':'neutral'
export const prices=(n,c='USD',digits=null)=>Number.isFinite(n)?(n<0?'−':'')+SIG[c]+fmt(Math.abs(n),digits??(Math.abs(n)<1&&n!==0?4:amountDigits(c))):'—'
export const short=(v,k=1)=>Math.abs(v)>=1e8?fmt(v/1e8,k)+' 亿':Math.abs(v)>=1e4?fmt(v/1e4,k)+' 万':fmt(v,0)
export const titleMoney=(n,c)=>fmt(n,amountDigits(c))+' '+CUR[c]
export const day=d=>new Date(d*86400000).toISOString().slice(0,10)
export const dateNum=s=>Math.floor(Date.parse(s)/86400000)
export const ymd=s=>s?.slice(0,10).replaceAll('-','.')||'—'
export function minus(date,m){
 const d=new Date(date*86400000),dom=d.getUTCDate()
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-m)
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()
 d.setUTCDate(Math.min(last,dom));return d.getTime()/86400000
}
export function sliceData(d,m,asOf,field='values'){
 const t=minus(typeof asOf==='number'?asOf:dateNum(asOf),m)
 let j=d.dates.findIndex(i=>i>t)
 j=Math.max(0,j-1)
 return {dates:d.dates.slice(j),values:d[field].slice(j)}
}
export const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('vista.'+key))??fallback}catch{return fallback}}
export const write=(key,data)=>{try{if(data===null)localStorage.removeItem('vista.'+key);else localStorage.setItem('vista.'+key,JSON.stringify(data));return true}catch{return false}}
const reverseMark=new Set(['UNH','BLK','DIS','IBM','NKE','QQQ','XLM-USD','ADA-USD','XRP-USD','SMH','V','ABBV','ADI'])
export function logo(x,size=36){
 if(!x)return ''
 const sym=esc(x.symbol)
 return `<span class="logo${reverseMark.has(sym)?' reverse':''}" style="width:${size}px;height:${size}px">${x.mark?`<img src="marks/${sym}.png" alt="" width="${size}" height="${size}" loading="lazy">`:icon('landmark',size*.52)}</span>`
}
export function ident(x,size=36,full=false){
 return `<span class="identity">${logo(x,size)}<span class="ident-body"><strong>${esc(x.name)}</strong><small>${esc(x.symbol)}<i>·</i>${esc(full?x.exchange:MARKET[x.market])}${full?' <i>·</i> '+esc(x.sector):''}</small></span></span>`
}
export function external(url,txt){
 if(!url||!/^https:\/\//i.test(url))return ''
 return `<a class="external" rel="noreferrer noopener" target="_blank" href="${esc(url)}">${esc(txt)}${icon('external-link',13)}</a>`
}
export const btn=(action,label,ic='',cls='',opt='')=>`<button type="button" data-do="${action}" class="btn ${cls}" ${opt}>${ic?icon(ic):''}${label}</button>`
export const tool=(act,label,ic,cls='',opt='',size=17)=>`<button type="button" class="tool ${cls}" title="${esc(label)}" aria-label="${esc(label)}" data-do="${act}" ${opt}>${icon(ic,size)}</button>`
export const tag=(word,cls='')=>`<span class="tag ${cls}">${esc(word)}</span>`
export const seg=(options,value,action,name,cls='')=>`<div class="seg ${cls}" role="group" aria-label="${name}">${options.map(([key,label])=>`<button data-do="${action}" data-value="${esc(key)}" aria-pressed="${String(key)===String(value)}">${label}</button>`).join('')}</div>`
export const kv=(a,b,cls='')=>`<div class="kv ${cls}"><span>${a}</span><b>${b}</b></div>`
export const metric=(a,b,sub='',cls='')=>`<div class="metric"><small>${a}</small><strong class="${cls}">${b}</strong>${sub?`<span>${sub}</span>`:''}</div>`
export const opt=(obj,value)=>Object.entries(obj).map(([k,name])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(name)}</option>`).join('')
export const symbolOf=x=>`data-sym="${esc(x.symbol)}"`
let timer
export function toast(t){
 const v=$('#notice');v.textContent=t;v.classList.add('open')
 clearTimeout(timer);timer=setTimeout(()=>v.classList.remove('open'),2600)
}
export function csvBlob(rows){
 const data=rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')
 return new Blob(['\ufeff',data],{type:'text/csv;charset=utf-8'})
}
export function csvFile(name,rows){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(rows instanceof Blob?rows:csvBlob(rows))
 a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1200)
}
export function searchFor(items,q){
 const s=q.trim().toLowerCase().replace(/\s/g,'')
 if(!s)return items
 return items.filter(x=>(x.symbol+x.name+x.sector+x.category+x.english+MARKET[x.market]).toLowerCase().replace(/\s/g,'').includes(s))
}
export const returnPct=p=>p?.length>1?(p.at(-1)/p[0]-1)*100:0
export const normalize=(p,scale=100)=>p.map(n=>n/p[0]*scale)
export const ddCurve=p=>{let high=-Infinity;return p.map(n=>{high=Math.max(n,high);return (n/high-1)*100})}
export const gains=p=>p.slice(1).map((n,j)=>(n/p[j]-1)*100)
export const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
export function std(a){const m=mean(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1))}
export const clamp=(x,l=0,u=1)=>Math.min(u,Math.max(l,x))
export function lookup(data,t){
 let a=0,b=data.dates.length
 while(a<b){let mid=(a+b)>>1;if(data.dates[mid]>t)b=mid;else a=mid+1}
 return Math.max(a-1,0)
}
export function compareParts(x,y,dict){
 const a=x.index<y.index?x:y,b=a===x?y:x
 return {corr:dict.cor[a.index][b.index],common:dict.overlap[a.symbol+'|'+b.symbol]??0}
}
export const ranges=[[1,'1月'],[3,'3月'],[6,'6月'],[12,'1年'],[36,'3年'],[60,'5年']]
