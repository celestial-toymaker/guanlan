// Public references reviewed 2027-01-01. Percentage inputs use points (15 means 15%).
// No network lookup, identifiers, balances, or personalized assumptions in this file.
export const asReviewed='2027-01-01'
export const sources={
 broker:["账户及转账费用","https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/updated"],
 embedded:["基金费用与净值","https://www.sec.gov/investor/pubs/sec-guide-to-mutual-funds.pdf#page=26"],
 occ:["清算收费调整示例","https://infomemo.theocc.com/infomemos?number=60243#page=1"],
 krResident:["境外证券纳税情形","https://taxlaw.nts.go.kr/qt/USEQTA002P.do?ntstDcmId=200000000000007791"],
 nra:["美国非居民扣税","https://www.irs.gov/individuals/international-taxpayers/federal-income-tax-withholding-and-reporting-on-other-kinds-of-us-source-income-paid-to-nonresident-aliens"],
 ustreaty:["美国协定税率表","https://www.irs.gov/pub/irs-lbi/tax-treaty-table-1.pdf#page=1"],
 usPTP:["特殊分配和合伙企业","https://www.irs.gov/publications/p515"],
 usforeign:["境外税额抵免","https://www.irs.gov/individuals/international-taxpayers/foreign-tax-credit-how-to-figure-the-credit"],
 us:["股票持有期与税档","https://www.irs.gov/taxtopics/tc409"],
 usfn:["普通和合格股息","https://www.irs.gov/taxtopics/tc404"],
 usopt:["证券和期权","https://www.irs.gov/publications/p550"],
 crUS:["数字资产","https://www.irs.gov/individuals/international-taxpayers/frequently-asked-questions-on-digital-asset-transactions"],
 kr:["韩国股票征税范围","https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=8800&mi=12274"],
 krgain:["海外股票和衍生品","https://t.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7711&mi=2312"],
 krshare:["年度抵扣额","https://taxlaw.nts.go.kr/downloadPDFFile.do?fleId=300000000001047678&fleSn=923559#page=13"],
 krLocal:["地方所得税","https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1000384946"],
 krdiv:["金融收入合并申报","https://taxlaw.nts.go.kr/downloadPDFFile.do?fleId=300000000001047678&fleSn=923559#page=9"],
 kr15:["股息预扣","https://www.law.go.kr/lsInfoP.do?joNo=011807&lsId=001565"],
 kr9:["地方税代扣","https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1031176375"],
 krder3:["衍生品抵扣额","https://www.nts.go.kr/tax/sub/1.5.4.%ED%8C%8C%EC%83%9D%EC%83%81%ED%92%88%EC%97%90%20%EB%8C%80%ED%95%9C%20%EC%96%91%EB%8F%84%EC%86%8C%EB%93%9D%EC%84%B8%20%EC%8B%A0%EA%B3%A0%EB%82%A9%EB%B6%80%20%EC%95%88%EB%82%B4.html"],
 krcoin:["数字资产","https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=238935"],
 cn:["境外所得与抵免","https://www.chinatax.gov.cn/chinatax/n810219/n810744/n3752930/n3752974/c5143076/content.html"],
 cn2:["个人所得税法","https://www.samr.gov.cn/zw/zfxxgk/fdzdgknr/bgt/art/2023/art_901ca8faba104739bbf54e22483e6079.html"],
 cnhk2:["港股通股息和卖出差价","https://zhejiang.chinatax.gov.cn/module/download/downfile.jsp?classid=0&filename=3eed9aa829a44b9188ef3d595821d882.pdf#page=21"],
 hkpersonal:["香港税制","https://www.fstb.gov.hk/tb/en/business/general/prevailing-tax-policy.htm"],
 sg:["个人买卖收益","https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/what-is-taxable-what-is-not/gains-from-sale-of-property-shares-and-financial-instruments"],
 sgdiv:["股息","https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/what-is-taxable-what-is-not/dividends"],
 tw:["海外所得","https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-saving-manual/national/individual-income-tax/6xKrvGR"],
 tw2:["基本税额","https://www.ntbt.gov.tw/singlehtml/65b820ab9b03480b81450179f235fc13?cntId=8904f83723404b21b20a9b0d30c9bb24"],
 uae:["个人投资","https://tax.gov.ae/en/taxes/corporate.tax/corporate.tax.topics/basis.of.taxation.natural.person.aspx"],
 pa:["属地收入法第 694 条","https://dgi.mef.gob.pa/INM/LDR/Ley%20N%C2%B0%2006%20de%2003%20de%20febrero%20de%202005.pdf#page=87"],
 jp:["上市证券股息","https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1331.htm"],
 jp2:["衍生品适用条件","https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1522.htm"],
 jpcgt:["上市证券转让","https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1463.htm"],
 jpfo:["境外税额抵免","https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1240.htm"],
 ukcgt:["资本收益税档","https://www.gov.uk/capital-gains-tax/rates"],
 ukcgt2:["免税额","https://www.gov.uk/guidance/capital-gains-tax-rates-and-allowances"],
 ukdiv:["股息税档","https://www.gov.uk/tax-on-dividends"],
 ukfund:["离岸基金","https://www.gov.uk/government/publications/offshore-funds-self-assessment-helpsheet-hs265/hs265-offshore-funds"],
 ca3:["资本收益计入比例","https://laws-lois.justice.gc.ca/eng/acts/I-3.3/section-38.html"],
 cadiv:["境外股息","https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/personal-income/line-12100-interest-other-investment-income.html"],
 au:["长期折扣","https://www.ato.gov.au/individuals-and-families/investments-and-assets/capital-gains-tax/cgt-discount"],
 audiv:["境外收入","https://www.ato.gov.au/individuals-and-families/income-deductions-offsets-and-records/income-you-must-declare/foreign-and-worldwide-income/australian-resident-for-tax-purposes-foreign-and-worldwide-income"],
 defund:["基金部分免税","https://www.gesetze-im-internet.de/invstg_2018/__20.html"],
 de20:["储蓄免税额与亏损","https://www.gesetze-im-internet.de/estg/__20.html"],
 de25:["资本所得税","https://www.gesetze-im-internet.de/estg/__32d.html"],
 desoli:["团结附加税","https://www.gesetze-im-internet.de/solzg_1995/__4.html"],
 fr:["股息","https://www.impots.gouv.fr/particulier/questions/jai-des-valeurs-mobilieres-comment-sont-elles-imposees"],
 frcgt:["证券转让","https://www.impots.gouv.fr/particulier/questions/jai-realise-une-plus-value-mobiliere-comment-est-elle-imposee"],
 hkfees:["港交所交易税费","https://www.hkex.com.hk/Services/Rules-and-Forms-and-Fees/Fees/Securities-%28Hong-Kong%29/Trading/Transaction?sc_lang=en"],
 hkfees2:["港股结算费","https://www.hkex.com.hk/news/market-communications/2025/250221news?sc_lang=en"],
 hkchg:["香港 ETF 印花税","https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2015/CT00615C.pdf#page=1"],
 hkdelivery:["实物交收费用","https://www.hkex.com.hk/Global/Exchange/FAQ/Derivatives-Market/Clearing-and-Settlement-and-Collateral-Management?sc_lang=zh-CN"],
 usdelivery:["行权交收的监管费","https://www.sec.gov/files/rules/final/34-49928.pdf#page=5"],
 hkoption:["港股行权","https://www.hkex.com.hk/eng/sorc/frontend/stk_opt_faq_3.htm"],
 krtax:["韩国证券交易税","https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lspttninfSeq=64014"],
 krfee:["农渔村特别税","https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1032879999"],
 krnr:["韩国境外股东","https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7703&mi=2233"],
 usfee:["美国证券交易费","https://www.sec.gov/rules-regulations/fee-rate-advisories/2026-2"],
 taf6:["FINRA 每股费与封顶额","https://www.finra.org/sites/default/files/2024-11/sr-finra-2024-019.pdf#page=196"],
 finRA:["费率实施日期","https://www.sec.gov/files/rules/sro/finra/2026/34-106410.pdf#page=5"],
 chFee:["港股通证券组合费","https://www.chinaclear.cn/zdjs/editor_file/20141112162543709.pdf#page=77"],
 hkH2:["H 股派息公告示例","https://www1.hkexnews.hk/listedco/listconews/sehk/2026/0423/2026042302490.pdf#page=4"],
}

