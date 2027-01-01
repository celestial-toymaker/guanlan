import {$,esc,btn,opt,external,toast} from './base.js'
import {goals,GPT,providers,RULE} from './joint.js'

const services={
 openai:['OPENAI_API_KEY','https://platform.openai.com/api-keys'],
 deepseek:['DEEPSEEK_API_KEY','https://platform.deepseek.com/api_keys'],
 gemini:['GEMINI_API_KEY','https://aistudio.google.com/apikey'],
 claude:['ANTHROPIC_API_KEY','https://platform.claude.com/settings/keys'],
 openrouter:['OPENROUTER_API_KEY','https://openrouter.ai/settings/keys'],
 compatible:['GUANLAN_COMPAT_API_KEY','']
}
const formats={schema:'固定字段 · JSON Schema',json:'JSON 对象',prompt:'通用模式'}
const models={[GPT[0]]:'GPT-6.3',[GPT[1]]:'GPT-6.2',deepseek:'DeepSeek',gemini:'Gemini',claude:'Claude',openrouter:'OpenRouter',compatible:'自定义接口 · OpenAI 兼容'}
const choices={rules:'只按统一规则',...models,double:'两个模型各选一次'}
let service={configured:false}

export async function setup(ctx){
 service=await ctx.api('gpt-status').catch(()=>({configured:false}))
 return service
}
const selected=p=>p.judge==='rules'?[]:p.judge==='double'?[p.primary||GPT[0],p.secondary||GPT[1]]:[p.judge]
function slot(id){
 const provider=GPT.includes(id)?'openai':id
 const info=service.providers?.[provider]
 return {provider,model:provider==='openai'?id:info?.model||'',revision:info?.revision||''}
}
export const reviewersFor=p=>selected(p).map(slot)
const providerName=s=>s.provider==='openai'?models[s.model]:providers[s.provider]
const hasKey=cfg=>cfg.source!=='none'&&!cfg.keyless
const summary=cfg=>cfg?.invalid?'启动时的设置不完整':!cfg?.configured?cfg?.source==='environment'?'请填写模型名称':'尚未设置':cfg.source==='environment'?'使用环境变量':'已临时设置'

export function checkSetup(p,latest){
 if(!p.reviewers)return latest.configured?'':'没有设置 API 密钥'
 if(p.reviewers.length!==(p.judge==='double'?2:1))return '请选择模型'
 if(new Set(p.reviewers.map(v=>v.provider+'|'+v.model)).size!==p.reviewers.length)return '请选两个不同的模型'
 if(!latest.providers||latest.version!==RULE)return '未能核对模型设置，请刷新页面'
 for(const s of p.reviewers){
  const info=latest.providers[s.provider]
  if(!info?.configured)return '还需设置'+(s.provider==='compatible'?'':' ')+providerName(s)
  if(s.revision!==info.revision||!s.model||(s.provider!=='openai'&&s.model!==info.model))return '模型设置已更改，请刷新后确认'
 }
 return ''
}

function status(p){
 if(p.judge==='rules'){
  const count=Object.values(service.providers||{}).filter(s=>s.configured).length
  return count?'已设置 '+count+' 个服务 · 本次不用':'本机计算'
 }
 const issue=checkSetup({...p,reviewers:reviewersFor(p)},service)
 if(issue)return issue
 if(p.judge==='double')return '两个模型均已设置'
 return summary(service.providers[slot(p.judge).provider])
}
function judgeHint(p){
 const selected=reviewersFor(p)
 if(!selected.length)return ''
 if(checkSetup({...p,reviewers:selected},service))return '设置完成前，只按统一规则筛选。'
 const names=selected.map(s=>{
  const destination=s.provider==='compatible'?service.providers.compatible.base:providers[s.provider]
  return destination+' · '+s.model
 })
 return '几份方案接近时，由 '+names.join(' 和 ')+' 参与选择。每份只发送 14 项匿名指标，另附期限和偏好。'+
  (selected.length===2?'每个模型各评一次，取平均加分。':'')+'服务商可能按用量收费。'
}
export function judgeSetup(p){
 return `<label class="field">筛选偏好<select name="goal">${opt(Object.fromEntries(Object.entries(goals).map(([k,v])=>[k,v[0]])),p.goal)}</select></label>
 <label class="field">组合筛选方式<select name="judge">${opt(choices,p.judge)}</select></label>
 <div id="pairSelect" ${p.judge==='double'?'':'hidden'}>
 <label class="field">第一个模型<select name="primary">${opt(models,p.primary||GPT[0])}</select></label>
 <label class="field">第二个模型<select name="secondary">${opt(models,p.secondary||GPT[1])}</select></label>
 </div>
 <div class="judgeStatus between"><small id="keyStatus">${esc(status(p))}</small>${btn('openKey','模型与密钥','','ghost blue')}</div>
 <p class="hint" id="judgeHint" ${p.judge==='rules'?'hidden':''}>${esc(judgeHint(p))}</p>`
}
export function paintSetup(p){
 if(!$('#judgeHint'))return
 $('#pairSelect').hidden=p.judge!=='double'
 $('#judgeHint').hidden=p.judge==='rules'
 $('#judgeHint').textContent=judgeHint(p)
 $('#keyStatus').textContent=status(p)
}

