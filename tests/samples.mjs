import {writeFileSync} from 'node:fs'
globalThis.ResizeObserver=class{}
const {compareSummary}=await import('../public/compare.js')
const {reasonForSelection,meaning}=await import('../public/portfolio.js')
const {selectAssets,makePlan,adjustment}=await import('../public/allocation.js')
const {historyCaption,narrative}=await import('../public/machine.js')
const {price}=await import('../public/pricing.js')
const {sliceData,gains}=await import('../public/base.js')
const api=async name=>(await fetch('http://127.0.0.1:4399/api/'+name)).json()
const data=await api('USD'),matrix=await api('USD/matrix')
const find=code=>data.assets.find(x=>x.symbol===code)
const profile={term:'long',currency:'USD',amount:10000,limit:750,markets:['US','HK','KR'],cost:0}
const choice=selectAssets(data,matrix,profile)
const ds=Object.fromEntries(await Promise.all(choice.selected.map(async x=>[x.symbol,await api('USD/'+x.symbol)])))
const plan=makePlan(data,choice,profile,ds),pick=plan.lines.find(l=>l.x.category==='股票基金')||plan.lines[0]
const s=`# 甲

${compareSummary(['SCHD','VIG'].map(find),'mid','USD')}

# 乙

${pick.x.name.replace(' ETF','基金')}　${reasonForSelection(pick,'long',data)}
${meaning}

# 丙

本次资金 10,000 美元，能接受的亏损 750 美元，打算持有 3 至 5 年。

${adjustment(plan,profile)}

# 丁

${narrative(price(100,.2),price(25,.4))}

# 戊

${historyCaption(gains(sliceData(await api('USD/BND'),36,data.asOf).values))}
`
console.log(s)
if(process.argv.includes('--save'))writeFileSync(new URL('修改后节选.md',import.meta.url),s)