export const marketSources='broker embedded occ nra ustreaty usPTP hkfees hkfees2 hkchg hkoption hkdelivery usdelivery hkH2 krnr krtax krfee usfee taf6 finRA'
const rule=(home,gain,div,option,coin,help,refs,more={})=>({home,gain,div,option,coin,help,refs,...more})
// Blank = need more information for that product. Never turn a blank into an exemption.
export const regions={
 '韩国':rule('KRW',22,15.4,11,'',
  '卖出境外股票时，已连续在韩国有住所或居所至少五年，按小股东通过韩国券商收款计算。境外股票收益扣除剩余额度后按 22% 算，韩国场内普通股票卖出差价免个人所得税。符合条件的境外交易所期权另按 11% 算。股票和衍生品每年各有 250 万韩元扣除额。利息和分红合计超过 2,000 万韩元，或境外收入未经本地代扣，请改填实际税率。',
  'kr krResident krgain krLocal krshare krder3 krdiv kr15 kr9 krcoin',{treaty:15,free:2500000,optionFree:2500000,credit:'kr',krIncome:0,interest:15.4}),
 '中国内地':rule('CNY',20,20,'','',
  '个人直接持有境外普通股票，卖出赚的钱和分红分别按 20% 估算。默认不跨笔抵亏。只有通过港股通买入并符合条件的股票，才适用截至 2027 年底的差价免税。期权及特殊产品请按实际情况填。',
  'cn2 cn cnhk2 chFee',{treaty:10,offset:false}),
 '中国香港':rule('HKD',0,0,0,0,'个人用自有资金投资，收益属资本性质，香港本地不对这笔差价和股息征税。境外派息仍可能先扣税。经营证券买卖的收入请另填。','hkpersonal'),
 '中国台湾':rule('TWD',20,20,20,'',
  '同一申报户的海外所得满 100 万新台币后全额计入。基本所得额超过 750 万的部分乘 20%，再与一般所得税额比较。这里算新增的差额。请填本次投资以外的家庭数字。同一户涉及特殊来源收入或已抵税时，请按实际税率填写。',
  'tw tw2',{otherForeign:'',otherBase:'',regularTax:'',offset:true}),
 '新加坡':rule('SGD',0,0,0,0,'个人投资，未通过合伙企业收取境外股息。按非经营性质的收益计算，来源地已扣的钱仍保留。','sg sgdiv'),
 '美国':rule('USD','', '', '', '',
  '普通应税账户。短期按普通所得，持有超过一年才用长期税档。合格股息要同时符合派息类别和持有期要求。证券期权按买方到期行权后当天平仓或作废估算。跨越多个税档时填本次收益的实际综合税率。特殊合约、州税和额外投资所得税请另核对。',
  'us usfn usopt crUS usforeign',{long:'',additional:0,qualified:0,optionSame:true}),
 '日本':rule('JPY',20.315,20.315,'','',
  '符合条件的上市证券，股息选择分开申报。所得税、复兴特别所得税和居民税合计 20.315%。海外期权需核对交易场所和券商资格。免税账户或股息已按其他方式申报时请改填。',
  'jpcgt jp jp2 jpfo'),
 '英国':rule('GBP','','','','',
  '2026/27 税年从 4 月 6 日起算。股票收益常用税率为 18% 或 24%，股息为 10.75%、35.75% 或 39.35%。填本次收入适用的税率和剩余额度。境外基金先确认申报资格，有的卖出收益按普通收入缴税。跨税档请填实际平均税率。',
  'ukcgt ukcgt2 ukdiv ukfund',{treaty:15,free:3000,divFree:500,fundRate:'',optionSame:true}),
 '加拿大':rule('CAD','','','','',
  '个人按资本投资持有，资本收益的一半计入应税所得，境外分红全额计入。请填合并联邦和省税后的边际税率。频繁交易、注册账户和特殊衍生品需按实际计税方式填。',
  'ca3 cadiv',{treaty:15,marginal:'',optionSame:true}),
 '澳大利亚':rule('AUD','','','','',
  '个人一般投资，境外股息按边际税率算。满足长期条件的资产，先抵亏，再将剩余收益的一半纳税。买入和卖出当天不计入持满 12 个月的期间。请把适用的附加税计入边际税率。',
  'au audiv',{treaty:15,marginal:'',optionSame:true}),
 '德国':rule('EUR',26.375,26.375,26.375,'',
  '普通私人证券账户，不计教会税。资本所得税 25%，再按税额收 5.5% 的附加税。收益和分红共用每年 1,000 欧元储蓄免税额，夫妻合报可用 2,000 欧元。股票亏损只能抵股票收益。基金部分免税可按单项设置，预缴税额请按账单补录。',
  'de25 desoli de20 defund',{treaty:15,free:1000}),
 '法国':rule('EUR',31.4,31.4,'','',
  '普通证券账户选择统一税率，所得税 12.8% 加社会分摊 18.6%。境外税款抵免上限按所得税部分估算。股票储蓄计划、累进税率、数字资产和特殊期权需另填。',
  'fr frcgt',{treaty:15}),
 '阿联酋':rule('USD',0,0,0,0,'按自然人的私人投资收入计算，未以须领牌照或商业经营的方式进行。来源地预扣照算。','uae'),
 '巴拿马':rule('USD',0,0,0,'','仅适用于已确认属于境外来源的个人投资。与当地经营或巴拿马来源有关时，请改填实际数字。','pa'),
 '其他地区':rule('USD','','','','','按当地申报结果或券商账单填写。税率填百分数，免税额和可抵亏损填计税币种的金额。','')
}
regions['日本'].treaty=10
export const homeCurrencies=['USD','CNY','HKD','KRW','JPY','EUR','GBP','CAD','AUD','SGD','TWD']
export const groupKeys=['US','HK','KR','CR','USO','HKO','KRO','CRO']
export const marketNames={US:'美股',HK:'港股',KR:'韩股',CR:'加密现货',USO:'美股期权',HKO:'港股期权',KRO:'韩股期权',CRO:'加密期权'}
export const currencyOf=k=>k.startsWith('HK')?'HKD':k.startsWith('KR')?'KRW':'USD'
export const productKey=(x,option=false)=>x.market+(option?'O':'')
export const filled=v=>(typeof v==='number'||(typeof v==='string'&&v.trim()!==''))&&Number.isFinite(+v)
export const scale=(v,n=0)=>filled(v)?+v:n
export const orderTemplate=()=>({
 buy:0,sell:0,min:0,cap:0,per:0,fixed:0,spread:0,slip:0,settleSlip:0,buyOther:0,sellOther:0,
 stampBuy:'',stampSell:'',clearing:0,serviceTax:0,custody:0,custodyPer:0,incomePer:0,income:0,incomeMin:0,incomeMax:0,incomeFixed:0,exercise:0,exerciseMin:0,assignment:0
})
export const emptyFees=()=>({
 deposit:0,depositRate:0,withdraw:0,withdrawRate:0,intermediary:0,annual:0,monthly:0,annualFixed:0,
 buyFX:0,sellFX:0,payoutFX:0,fxMin:0,fxFixed:0,finance:0,borrowed:0,other:0,
 sec:true,taf:true,hkClearing:true,channel:true,physical:true,coinBridge:true,chargeFX:true,includeTradeCosts:true,
 orders:Object.fromEntries(groupKeys.map(k=>[k,orderTemplate()]))
})
export function preset(region,amount=10000,currency='USD'){
 const match=regions[region]
 if(!match)throw RangeError('请选择税务居民所在地')
 const {refs,help,...base}=match
 return {
  version:1,region,currency,amount,mode:region==='其他地区'?'manual':'standard',free:0,divFree:0,optionFree:0,coinFree:0,
  losses:0,optionLoss:0,coinLoss:0,offset:true,optionSame:false,coinSame:false,usPerson:region==='美国',
  credit:'none',creditLimit:'',interest:'',hkRoute:'direct',krSource:region==='韩国'?0:22,hkSource:0,hShare:'',
  usSource:region==='美国'?0:30,optionCoin:'',bondSource:'',foreignFund:'',fees:emptyFees(),overrides:{},
  ...base
 }
}
export function validateProfile(t){
 if(!t||t.version!==1||!Object.hasOwn(regions,t.region)||!homeCurrencies.includes(t.home)||!t.fees?.orders)return '请重新设置所在地区和账户。'
 if(!(Number.isFinite(t.amount)&&t.amount>0&&t.amount<=1e14))return '请填写正数本金。'
 if(!['USD','CNY','HKD','JPY','EUR','KRW'].includes(t.currency)||!['manual','standard'].includes(t.mode)||
   !t.overrides||typeof t.overrides!=='object'||Array.isArray(t.overrides))return '请重新选择计价货币和计算方式。'
 const std=t.mode==='standard',r=t.region
 if(std&&(r==='其他地区'||t.home!==regions[r].home))return '请核对计税币种。'
 const badValue=(v,max=100)=>v!=null&&v!==''&&(!Number.isFinite(v)||v<0||v>max)
 const rates=['gain','long','additional','qualified','marginal','div','interest','option','coin','optionCoin','koreanOption','fundRate','bondSource','usSource','krSource','hkSource','hShare']
 if(rates.some(k=>badValue(t[k])))return '税率和比例须在 0 到 100 之间。'
 const bills=['buyCharge','sellCharge','optionBuy','optionSell','unitYear','unitIncome']
 for(const [sym,values] of Object.entries(t.overrides)){
  if(!/^[A-Z0-9.-]{1,22}$/.test(sym)||!values||typeof values!=='object'||Array.isArray(values)||
     Object.entries(values).some(([k,v])=>badValue(v,bills.includes(k)?1e14:100)))return '请核对单项的税率和账单金额。'
 }
 const percentageFees=['depositRate','withdrawRate','buyFX','sellFX','payoutFX','finance','borrowed','annual']
 for(const [k,value] of Object.entries(emptyFees())){
  if(k==='orders')continue
  const v=t.fees[k]
  if(typeof value==='boolean'?typeof v!=='boolean':!Number.isFinite(v)||badValue(v,percentageFees.includes(k)?100:1e14))return '请核对转账、换汇与持有费用。'
 }
 if(std&&t.usPerson!==(r==='美国'))return '同时涉及两个地区的纳税身份，请改用实际税率。'
 const needs=(fields)=>fields.some(k=>!filled(t[k])||+t[k]<0||+t[k]>100)
 if(needs(['usSource','hkSource','krSource']))return '请填写各市场的股息预扣率。'
 if(std&&['加拿大','澳大利亚'].includes(r)){
  if(needs(['marginal']))return '请填本次收益适用的边际税率。'
 }else if(std&&r==='中国台湾'){
  if(['otherBase','otherForeign','regularTax'].some(k=>!filled(t[k])||t[k]<0))return '请填申报户已有的三项金额，没有就填 0。'
 }else if(needs(['gain','div']))return '请填卖出收益和现金分红的税率，免税就填 0。'
 if(std&&r==='美国'&&needs(['long','additional','qualified']))return '请核对长期税率、附加税率和合格股息比例。'
 if(std&&r==='美国'&&Math.max(+t.gain,+t.long,+t.div)+(+t.additional)>100)return '合计税率不能超过 100%。'
 if(!['none','allow','kr'].includes(t.credit)||t.credit==='kr'&&(!std||r!=='韩国'))return '请核对境外抵税方式。'
 if(['free','losses','divFree','optionFree','coinFree','optionLoss','coinLoss','creditLimit','krIncome'].some(k=>t[k]!=null&&t[k]!==''&&(!filled(t[k])||t[k]<0)))return '剩余额度和可抵亏损请填非负金额。'
 if(std&&(t.free>({韩国:2500000,英国:3000,德国:2000}[r]||0)||t.divFree>(r==='英国'?500:0)||t.optionFree>(r==='韩国'?2500000:0)))return '请核对可用额度，不能超过当前情形的年度上限。'
 for(const k of groupKeys){
  const f=t.fees.orders[k]
  const percentages=['buy','sell','spread','slip','settleSlip','buyOther','sellOther','stampBuy','stampSell','custody','income','serviceTax']
  if(!f||Object.keys(orderTemplate()).some(field=>{
   const v=f[field]
   return field.startsWith('stamp')&&v===''?false:!Number.isFinite(v)||badValue(v,percentages.includes(field)?100:1e14)
  }))return '请核对'+marketNames[k]+'的交易费用。'
  if(f.cap>0&&f.cap<f.min||f.incomeMax>0&&f.incomeMax<f.incomeMin)return marketNames[k]+'的最高收费小于最低收费。'
 }
 if(t.fees.depositRate>=100||t.fees.withdrawRate>=100)return '入金和出金比例费用须低于 100%。'
 if(t.fees.borrowed>0&&!(t.fees.finance>0))return '请补充借款年利率，或者把借款比例改为零。'
 return ''
}
export function taxProfile(raw){
 const reason=validateProfile(raw)
 if(reason)throw new RangeError(reason)
 const t={...raw}
 const r=t.region,standard=t.mode==='standard'
 if(!standard)return t
 if(r==='美国'){
  t.gain=+t.gain+(+t.additional)
  t.long=+t.long+(+t.additional)
  t.div=+t.div+(+t.additional)
  t.option=t.gain
  t.coin=t.gain
  t.coinSame=true
 }else if(r==='加拿大'||r==='澳大利亚'){
  t.gain=t.marginal*(r==='加拿大'?.5:1)
  t.div=+t.marginal
  t.long=t.marginal*.5
 }else if(r==='中国台湾'){
  t.gain=t.div=t.option=20
 }else if(r==='英国')t.coinSame=true
 return t
}
