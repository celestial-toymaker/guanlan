import {esc,opt,external,MARKET} from './base.js'
import {restrictions} from './option-analysis.js'
import {isCoin,marketFromSymbol} from './listed-analysis.js'

export const categories={'股票':'个股','股票基金':'股票基金','债券':'债券基金','商品':'黄金和商品','房地产':'房地产信托','加密资产':'加密现货','期权':'期权'}
export const defaultKinds=Object.keys(categories).slice(0,5)
export const identityFields=['region','role','account','us']
export const identityDefaults={region:'',role:'',account:'',us:''}
const regions=['韩国','中国内地','中国香港','中国台湾','新加坡','美国','日本','英国','加拿大','澳大利亚','德国','法国','阿联酋','巴拿马','其他地区']
const roles=['个人投资者','专业投资者','机构投资者']
const accounts=['当地券商海外账户','当地证券账户','美国券商账户','香港券商账户','银行托管账户']
const identities=['美国人士','非美国人士']
const selection=(name,label,choices,v,empty='未指定')=>`<label class="field">${label}<select name="${name}">${opt({'':empty,...Object.fromEntries(choices.map(s=>[s,s]))},v)}</select></label>`
export function identityForm(p,tax=null){
 const name=identityFields.map(k=>p[k]).filter(Boolean).join(' · ')
 return `<details class="identityBox" ${name?'open':''}><summary>我的身份 <small id="identityStatus">${name?'已填写':'选填'}</small></summary>
 <div class="pairFields">${tax?'<div class="field">税务居民所在地<b>'+esc(p.region)+'</b></div>':selection('region','税务居民所在地',regions,p.region)}${selection('role','投资者类型',roles,p.role)}</div>
 ${selection('account','持有渠道',accounts,p.account)}
 ${tax?'<div class="between"><span>'+esc(p.us)+' · 来自税费设置</span><button type="button" data-do="tax" class="btn ghost">调整税费</button></div>':selection('us','美国人士身份',identities,p.us)}
 <p class="hint">按实际开通的市场选择。只用当地证券账户时，下面只筛选当地上市的证券。这里不记录姓名或账号。</p></details>`
}
// A domestic-only choice narrows the universe. Never infer additional trading permissions.
export function investorScope(p){
 const notes=[],markets=p.markets.filter(k=>k!=='CR')
 const domestic={'美国':'US','中国香港':'HK','韩国':'KR'}[p.region]
 let allowed=markets
 if(p.account==='当地证券账户'&&p.region&&p.region!=='其他地区'){
  allowed=markets.filter(k=>k===domestic)
  notes.push(domestic?'当地证券账户按只买'+MARKET[domestic]+'处理。':'本次按只买当地上市证券处理，当前名单没有这一市场的证券。')
 }else if(p.account==='银行托管账户'){
  notes.push('通过托管行持有时，先核实收款、转托管和卖出指令的截止时间。')
 }else if(p.account&&p.account!=='当地证券账户'){
  notes.push('证券范围按你勾选的市场筛选。跨市场交易还要核对账户权限和换汇费。')
 }
 if(p.kinds?.includes('加密资产'))allowed=[...allowed,'CR']
 if(p.account==='当地证券账户'&&(!p.region||p.region==='其他地区'))notes.push('未确定当地市场，本次以勾选的市场为准。')
 if(p.role==='个人投资者')notes.push('按个人账户试算，只用本次可投资的金额。')
 if(p.role==='机构投资者')notes.push('机构账户还要核对内部授权、可买产品和单项额度。')
 if(p.role==='专业投资者')notes.push('专业投资者也按同一套损失上限计算，不增加杠杆。')
 if(p.region)notes.push(p.net?'按'+p.region+'税费设置计算到手金额。':'按'+p.region+'税务居民记录，结果为税前金额。')
 if(p.us==='美国人士')notes.push('持有美国证券时，按账户要求核对美国纳税身份和申报资料。')
 if(!p.net&&p.us==='非美国人士'&&allowed.includes('US'))notes.push('美股分红到账前可能扣税，实际到手金额请看券商记录。')
 return {allowed,notes}
}
export function optionsAccess(p){
 if(p.underlier==='AUTO'){
  if(!investorScope(p).allowed.some(m=>['US','HK','KR'].includes(m)))return '请先选出账户能买的证券市场。'
  return p.enabled?'':'还未确认所选证券市场的期权权限和全损风险。'
 }
 if(p.underlier&&!isCoin(p.underlier)){
  const m=marketFromSymbol(p.underlier)
  if(!p.markets||!investorScope(p).allowed.includes(m))return '目前的证券市场或账户设置不包括'+MARKET[m]+'，未加入这份期权。'
  if(!p.enabled)return '还未确认该市场的期权权限和全损风险。'
  return ''
 }
 if(p.us==='美国人士')return '按本网站的筛选规则，美国人士账户不配置 Deribit 期权。'
 if(['美国','加拿大','日本'].includes(p.region))return '所选地区在交易所限制名单内。本次只展示期权行情，不分配资金。'
 if(['英国','阿联酋','巴拿马'].includes(p.region)&&(!p.role||p.role==='个人投资者'))return '所选地区对个人衍生品交易有限制。本次暂不配置期权。'
 if(!p.enabled)return '还未确认期权账户权限和全损风险。'
 return ''
}
export function identitySummary(p){
 const name=identityFields.map(k=>p[k]).filter(Boolean).join(' · ')
 const {notes}=investorScope(p)
 if(!name)return ''
 const source=p.us==='美国人士'?'https://www.irs.gov/instructions/iw9':'https://www.irs.gov/individuals/international-taxpayers/claiming-tax-treaty-benefits'
 return `<div class="investorSummary"><b>${esc(name)}</b>
 <p>${esc(notes.join(''))}${p.us?external(source,'美国税务身份资料'):''}</p>
 ${p.kinds.includes('期权')?isCoin(p.underlier)?`<p>地区只用于初步筛选。账户权限还取决于实际居住地、所在地区和交易所的分类。${external(restrictions,'交易所地区限制')}</p>`:'<p>证券期权按所选市场和已确认的账户权限试算。请核对券商的行权安排和交易费。</p>':''}</div>`
}
