// All taxable bases below are in the residence currency. Cash at the broker
// stays separate from the tax still due. A loss never produces a cash refund.
import {filled,scale} from './tax-rules.js'
const hShares=new Set('0939 1398 3988 2318 0857 0386 1211'.split(' ').map(s=>s+'.HK'))
const specialUS=new Set('USO UNG DBC GSG DBA CPER CORN WEAT'.split(' '))
const trusts=new Set('GLD IAU PPLT PALL SLV'.split(' '))
const DAY=86400000
export function yearOf(d,r){
 const date=new Date(d*DAY),md=(date.getUTCMonth()+1)*100+date.getUTCDate()
 return date.getUTCFullYear()-Number(r==='英国'?md<406:r==='澳大利亚'?md<701:false)
}
export function exceedsYear(from,to){
 const a=new Date(from*DAY),b=new Date(Date.UTC(a.getUTCFullYear()+1,a.getUTCMonth(),a.getUTCDate()))
 if(b.getUTCMonth()!==a.getUTCMonth())b.setUTCDate(0)
 return to>b.getTime()/DAY
}
export function treatment(t,x,option=false){
 const r=t.region,std=t.mode==='standard',k=x.market,s=x.symbol,o=t.overrides?.[s]||{}
 const coin=k==='CR',via=std&&r==='中国内地'&&k==='HK'&&t.hkRoute==='connect'&&!option
 const base=option?coin?'optionCoin':'option':coin?'coin':'gain'
 const specific=filled(o[base])
 let rate=specific?+o[base]:t[base],long=rate,withholding=0,pool='equity',note='',problem=''
 let income=scale(o.div,t.div),qualified=null,divCredit=t.credit,exempt=scale(o.exempt)/100
 if(option&&!t.optionSame)pool=coin?'optionCoin':'option'
 if(!option&&coin&&!t.coinSame)pool='coin'
 if(std){
  if(r==='韩国'&&k==='KR'&&!specific){
   if(!option){rate=long=0;pool='domestic'}
   else rate=long=t.koreanOption
  }
  if(r==='美国'&&!specific&&!option)long=t.long
  if(r==='澳大利亚'&&!specific&&!option&&!coin)long=t.long
  if(r==='德国'&&!option&&!x.fund&&!coin)pool='shares'
  if(r==='英国'&&x.fund&&!specific&&!option){
   rate=long=t.fundRate
   if(!filled(rate))problem='请核对境外基金的计税类别并填税率'
   if(t.fundIncome)pool='fundIncome'
  }
  if(via&&!specific){rate=long=0;pool='connect'}
  if(!option&&specialUS.has(s)&&(!specific||!t.usPerson&&!filled(o.saleHold)))problem='合伙类商品产品，请填该项的卖出税率和卖款预扣率'
  if(!option&&r==='美国'&&trusts.has(s)&&!specific)problem='实物金属信托，请填这项收益适用的税率'
 }
 if(!filled(rate)||!filled(long))problem=problem||'请补填'+(base==='optionCoin'?'加密期权':base==='option'?'这类期权':base==='coin'?'加密现货':'卖出收益')+'税率'
 if(option){
  exempt=0
  if(k==='US'&&specialUS.has(s)&&!t.usPerson&&t.fees.physical&&!filled(o.saleHold))
   problem=problem||'行权后交收合伙类产品，请填卖款预扣率'
 }
 if(!option){
  if(k==='US'){
   withholding=x.group==='bond'?scale(t.bondSource,t.usSource):t.usSource
   if(s==='ACN'&&!filled(o.withholding))note='爱尔兰注册，请填实际股息扣率'
  }else if(k==='KR')withholding=t.krSource
  else if(k==='HK'){
   withholding=t.hkSource
   if(via){withholding=20;income=20;divCredit='allow'}
   else if(hShares.has(s)){
    withholding=t.hShare
    if(!filled(t.hShare)&&!filled(o.withholding))note='H 股股息请按派息通知填预扣率'
   }
  }
  withholding=scale(o.withholding,withholding)
  if(filled(o.div)){income=+o.div;divCredit='none'}
 }
 if(std&&r==='美国'&&!option&&!filled(o.div)&&!x.fund&&x.group==='us'){
  qualified=(t.div+(t.long-t.div)*scale(t.qualified)/100)/100
 }
 if(t.mode==='manual'&&r==='其他地区'&&!option&&k==='HK'&&!filled(t.hShare)&&!filled(o.withholding)&&hShares.has(s))note='请填 H 股股息扣率'
 return {rate:+rate/100,long:+long/100,pool,withholding:+withholding/100,income:income/100,qualified,
  divCredit,exempt,problem,note,via,sourceSale:option&&(coin||k==='KR'||!t.fees.physical)?0:scale(o.saleHold)/100,extra:scale(o.extra)/100,
  raw:!!specific,divOverride:filled(o.div),special:!!specialUS.has(s)}
}