function settingsFields(provider,p){
 const cfg=service.providers[provider]
 const [env,link]=services[provider]
 const custom=provider==='compatible',router=provider==='openrouter'
 const gpt=selected(p).find(k=>GPT.includes(k))||GPT[0]
 const label=custom?'例如 finance-chat':router?'服务商/模型名':'服务商提供的模型名称'
 const model=provider==='openai'?gpt:cfg.model
 const address=custom?`<label class="field apiField">接口地址 · OpenAI 兼容<input type="url" id="apiBase" spellcheck="false" autocomplete="off" placeholder="https://example.com/v1" maxlength="512" value="${esc(cfg.base)}"></label>
 <p class="hint">只填可信的 HTTPS 地址。本机可用 HTTP。末尾可带 /chat/completions。</p>
 <label class="check"><input type="checkbox" id="localOnly" ${cfg.keyless?'checked':''}> 本机接口无需密钥</label>`:''
 return `<div class="apiState between"><small>${esc(summary(cfg))}</small>${external(link,'获取密钥')}</div>
 ${address}
 <div class="modelOptions">
 ${provider!=='openai'?`<label class="field apiField">模型名称<input id="apiModel" autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="160" value="${esc(model)}" placeholder="${label}"></label>`:''}
 ${custom||router?`<label class="field apiField">返回格式<select id="apiFormat">${opt(formats,cfg.mode)}</select></label>`:''}
 </div>
 <label class="field apiField" id="secretLabel" ${cfg.keyless?'hidden':''}>API 密钥<input type="password" id="apiSecret" autocomplete="new-password" autocapitalize="none" spellcheck="false" maxlength="1024" placeholder="${hasKey(cfg)?'留空沿用当前密钥':'粘贴这个服务的密钥'}"></label>
 <p class="hint">临时设置保留到本机服务关闭。保存时不会调用模型。</p>
 <details class="apiHelp"><summary>启动时自动设置${router||custom?'和返回格式说明':''}</summary>
 <p class="hint">启动前设置环境变量 <code>${env}</code>。${router?'另填 OPENROUTER_MODEL。':custom?'另填 GUANLAN_COMPAT_BASE_URL 和 GUANLAN_COMPAT_MODEL。':''}清除临时设置后会恢复启动时的设置。</p>
 ${custom||router?'<p class="hint">不确定接口支持哪种格式时，选通用模式。如果支持 JSON Schema，选固定字段。观澜会逐项核对所有返回结果。</p>':''}</details>
 ${cfg.configured?`<div class="testConnection"><button type="button" class="btn ghost blue" id="tryModel">用示例测试一次<small>可能计费</small></button><small>${esc(model)}</small></div>`:''}
 <div class="connectionFooter"><p role="status" id="keyMessage"></p>
 <div class="between keyButtons"><span>${cfg.source==='memory'?btn('clearKey','清除临时设置'):''}</span>${btn('applyKey','临时使用','','primary')}</div></div>`
}

async function checkConnection(ctx,target,button){
 const message=$('#keyMessage')
 button.disabled=true
 message.className='hint'
 message.textContent='正在用两份虚拟方案测试…'
 try{
  const result=await ctx.api('test-model',target)
  if(button.parentElement.hidden||!button.isConnected)return
  message.className=result.ok?'gain':'loss'
  message.textContent=result.ok?result.model+' 已返回完整评分。':result.message||'测试失败。'
 }catch{
  if(button.parentElement.hidden||!button.isConnected)return
  message.className='loss'
  message.textContent='未能连接本机服务，请刷新后重试。'
 }finally{button.disabled=false}
}

