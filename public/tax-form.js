import {$,esc,opt,btn,prices,read,write,external,toast,amountDigits} from './base.js'
import {regions,homeCurrencies,marketNames,currencyOf,preset,validateProfile,marketSources,sources,asReviewed,filled} from './tax-rules.js'
import {cashContext} from './cash-ledger.js'

const memoryKey='personal-cash-v1'
const optional='账单有记录时填写'
const list=v=>Object.fromEntries(v.map(x=>[x,x]))
const labels={account:'身份与税率',orders:'交易费用',bank:'转账与持有',individual:'单项修正'}
const fixed=['min','cap','per','fixed','incomeMin','incomeMax','incomeFixed','clearing','custodyPer','incomePer','exercise','exerciseMin','assignment']
const choices=(key,name,items,current)=>`<label class="field">${name}<select name="${key}">${opt(items,String(current))}</select></label>`
const yes=(key,label,v)=>`<label class="check"><input type="checkbox" name="${key}" ${v?'checked':''}>${label}</label>`
const num=(key,name,v,unit='%',hint='',required=false)=>`<label class="field">${name}<span class="txInput"><input name="${key}" type="number" inputmode="decimal" min="0" max="${unit==='%'?100:1e14}" step="any" value="${esc(v??'')}" ${required?'required':''} placeholder="${esc(hint||'未填')}"><i>${unit}</i></span></label>`
const grid=(...args)=>`<div class="txGrid">${args.filter(Boolean).join('')}</div>`
const note=s=>`<p class="hint">${s}</p>`
const group=(name,fields,tip='')=>`<div class="txGroup"><h3>${name}</h3>${fields}${tip?note(tip):''}</div>`
export const ruleLinks=(ids)=>`<div class="links">${ids.split(' ').filter(k=>sources[k]).map(k=>external(sources[k][1],sources[k][0])).join('')}</div>`
export function referenceBlock(region){
 return `<details class="txRefs"><summary>税率和费用出处 · ${asReviewed} 核对</summary>${ruleLinks((regions[region]?.refs||'')+' '+marketSources)}${note('只按本页列明的情形估算，实际扣款以券商记录和当地规定为准。历史比较统一使用当前设置。')}</details>`
}
export function loadPreferences(){
 const saved=read(memoryKey,null)
 if(!saved)return null
 try{if(!validateProfile(saved))return saved}catch{}
 return null
}
export async function initCash(st,api){
 const profile=st.tax
 if(!profile){st.account=null;st.taxIssue='';return}
 try{
  let tape=st.tape
  if(!tape||tape.updated!==st.data.updated){
   if(st.status.settlement)tape=await api('settlement')
   else{
    const result=await fetch('/settlement.json.gz',{cache:'no-store'})
    if(!result.ok||!result.body)throw Error('分红资料暂时不可用')
    tape=await new Response(result.body.pipeThrough(new DecompressionStream('gzip'))).json()
   }
  }
  if(profile!==st.tax)return
  if(tape.format!==1||tape.asOf!==st.data.asOf||tape.updated!==st.data.updated)throw Error('分红和行情日期不一致，请更新数据')
  st.account=cashContext(profile,tape,st.cur)
  st.tape=tape;st.taxIssue=''
 }catch(error){
  if(profile!==st.tax)return
  st.account=null
  st.taxIssue=error instanceof RangeError?error.message:'分红或汇率与行情不匹配，请更新数据'
 }
}
export function taxStrip(st){
 const a=st.account
 const active=!!a
 const header=st.taxIssue?'税后试算不可用':active?'税后净回报':'统一榜 · 未计个人税'
 const status=st.taxIssue?esc(st.taxIssue):active?`${esc(st.tax.region)} · ${prices(a.amount,st.cur,amountDigits(st.cur))}<span class="txWide"> · 按已设置的税费试算</span>`:
 '<span class="txWide">填入本金、税率和券商收费，按到手金额比较。</span>'
 return `<div class="taxStrip ${active?'active':''}"><div class="wrap between"><div><b>${header}</b><span>${status}</span></div>
 <div class="flex">${st.tax?'<button type="button" data-do="taxOff">恢复统一榜</button>':''}<button data-do="tax" type="button" class="txEdit">${st.tax?'调整税费':'设置税费'}</button></div></div></div>`
}
function accountFields(t,region){
 const rule=regions[region],std=t.mode==='standard',r=std?region:'',unit=t.home
 const field=(key,label,sign='%',prompt='',required=false)=>num(key,label,t[key],sign,prompt,required)
 const income=(key,label)=>field(key,label,'%','按自己的税档填',true)
 const money=(key,label,req=false)=>field(key,label,unit,'没有填 0',req)
 let body=grid(
  region!=='其他地区'&&choices('mode','计算方式',{standard:'常用个人情形',manual:'按账单或实际税率填'},t.mode),
  !std&&choices('home','计税币种',list(homeCurrencies),t.home),
  std?`<div class="txText"><small>计税币种</small><b>${unit}</b></div>`:yes('usPerson','有美国纳税身份',t.usPerson))
 body+=`<p class="txExplain">${std?rule.help:'按实际适用税率计算。填卖出差价的税率，分红另算。境外已扣的税在下面单独填，避免重复计入。'}</p>`
 if(r==='中国台湾'){
  body+=grid(money('otherBase','不含海外所得的基本所得额',true),money('otherForeign','已有海外所得',true),money('regularTax','一般所得税额',true))
 }else if(['加拿大','澳大利亚'].includes(r)){
  body+=grid(income('marginal','边际税率'))
 }else if(r==='美国'){
  body+=grid(income('gain','短期卖出收益'),income('long','长期收益 · 通常 0 / 15 / 20'),income('div','普通股息'),field('qualified','符合条件的美股股息占比'),field('additional','州税与其他附加税率'))
  body+=note('先按券商标为合格的普通美股股息比例，再逐笔检查除息日前后各 60 天内持有是否超过 60 天。基金、房地产信托和对冲持仓请按税单单项修正。')
 }else if(r==='英国'){
  body+=grid(income('gain','卖出收益'),income('div','股息'),field('fundRate','境外基金卖出收益','%','未确认就留空'))
  body+=yes('fundIncome','境外基金卖出收益按普通收入处理，不用资本收益免税额',t.fundIncome)
 }else if(!std)body+=grid(income('gain','卖出差价'),income('div','收到的分红'))
 else body+=`<div class="txReadout">股票卖出差价 <b>${r==='韩国'?'境外 ':''}${t.gain}%</b> <i></i>本地分红税率 <b>${t.div}%</b></div>`
 body+=grid(field('interest','参考利息的实际税率','%','留空改与本金比'))
 if(r==='中国内地')body+=grid(choices('hkRoute','港股买入渠道',{direct:'直接持有',connect:'港股通 · 已确认符合条件'},t.hkRoute))
 if(r==='韩国')body+=grid(money('krIncome','已有利息和分红 · 每年'),field('koreanOption','境内证券期权税率','%','按实际分类填'))
 if(r==='韩国'||r==='英国'||r==='德国'||!std){
  body+=group('每年还能用的免税额',grid(money('free',r==='德国'?'资本收益和股息共用':'股票卖出收益'),(r==='英国'||!std)&&money('divFree','现金分红'),
   (r==='韩国'||!std)&&money('optionFree','证券期权'),!std&&money('coinFree','加密现货')),
   '已用过的部分请先减去。每个纳税年度按相同剩余额度试算，一份组合里的持仓共用。')
 }
 body+=group('股息到账前已扣的税',grid(
  field('usSource','美股普通分红','%','按券商扣税填',true),field('krSource','韩国公司分红','%','按券商扣税填',true),
  field('hkSource','其他港股分红','%','按券商扣税填',true),field('hShare','内地公司 H 股分红','%','查派息通知'),field('bondSource','美国债券基金分配','%','沿用美股，按账单改写')),
  '请核对派息方的注册地和收入类别。美国债券基金可能有免预扣部分。港股通合资格分红单独按 20% 计。韩国本地居民的本地股息税已在上面计算。')
 if(std&&rule.treaty)body+=`<div class="txProse">${yes('eligibleTreaty',`美国券商已接受协定待遇，普通股息按 ${rule.treaty}% 扣税`,!!t.eligibleTreaty)}</div>`
 const modes=r==='韩国'?{kr:'韩国券商按规定补扣'}:{}
 if(!std||t.div>0||['英国','加拿大','澳大利亚','美国'].includes(r)){
  body+=grid(choices('credit','境外已扣的税',{...modes,none:'暂不抵，或填的是应补税率',allow:'已确认可以在限额内抵税'},t.credit),
   t.credit==='allow'&&field('creditLimit','每年剩余可抵税款',unit,'留空按本地应纳税上限'))
 }
 body+=`<details><summary>期权、加密资产和可抵亏损</summary>${grid(
   !['美国','中国台湾'].includes(r)&&field('option','证券期权收益','%','未确认就留空'),
   r!=='美国'&&field('coin','加密现货收益','%','未确认就留空'),field('optionCoin','加密期权收益','%','未确认就留空'),
   money('losses','已确认可抵股票收益的亏损'),
   !t.optionSame&&money('optionLoss','可抵证券期权收益的亏损'),!t.coinSame&&money('coinLoss','可抵加密现货收益的亏损'))}
   ${!std?`<div class="txChecks">${yes('offset','同类卖出盈亏可以互抵',t.offset)}${yes('optionSame','证券期权和股票合并计税',t.optionSame)}${yes('coinSame','加密现货和股票合并计税',t.coinSame)}</div>`:''}
   ${note('留空的特殊品种不参加税后比较，确认免税请填 0。上面的亏损指本次投资外、仍可抵扣的金额，同一方案只用一次。')}</details>`
 return body+referenceBlock(region)
}
function orders(t,key){
 const f=t.fees,o=f.orders[key],unit=currencyOf(key),option=key.length===3
 const n=(k,label,hint='')=>num('orders.'+key+'.'+k,label,o[k],fixed.includes(k)?unit:'%',hint)
 return choices('venue','市场和产品',marketNames,key)+
 group('每笔委托',grid(n('buy','买入佣金'),n('sell',option?'结算额另收费率':'卖出佣金'),n('per',option?'每份合约另收':'每股或每单位另收'),n('min','每笔佣金最低收费'),n('cap','每笔佣金上限 · 0 不限'),n('fixed','每笔平台费'),n('clearing',option?'每份另收清算或监管费':'每单位另收清算费'),n('serviceTax','佣金和平台费的附加税率'),
  n('buyOther','其他买入费用'),n('sellOther',option?'其他交割费用':'其他卖出费用'),n('slip',option?'买入滑点':'单边滑点'),option&&n('settleSlip','结算时额外损耗'),!option&&n('spread','买卖两价的总差距')),
  option?'附加税只按券商佣金和平台费算，已含税填 0。清算费按合约数量另收，不受最低佣金影响。按卖方报价买入，价差已经体现在价格里。每份佣金、最低收费和平台费只在买入时算一次。行权和结算的费用在下方填写。':'清算费按数量另收，已含在佣金或市场收费里时填 0。附加税只按佣金和平台费算。先将按成交额和按股数收费的两部分相加，再应用最低收费和上限。买卖两边各算半个价差。滑点是成交价偏离预期的幅度。')+
 (option?group('行权与结算',grid(n('exercise','券商每份行权费'),n('exerciseMin','每次行权最低收费'),n('assignment','交收或过户固定费')),
 '到期有收款才计算交割费用。交易所列明的费用按合约另算。实物交收的股票按对应市场费率另算，券商转收的转手费可填在固定费里。'):
 group('交易税与市场收费',grid(n('stampBuy','覆盖买入税费率','留空按市场规则'),n('stampSell','覆盖卖出税费率','留空按市场规则')),
 '只覆盖市场税费。券商把它打包在佣金里时，两项填 0。实际交易所费率和转收费率可能不同。'))+
 group('持有与分红',grid(n('custody','额外托管费 · 每年'),n('custodyPer',option?'每份合约年托管费':'每股或每份年托管费'),!option&&n('incomePer','每次分红每单位另收'),!option&&n('income','每次收息手续费'),!option&&n('incomeMin','收息费下限'),!option&&n('incomeMax','收息费上限 · 0 不限'),!option&&n('incomeFixed','每次收息固定费')),
 '基金自身管理费已反映在价格里，这里只填账户另收的费用。每单位托管费按天分摊，每次分红的按量和固定收费另加在收息费上限外。')+
 `<details><summary>市场默认费用</summary><div class="txChecks">${yes('fees.sec','美股卖出 · SEC 每百万美元 20.60 美元',f.sec)}
 ${yes('fees.taf','美股卖出 · FINRA 每股 0.000195 美元，最高 9.79 美元',f.taf)}
 ${yes('fees.hkClearing','港股结算费 · 双边各 0.0042%',f.hkClearing)}
 ${yes('fees.channel','港股通证券组合费 · 每年 0.008%',f.channel)}
 ${yes('fees.coinBridge','加密期权先购币、结算后卖币，计入现货买卖费用',f.coinBridge)}
 ${yes('fees.physical','实物交收后立即平掉股票，计入股票交易税费',f.physical)}</div>
 ${note('港股普通股票两边各收 0.1% 印花税，向上取整到港元。另有交易费 0.00565%、证监会征费 0.0027% 和财汇局征费 0.00015%。韩股按卖出额的 0.05% 加 0.15% 估算。美国费用按券商转收并向上取整至美分估算。')}
 ${ruleLinks(marketSources+' chFee')}</details>`
}
function funding(t){
 const f=t.fees
 const n=(key,label,money=false)=>num('fees.'+key,label,f[key],money?t.currency:'%')
 return group('入金和出金',grid(n('deposit','入金固定费',true),n('depositRate','入金按金额收取'),n('intermediary','中转行或汇款费合计',true),
  n('withdraw','出金固定费',true),n('withdrawRate','出金按金额收取'),n('other','其他一次性费用',true)),
  '一份组合只收一次。出金比例按税费扣完后可取的金额算。转仓、网络转账等固定费用可合并填入其他费用。')+
 group('换汇',yes('fees.chargeFX','跨币种交易时换汇',f.chargeFX)+grid(n('buyFX','买入换汇成本'),n('sellFX','卖出换回成本'),n('payoutFX','分红换回成本'),n('fxFixed','每次固定费用',true),n('fxMin','每次按比例收费下限',true)),
 `本金和转账固定费按 ${t.currency} 填写。切换计价货币后，改用新币种出入金，换汇费会重新计算。换汇成本包括汇率加价及按比例收取的手续费。按每笔买卖、每次分红折回当前计价货币，已有外币且不换汇时取消勾选。`)+
 group('持续收费',grid(n('annual','账户管理费 · 每年'),n('monthly','每月固定费用',true),n('annualFixed','年费 · 按天分摊',true),
  n('borrowed','投入中借款占比'),n('finance','融资年利率')),
 '管理费按持仓市值计，从买入日到下月同一天算一个月，不足一个月也按一期收。遇到没有对应日期的月份按月末算。借款只用于估计利息，不增加可投资金额。')+
 yes('fees.includeTradeCosts','允许把直接交易费用计入买卖成本，减少应税收益',f.includeTradeCosts)
}
function single(t,assets,s){
 const a=assets.find(x=>x.symbol===s),o=t.overrides[s]||{},unit=a?.ccy||'USD'
 const n=(key,name,cost=false)=>num('override.'+key,name,o[key],cost?unit:'%',optional)
 const existing=Object.keys(t.overrides).filter(k=>Object.values(t.overrides[k]).some(filled))
 return choices('symbol','资产',Object.fromEntries([...assets].sort((a,b)=>a.symbol.localeCompare(b.symbol)).map(x=>[x.symbol,x.symbol+' · '+x.name])),s)+
 group('按实际税单修正',grid(n('gain','证券卖出收益税率'),n('withholding','股息实际预扣率'),n('div','分红在当地还需补缴'),n('saleHold','卖出总额预扣率'),
 n('option','证券期权收益税率'),n('coin','加密现货收益税率'),n('optionCoin','加密期权收益税率'),n('exempt','收益中免征的比例'),n('extra','另收年费率'),n('unitYear','每股或每份年费',true),n('unitIncome','每单位分红另收费',true)),
 '只影响这一项。每单位费用覆盖所选市场同名项目，可用于存托、代收或登记费用。分红补缴率按税前分红金额填写，填后不会再扣一次抵免。卖出预扣先从本次卖出应付税款中扣，超额部分不假设会退还。')+
 group('用实际账单替换自动收费',grid(n('buyCharge','买入总手续费',true),n('sellCharge','卖出总手续费',true),
  n('optionBuy','期权买入总手续费',true),n('optionSell','期权交割总手续费',true)),
 '每笔固定总额替换佣金、平台和市场收费。期权交割费只替换合约本身的费用，交收股票或买卖币的费用按市场另计。价差、滑点、换汇及持有费用仍单独计算。清空后恢复市场设置。')+
 `<button type="button" class="btn" name="resetOne">重置这一项</button>${existing.length?note('已有单项修正 · '+existing.map(esc).join('、')):''}`
}