// Per-category, per-tax-year ledgers. Include qualifying losses only within
// the selected pool, apply annual allowances once, and never tax a gross loss.
export function assessTax(t,legs){
 const std=t.mode==='standard',r=std?t.region:'',years=new Map()
 const get=(day,rate)=>{
  const y=yearOf(day,r)
  if(!years.has(y))years.set(y,{y,buckets:new Map(),divs:[],day,rate})
  const book=years.get(y)
  if(book.day<=day){book.day=day;book.rate=rate}
  return book
 }
 let grossTax=0,incomeTax=0,credit=0,withheld=0,prepaid=0,relief=0,error=''
 const yearly=[]
 for(const leg of legs){
  const {tax:a}=leg
  if(a.problem)return {error:a.problem}
  if(a.note&&leg.incomes.length)return {error:a.note}
  const book=get(leg.end,leg.exitHome)
  const amt=leg.taxGain*(1-a.exempt)
  if(!book.buckets.has(a.pool))book.buckets.set(a.pool,[])
  const long=exceedsYear(leg.start,leg.end)
  book.buckets.get(a.pool).push({gain:amt,rate:long?a.long:a.rate,apply:long,pre:leg.saleTax*leg.exitHome})
  withheld+=leg.paymentTax
  prepaid+=leg.saleTax
  for(const v of leg.incomes){
   const b=get(v.day,v.home)
   // US common stock: exclude purchase day, include disposal day.
   const held=Math.min(leg.end,v.day+60)-Math.max(leg.start,v.day-61)
   const rate=a.qualified!=null&&held>60?a.qualified:a.income
   b.divs.push({amount:v.gross*v.home*(1-a.exempt),foreign:v.withheld*v.home,rate,mode:a.divCredit,
    home:v.home,domestic:!a.divOverride&&(a.via||r==='韩国'&&leg.x.market==='KR')})
  }
 }
 const already=new Set()
 for(const book of [...years.values()].sort((a,b)=>a.y-b.y)){
  const {y,rate:fx,buckets,divs}=book
  let allowance=scale(t.free),incomeFree=scale(t.divFree),available=filled(t.creditLimit)?+t.creditLimit:Infinity
  let base=0,localGain=0,localDiv=0,reduction=0,divSum=0,used=0,twHeld=0,saleCredit=0
  const rows=[]
  // Put ordinary share losses against other shares before using other losses.
  let otherLoss=0
  if(r==='德国'){
   const other=[...(buckets.get('equity')||[]),...(buckets.get('option')||[])]
   buckets.delete('option')
   buckets.set('equity',other)
  }
  // Use one deterministic order when different instruments arrive
  // in the same account. An identical ledger cannot depend on table order.
  const poolOrder=['shares','equity','option','coin','optionCoin','domestic','connect','fundIncome']
  for(const key of poolOrder){
   const bucket=buckets.get(key)
   if(!bucket)continue
   const lossKey=key==='option'?'optionLoss':key==='coin'?'coinLoss':key==='optionCoin'?'none':'losses'
   const eligible=!['connect','domestic','fundIncome'].includes(key)
   const own=eligible&&!already.has(lossKey)&&lossKey!=='none'?scale(t[lossKey]):0
   if(eligible)already.add(lossKey)
   let loss=own
   const entries=[]
   for(const z of bucket){
    if(z.gain<0&&t.offset&&eligible)loss-=z.gain
    else if(z.gain>0)entries.push({...z,key,eligible})
   }
   // US short- and long-term losses net within their own group first.
   if(r==='美国'&&t.offset&&eligible){
    for(const flag of [true,false]){
     let same=bucket.reduce((s,z)=>s+(z.apply===flag?Math.max(0,-z.gain):0),0)
     for(const item of entries)if(item.apply===flag){
      const v=Math.min(item.gain,same)
      same-=v;loss-=v;item.gain-=v
     }
    }
   }
   entries.sort((a,b)=>b.rate-a.rate||b.gain-a.gain||a.pre-b.pre)
   let separate=key==='option'?scale(t.optionFree):key==='coin'?scale(t.coinFree):0
   for(const z of entries){
    const off=Math.min(z.gain,Math.max(0,loss));z.gain-=off;loss-=off
    const exempt=Math.min(z.gain,separate);separate-=exempt;z.gain-=exempt;used+=exempt
    rows.push(z)
   }
   if(key==='equity'&&r==='德国')otherLoss+=Math.max(0,loss)
  }
  rows.sort((a,b)=>b.rate-a.rate||b.gain-a.gain||a.pre-b.pre)
  for(const z of rows){
   const german=r==='德国'&&z.key==='shares'?Math.min(z.gain,otherLoss):0
   otherLoss-=german;z.gain-=german
   const shared=['equity','shares'].includes(z.key)
   const exempt=shared?Math.min(z.gain,allowance):0
   allowance-=exempt;used+=exempt;z.gain-=exempt
   base+=z.gain
   const levy=z.gain*z.rate
   localGain+=levy
   saleCredit+=Math.min(levy,z.pre)
  }
  let paidOnDiv=0
  for(const z of divs)divSum+=z.amount
  if(r==='韩国'&&divSum+scale(t.krIncome)>20000000&&t.credit==='kr')error='全年利息和分红超过 2,000 万韩元，请改用实际税率'
  if(r==='中国台湾'){
   const existing=+t.otherForeign
   const amt=foreign=>Math.max(0,(+t.otherBase+(foreign>=1e6?foreign:0)-7500000)*.2-(+t.regularTax))
   const extra=amt(existing+base+divSum)-amt(existing)
   const capital=amt(existing+base)-amt(existing)
   localGain=capital;localDiv=extra-capital
   twHeld=divs.reduce((s,z)=>s+z.foreign,0)
   reduction=t.credit==='allow'?Math.min(Math.max(0,extra-saleCredit),twHeld,available):0
   // An allowed credit can cover a gain as well as a dividend, but
   // neither subtotal may go negative and no excess pays out as cash.
   const divReduction=Math.min(localDiv,reduction)
   paidOnDiv=Math.max(0,localDiv-divReduction)/fx
   saleCredit+=Math.max(0,reduction-divReduction)
   reduction=divReduction
  }else{
   // Identical ordering for the same set of positions, independent of UI order.
   divs.sort((a,b)=>b.rate-a.rate||a.foreign/Math.max(1e-10,a.amount)-b.foreign/Math.max(1e-10,b.amount)||a.home-b.home||b.amount-a.amount||Number(a.domestic)-Number(b.domestic)||a.mode.localeCompare(b.mode))
   for(const z of divs){
    const free=Math.min(z.amount,r==='德国'?allowance+otherLoss:incomeFree)
    if(r==='德国'){
     const off=Math.min(otherLoss,free);otherLoss-=off;allowance-=free-off;used+=free-off
    }else{incomeFree-=free;used+=free}
    const taxable=z.amount-free
    const liability=taxable*z.rate
    let usedCredit=0
    if(z.mode==='kr'&&!z.domestic)usedCredit=Math.min(liability,Math.min(z.foreign,taxable*.14)*1.1)
    else if(z.mode==='allow'||z.domestic){
     let eligible=Math.min(liability,z.foreign,available)
     if(r==='法国')eligible=Math.min(eligible,taxable*.128)
     if(r==='德国')eligible=Math.min(eligible,taxable*.25)
     if(z.domestic)eligible=Math.min(liability,z.foreign)
     else available-=eligible
     usedCredit=r==='德国'?Math.min(liability,eligible*1.055):eligible
    }
    localDiv+=liability
    reduction+=usedCredit
    credit+=usedCredit/z.home
    paidOnDiv+=(liability-usedCredit)/z.home
   }
  }
  // A withholding on a disposal is an advance up to the tax on that sale.
  // Any excess remains withheld. We assume no cash refund or carry-forward.
  const gainDue=Math.max(0,localGain-saleCredit)/fx
  grossTax+=gainDue;incomeTax+=paidOnDiv
  if(r==='中国台湾')credit+=reduction/fx
  relief+=saleCredit/fx
  yearly.push({year:y,base,income:divSum,used,gainTax:localGain,divTax:localDiv,credit:reduction+saleCredit,home:t.home})
 }
 const total=withheld+prepaid+grossTax+incomeTax
 if(!Number.isFinite(total))error='计税条件不完整，请核对税率和汇率'
 return {error,withheld,prepaid,capital:grossTax,dividend:incomeTax,credit:credit+relief,total,yearly}
}