export function keyDialog(ctx,p){
 if(!service.providers){toast('暂时读不到服务设置，请刷新页面后重试。');return}
 const choices=selected(p)
 const focus=choices.find(id=>!service.providers[slot(id).provider].configured)||choices[0]||GPT[0]
 const names=Object.fromEntries(Object.entries(providers).map(([k,name])=>[k,(k==='compatible'?models.compatible:name)+(service.providers[k]?.configured?' · 已设置':'')]))
 ctx.modal('模型与密钥',`<label class="field apiField">服务<select id="apiProvider">${opt(names,slot(focus).provider)}</select></label><div id="modelFields"></div>`)
 const provider=$('#apiProvider'),host=$('#modelFields')
 function show(){
  const target=provider.value,info=service.providers[target]
  if($('#apiSecret'))$('#apiSecret').value=''
  host.innerHTML=settingsFields(target,p)
  host.dataset.revision=info.revision
  const input=$('#apiSecret'),local=$('#localOnly'),test=$('#tryModel')
  if(local)local.onchange=()=>{
   input.value=''
   $('#secretLabel').hidden=local.checked
  }
  if(test){
   const model=target==='openai'?selected(p).find(id=>GPT.includes(id))||GPT[0]:info.model
   test.onclick=()=>checkConnection(ctx,{provider:target,model,revision:info.revision},test)
  }
  host.oninput=()=>{
   if(test)test.parentElement.hidden=true
   $('#keyMessage').textContent=''
  }
  host.onkeydown=e=>{
   if(e.key==='Enter'&&!e.isComposing&&e.target.tagName==='INPUT'){
    e.preventDefault()
    $('#dialog [data-do="applyKey"]').click()
   }
  }
 }
 provider.onchange=show
 show()
 $('#dialog').addEventListener('close',()=>{host.replaceChildren()}, {once:true})
 provider.focus()
}

export async function keyAction(ctx,clear,button,p){
 const input=$('#apiSecret'),message=$('#keyMessage'),choice=$('#apiProvider')
 if(!input||choice.disabled)return false
 const provider=choice.value,cfg=service.providers[provider]
 const key=clear?'':input.value.trim()
 const payload={provider,revision:$('#modelFields').dataset.revision,key}
 const fail=reason=>{message.className='loss';message.textContent=reason;return false}
 if(!clear){
  const custom=provider==='compatible'
  const keyless=!!$('#localOnly')?.checked
  const model=$('#apiModel')?.value.trim()||''
  const base=$('#apiBase')?.value.trim()||''
  const reuse=hasKey(cfg)&&!key&&!keyless
  if(provider!=='openai'&&(!/^[A-Za-z0-9][A-Za-z0-9._/+:~-]{0,159}$/.test(model)||/^(sk-|aiza)/i.test(model)))return fail('请填写服务商提供的模型名称。')
  if(provider==='openrouter'&&!/^[^/]+\/[^/]+$/.test(model))return fail('请按「服务商/模型名」填写。')
  if(custom){
   let url
   try{url=new URL(base)}catch{return fail('请填写完整的接口地址。')}
   const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
   if((url.protocol!=='https:'&&!(local&&url.protocol==='http:'))||url.username||url.password||url.search||url.hash)return fail('请使用 HTTPS 地址，不要在地址中放密钥或查询参数。')
   if(keyless&&!local)return fail('只有本机接口可以不填密钥。')
   if(reuse&&base.replace(/\/+$/,'').replace(/\/chat\/completions$/,'')!==cfg.base)return fail('接口地址已改变，请重新填写这个地址的密钥。')
  }
  if(!reuse&&!keyless&&(!/^[!-~]{1,1024}$/.test(key)||provider==='openai'&&!/^sk-[!-~]{17,509}$/.test(key)))return fail('请核对这个服务的 API 密钥。')
  Object.assign(payload,{model,base,keyless,reuse,mode:$('#apiFormat')?.value||cfg.mode})
 }
 input.value='';button.disabled=choice.disabled=true
 try{
  service=await ctx.api('gpt-key',payload)
  if(choice.isConnected&&$('#dialog').open)ctx.close()
  paintSetup(p)
  toast(clear?'已清除 '+providers[provider]+' 的临时设置。':providers[provider]+' 已设置。')
  return true
 }catch{return fail('未能保存，请核对输入。其他页面改过设置时，请刷新后重试。')}
 finally{button.disabled=choice.disabled=false}
}