async function changeProfile(ctx,profile,remember){
 const {st,render,close,api}=ctx
 const previous=st.tax
 const trial={...st,tax:profile}
 await initCash(trial,api)
 if(trial.taxIssue)throw new Error(trial.taxIssue)
 if(previous!==st.tax||st.data!==trial.data||st.cur!==trial.cur)throw new Error('行情已切换，请重新打开设置')
 const saved=write(memoryKey,remember?profile:null)
 Object.assign(st,{tax:profile,account:trial.account,tape:trial.tape,taxIssue:'',taxVersion:(st.taxVersion||0)+1,
  sort:profile?'ret':'score',dir:-1,page:1,sym:'',lastTerm:null})
 close()
 await render()
 toast(!saved?'浏览器未保存更改。':profile?'已按税后净回报重新计算。':'已恢复统一榜。')
}
export function disableTax(ctx){return changeProfile(ctx,null,false)}
export function openTax(ctx,asset=''){
 const {st,modal}=ctx
 if(!st.data){toast('请先读取本机行情。');return}
 let region=st.tax?.region||st.profile?.region||''
 if(!Object.hasOwn(regions,region))region=''
 const amount=st.profile?.currency===st.cur&&st.profile.amount>0?st.profile.amount:Math.round(10000*(st.data.method.fx[st.cur]?.value||1))
 let t=st.tax?structuredClone(st.tax):preset(region||'其他地区',amount,st.cur)
 let symbol=st.by[asset]?asset:st.by[st.code]?st.code:st.sym||st.data.assets[0].symbol
 let venue=st.by[symbol]?.market||'US',tab=asset&&region?'individual':'account'
 let remember=!!loadPreferences()
 const dialog=$('#dialog')
 modal('税费设置','<form id="taxForm" autocomplete="off"><div id="taxContent"></div><div id="taxError" role="alert" hidden></div><div id="taxBar"></div></form>')
 const form=$('#taxForm'),showError=message=>{
  const p=$('#taxError');p.hidden=!message;p.textContent=message
 }
 function draw(){
  const top=grid(choices('region','税务居民所在地',{'':'请选择地区',...list(Object.keys(regions))},region),
   num('amount','用于比较的本金',t.amount,t.currency,'请输入金额',true))
  const main=!region?`<p class="txExplain">选择地区后会列出常见个人账户的算法。可以按券商的扣款记录修改。暂不设置时，继续看未计个人税的统一榜。</p>`:
   tab==='account'?accountFields(t,region):tab==='orders'?orders(t,venue):tab==='bank'?funding(t):single(t,st.data.assets,symbol)
  $('#taxContent').innerHTML=`${top}<div class="tabs txTabs" role="group" aria-label="税费设置分类">${Object.entries(labels).map(([key,name])=>`<button type="button" data-tab="${key}" aria-pressed="${tab===key}" ${region?'':'disabled'}>${name}</button>`).join('')}</div>${main}`
  $('#taxBar').innerHTML=`<div>${yes('remember','在这台设备上记住设置',remember)}${note('个人资料只在浏览器内计算。券商自定的费用默认填 0，请按账单改写。')}</div>
   <div class="flex">${st.tax?btn('taxOff','恢复统一榜','','ghost'):''}<button class="btn primary" type="submit" ${region?'':'disabled'}>按税后净回报比较</button></div>`
  dialog.scrollTop=0
 }
 const mutate=el=>{
  const name=el.name
  if(!name)return
  const v=el.type==='checkbox'?el.checked:el.type==='number'?(el.value===''?'':+el.value):el.value
  const [kind,field,what]=name.split('.')
  if(kind==='orders')t.fees.orders[field][what]=v
  else if(kind==='fees')t.fees[field]=v
  else if(kind==='override'){
   t.overrides[symbol]??={}
   if(v==='')delete t.overrides[symbol][field]
   else t.overrides[symbol][field]=v
   if(!Object.keys(t.overrides[symbol]).length)delete t.overrides[symbol]
  }else if(name==='region'){
   region=v
   t={...preset(region||'其他地区',t.amount,t.currency),fees:t.fees}
   tab='account'
  }else if(name==='mode'){
   const original=preset(region,t.amount,t.currency)
   t=v==='standard'?{...original,fees:t.fees,overrides:t.overrides}:
    {...preset('其他地区',t.amount,t.currency),region,home:t.home,fees:t.fees,overrides:t.overrides,
     usPerson:t.usPerson,usSource:t.usSource,krSource:t.krSource,hkSource:t.hkSource,hShare:t.hShare}
  }else if(name==='remember')remember=v
  else if(name==='venue')venue=v
  else if(name==='symbol')symbol=v
  else{
   t[name]=v
   if(name==='usSource'&&t.eligibleTreaty&&+v!==regions[region]?.treaty){
    t.eligibleTreaty=false
    const box=form.elements.eligibleTreaty
    if(box)box.checked=false
   }
   if(name==='eligibleTreaty'){
    t.usSource=v?regions[region].treaty:30
    form.elements.usSource.value=t.usSource
   }
   if(name==='credit'&&v!=='allow')t.creditLimit=''
  }
 }
 form.addEventListener('input',e=>{
  if(e.target.type==='number'){mutate(e.target);showError('')}
 })
 form.addEventListener('change',e=>{
  const el=e.target;showError('')
  if(el.type==='number'&&el.name!=='amount'&&el.value===''&&
   (el.name.startsWith('fees.')||el.name.startsWith('orders.')&&!el.name.includes('stamp')))el.value=0
  mutate(el)
  if(['region','mode','home','venue','symbol','credit','optionSame','coinSame'].includes(el.name))draw()
 })
 form.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.tab){
   if(!form.reportValidity())return
   tab=b.dataset.tab;draw()
  }
  if(b.name==='resetOne'){delete t.overrides[symbol];draw()}
 })
 form.addEventListener('submit',async e=>{
  e.preventDefault()
  if(!region)return
  const problem=validateProfile(t)
  if(problem){tab='account';draw();showError(problem);return}
  const button=form.querySelector('[type=submit]')
  button.disabled=true;button.textContent='正在试算…'
  try{await changeProfile(ctx,structuredClone(t),remember)}
  catch(err){if(button.isConnected){button.disabled=false;button.textContent='按税后净回报比较';showError(err.message)}}
 })
 draw()
}
