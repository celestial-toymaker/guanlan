import {fmt} from './base.js'
import {judgeRequest,resolveSearch,prepareAllocation,expandMarket,jointSearch,providers} from './joint.js'
import {checkSetup} from './model-settings.js'
export {setup} from './model-settings.js'
import {optionsAccess} from './investor.js'
import {isCoin,spotHistory} from './listed-analysis.js'
import {validBook} from './option-analysis.js'

let worker=null,pending=null

export function cancelSearch(){
 if(worker)worker.terminate()
 if(pending)pending(null)
 worker=pending=null
}
async function runSearch(profile,market,prepared,details){
 if(typeof Worker==='function'){
  let job
  try{
   job=worker=new Worker(new URL('./joint-worker.js',import.meta.url),{type:'module'})
   const result=await new Promise((resolve,reject)=>{
    pending=resolve
    worker.onmessage=e=>resolve(e.data)
    worker.onerror=e=>{e.preventDefault();reject()}
    worker.onmessageerror=reject
    worker.postMessage({profile,market,prepared,details})
   })
   if(!result)return null
   if(result.result)return result.result
  }catch{
   // Fall through on browsers without module workers.
  }finally{if(worker===job)cancelSearch()}
 }
 return jointSearch(profile,market,prepared,details)
}
export async function screen(ctx,p,model,matrix,quotes,history,fresh,statusLine,submitted){
 const opts=p.kinds.includes('期权')&&!optionsAccess(p)&&p.limit>0
 let series={},quoteIssue=''
 if(opts&&p.underlier==='AUTO'){
  statusLine('正在核对股票和 ETF 期权的买卖价…')
  const data=await ctx.api('joint/'+p.currency).catch(()=>null)
  if(!data){
   quotes=[]
   quoteIssue='这次没能读取证券期权报价。更新行情后可以重新比较。'
  }else{
   if(data.updated!==model.updated)throw Error('行情刚刚更新，请刷新后再试。')
   ;({quotes,history,series}=expandMarket(p,data))
  }
 }else if(opts&&!isCoin(p.underlier)){
  const d=await ctx.detail(p.underlier,p.currency).catch(()=>null)
  if(!d){quotes=[];quoteIssue='缺少这份合约的标的行情，本次无法加入期权。'}
  else{
   series[p.underlier]=d
   history[p.underlier]=spotHistory(p.underlier,d)
  }
 }
 if(!fresh())return null
 const ready=prepareAllocation(p,model,matrix,opts?quotes:[],history,Date.now(),series)
 if(quoteIssue)ready.reason=quoteIssue
 const ds={}
 if(p.limit>0)await Promise.all(ready.symbols.map(async s=>ds[s]=await ctx.detail(s,p.currency)))
 if(!fresh())return null
 statusLine('正在比较 '+ready.variants.length+' 种现货配法'+(ready.stats.contracts?'和 '+fmt(ready.stats.contracts,0)+' 份期权':'')+'…')
 const result=await runSearch(p,model,ready,ds)
 if(!result||!fresh())return null
 const answers=[]
 let fallback=''
 if(p.judge!=='rules'&&judgeRequest(result,p)){
  if(!submitted)fallback='点击「生成我的组合」后才会调用模型。本次先按统一规则显示。'
  else{
   const latest=await ctx.api('gpt-status').catch(()=>({configured:false}))
   if(!fresh())return null
   const issue=checkSetup(p,latest)
   if(issue)fallback=issue+'。本次只按统一规则筛选。'
   const n=p.judge==='double'?2:1
   for(let i=0;!fallback&&i<n;i++){
    const ask=judgeRequest(result,p,!!i)
    const who=providers[ask.provider]||'GPT'
    statusLine('已比较 '+fmt(result.stats.compared,0)+' 份方案。'+who+' 正在为 '+result.slate.length+' 份接近的方案打分'+(n===2?'（'+(i+1)+'/2）':'')+'…')
    const answer=await ctx.api('portfolio-judge',ask).catch(()=>({ok:false,message:'连接失败'}))
    if(!fresh())return null
    if(!answer?.ok){fallback=who+' '+(answer?.message||'未完成评分')+'。本次只用统一规则。';break}
    answers.push(answer)
   }
   if(!fallback&&p.reviewers&&n===2){
    const current=await ctx.api('gpt-status').catch(()=>({configured:false}))
    if(!fresh())return null
    const reason=checkSetup(p,current)
    if(reason){answers.length=0;fallback=reason+'。本次只按统一规则筛选。'}
   }
  }
 }
 const plan=resolveSearch(result,p,answers)
 if(fallback&&plan.comparison)plan.comparison.why=fallback
 if(plan.op){
  const q=plan.op.q
  if(q.expiry<=Date.now()||q.listed&&Date.now()>=q.validUntil||!q.listed&&(!validBook(q)||Date.now()-q.timestamp>86400000))throw Error('合约已到期或报价已过期，请先更新报价。')
 }
 return {plan,ds}
}
