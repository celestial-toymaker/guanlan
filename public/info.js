import {$,fmt,esc,prices,signed,positive,pct,ymd,CUR,TERM,CAT,MARKET,btn,icon,tag,kv,metric,seg,opt,external,toast,csvFile,mean} from './base.js'
const table=(head,rows)=>`<div class="scroll"><table class="dataTable"><thead><tr>${head.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
import {scoreBars,summary,cashTrial,rankSpan,contributions,labels} from './rating.js'
import {evidence} from './evidence.js'
import {dimensions} from './asset-view.js'
import {validBook,quoteTime,quoteProblem,rules,feesPage,restrictions} from './option-analysis.js'
import {studyHTML,exportStudy,renderStudy,exportPersonalStudy} from './replay.js'
import {assetCash,netBrief,netColumns,netExport} from './net-view.js'
import {compareCash,toDay} from './cash-ledger.js'
import {sources,regions,marketSources,asReviewed} from './tax-rules.js'
let studyPeriod=12,viewTerm=''
const guidance=[
 '同样多赚 100 元，中间起伏小的得分更高。还会扣掉这段时间只收利息也能赚到的钱。',
 '假设每周都买一笔，每笔放同样久。再看有多少笔超过同期利息，有多少笔比用来对照的投资赚得多。',
 '看亏得最多的几天、连续多天低于高点的幅度，以及从高点到低点的最大跌幅。跌得浅、恢复得快更有利。',
 '分别看全球股市下跌、利率上升、大家担心物价涨得更快、高息债券走弱时的表现。',
 '公司要看赚的钱能不能撑得起股价，基金要看费用和持仓。不同类型单独比。',
 '看每天能成交多少钱，也看同样的成交金额通常伴随多大的涨跌。'
]
const detailText=[
 ['回报、利息和波动','以所选货币计算含分红和拆股调整的回报。短期取近 1 和 3 个月。中期先往前退一个月，再取之前完整的 6 和 12 个月。长期取近 12 和 36 个月。各区间以不晚于截止日的有效收盘为准。','每个区间的 z = (总回报 − 同期利息) ÷ [年波动 × √(日数 / 365)]。年波动取周超额回报的样本标准差乘 √52，最低 3%。第三项把周超额回报均值乘 √52，再除以考虑前后 4 周关联的标准差，采用 Newey–West 的线性递减权重。','每个值的 55% 按 50 + 50 tanh(z / 1.5) 计分，45% 按相对名次计分。两个区间各占 35%，周回报与波动之比占 30%。三项合在一个分数里，限制相近信息反复加分。'],
 ['不同买入日','分别看过去 26、52、156 周。每周往后看 4、13、52 周，短中长期最多有 23、40、105 次。高于同期利息的次数占比 × 65，加上超过比较对象的次数占比 × 35。持有期会重叠。比较对象不足八成时后者计 17.5 分。短期利率留两天公布时间，每天按 (1 + 年利率)^(1/365) 逐日累乘。'],
 ['严重下跌与恢复','各日亏损取 max(0, −当日回报)。亏得最多的 5% 交易日平均损失占 40%。每天看收盘比此前的最高点少了多少，跌幅最深的一成日子的平均值占 35%，最大跌幅占 25%。三项按损失从大到小排，损失越小分越高。遇到 12.55 天这样的边界，第 13 天只计 0.55 天。'],
 ['股市、利率、物价和信用','在截止日前两天结束的 156 周内，同时看 VT 的美元涨跌、十年期美国实际利率变动、十年期美债与保值国债利率差的变化，以及高息债基金 HYG 相对国债基金 IEI 的涨跌。两个价格指标用对数变化 × 100，利率用百分点。这些指标是近似参照，也会受期限差、交易难易等影响。','每周数据减去均值，按各自标准差换算。至少有 130 个共同周才拟合。β = (ZᵀZ + 0.25nI)⁻¹ Zᵀy，y 是去均值的本币周超额回报，单位为百分点。分别施加 −1、+1、+1、−1 个标准差，得到四次单独的估算。近 13 周变动越接近相应方向，比重越高。先算方向变动 / (周标准差 × √13)，将结果限制在 0 至 2 内，加 1 后再除以四项总和。','另用早期样本定均值、波动和系数，在最后 26 个可用周检验。相对早期平均值的平方误差降幅限定在 0 至 1，记作 q。得分 = 50 + 50q tanh(加权影响 / 1 个百分点)。没有改善则给 50 分。检验的是同一周是否一起变动。'],
 ['品种特点','同一项指标至少有 5 个可比对象。按相对名次打分后，用 50 + (原分 − 50) × n / (n + 8) 缩小小样本带来的差异。缺失、过期或样本不足的部分均按 50 分，保留原来的比重。具体金额、日期、来源和每项得分在资产详情中。'],
 ['成交额和价格变动','最近 60 个交易日取美元成交额的中位数，再用每天当地涨跌幅的绝对值除以成交额（百万美元）后取平均。前者越大、后者越小越好，各占一半。有效记录少于 48 天时按 50 分。无法据此知道某笔委托实际会以什么价格成交。']
]
function marketOverview(d){
 const e=d.policy.environment,[two,ten,real]=e.inputs
 const {above,count}=e.breadth
 const orient=(v,i)=>i===0||i===3?pct(Math.expm1(v/100)*100):signed(v,3)+' 个百分点'
 const difference=ten.value!=null&&real.value!=null?ten.value-real.value:null
 const top=e.shocks.slice().sort((a,b)=>b.weight-a.weight)
 return `<section class="panel padded"><div class="between"><h2>目前的市场环境</h2>${tag(e.from+' 至 '+e.cutoff)}</div>
 <p>按${CUR[d.currency]}计价，有 ${count} 只股票能和过去 200 个交易日的平均价比较，其中 ${above} 只高于平均价。${e.available?('近三个月，'+(top[0].weight>25.01?'“'+top[0].name+'”在市场压力这项里占比最高。':'四项暂时同等看待。')+'有 '+e.validated+' 项资产通过了最近 26 周的检查。'):'公开资料不足，市场压力这项统一给 50 分。'}</p>
 <div class="metrics">${metric('美国两年期国债',pct(two.value,2,false),'年利率')}${metric('美国十年期国债',pct(ten.value,2,false),'年利率')}${metric('扣除通胀的十年利率',pct(real.value,2,false),'通胀保值国债')}${metric('市场预期的物价年涨幅',pct(difference,2,false),'按两种十年利率的差粗估')}</div>
 ${e.available?table(['分别估算','过去 13 周实际变动','试算一周的变动','这项中的比重'],e.shocks.map((z,i)=>[z.name,orient(z.move,i),orient(z.sd*[-1,1,1,-1][i],i),pct(z.weight,1,false)])):''}
 <p class="hint">股票价格和高息债相对国债的价格按美元看。利率变化用美国国债作参照。例如从 3% 到 4%，差 1 个百分点。这个表只影响市场压力一项。高于平均价的股票数和两年期利率用于了解市场。</p>
 <div class="links">${e.inputs.map(q=>external(q.url,q.name)).join('')}</div></section>`
}
function byClass(){
 const rows=[
  ['一般公司','利润和股价 15、账面资产和股价 15、剩余现金和股价 15、投入资本回报 15、营业利润与资产 20、股东资金占比 10、资产增幅 10'],
  ['金融公司','利润和股价 25、账面资产和股价 35、全年净利润与股东资金 40'],
  ['股票基金','持有公司的股价相对利润 45、十大持仓集中程度 30、年费 25'],
  ['债券基金','过去一年派息 35、利率上升时的估计跌幅 25、高息债弱时的表现 20、年费 20'],
  ['房地产信托','派息 30、股东资金占比 35、价格相对每份经营收益 35'],
  ['房地产基金','派息 45、十大持仓集中程度 30、年费 25'],
  ['商品','年费 35、物价上涨预期升高时的表现 35、股票债券一起跌时的表现 30'],
  ['加密资产','周末成交 30、比特币下跌时的表现 35、交易最冷清时的成交 35']
 ]
 return `<div class="classRules">${rows.map(([k,v])=>`<div><b>${k}</b><p>${v}</p></div>`).join('')}</div>`
}
function personalInfo(st){
 if(!st.account)return ''
 const {t,amount,tape}=st.account
 const refs=[...new Set((regions[t.region].refs+' '+marketSources).split(' ').filter(Boolean))]
 return `<section class="panel padded"><div class="between"><h2>按你能取回的钱比较</h2>${btn('tax','调整税费','settings')}</div>
 <p>本金 ${prices(amount,st.cur)}。每项投资各算一笔，从本金中扣入金费和中转费，按交易单位买入，余款保留。卖出、换回和缴税后，连同没有投入的钱一起取出。可取金额减去本金，再除以本金，就是税后净回报。按这个数字排税后榜。</p>
 <p>公开研究分继续表示市场走势、产品特点和交易条件。资产的价格、相关性、波动率和期权对市场变化的反应不随个人税率改变。下面的历史检验用过去的选股名单，按你的账户逐期计算。</p>
 <details><summary>费用范围和计算顺序</summary>
 <p>佣金按买卖两侧分别算。最低、封顶、固定费、每股或每张收费、平台费、价差、滑点和市场税费按交易地点计算。期权直接用卖方报价，避免再收一次价差。分红有预扣、收款费和换汇费，净值已扣的基金费用不重复收。托管费按持有天数和市值算。另计账户月费、年费、借款利息、出金和补充费用。没填的券商收费按零算。</p>
 <p>按拆股调整后的价格计算买卖，分红按除息日另算现金，保留为现金。计税成本和卖出款分别按当期汇率折算，直接交易费用是否抵减应税收益由账户设置决定。年度亏损抵扣、免税额按收益类别合并使用。派息预扣、卖款预扣与本地补税分开列出。已扣的税不会自动退款。不同账户、历史年度和特殊产品的真实税单可能不同。</p>
 <p>个别资产的卖出费、预扣和税率可在详情页修正。按今天的条件回看历史，每个独立试算年度都用填写的剩余额度。历史账单存在不同税率、预缴、资本返还或跨年结转时，按账单核对。</p></details>
 <details><summary>本地资料和官方依据 · ${asReviewed}</summary>
 <p>${esc(t.region)} · 计税币种 ${esc(t.home)}。${t.mode==='standard'?esc(regions[t.region].help):'使用自填的实际税率。'}</p>
 <p>覆盖 ${tape.coverage.assets} 项资产，含对照基金共 ${fmt(tape.coverage.events,0)} 条现金分配记录。计税换汇取最近可用公布值。${Object.entries(tape.coverage.fx).map(([c,d])=>c+' '+d).join(' · ')}。</p>
 <div class="links">${refs.map(k=>external(sources[k][1],sources[k][0])).join('')}</div></details></section>`
}
function methodPage(ctx){
 const {st,main}=ctx,d=st.data,t=st.term,r=d.method.rates,w=d.terms[t][2]
 if(t!==viewTerm){studyPeriod={short:1,mid:12,long:36}[t];viewTerm=t}
 const x=st.by[st.sym]?.stats[t]?.rank?st.by[st.sym]:d.assets.find(z=>z.stats[t].rank===1)
 const y=x.stats[t],names=labels(d,x),axes=dimensions(y,w)
 const basic={short:'一个月后就要用钱，近期的表现、买卖是否方便更重要。',mid:'准备拿半年到一年，更看重换个日期买入后的结果，也把股价和公司实际赚的钱放在一起看。',long:'准备持有三到五年，公司赚多少钱、买入价格和长期费用占的分数更多。'}[t]
 main.innerHTML=`<div class="between pageHead"><div><h1>评分方法</h1><div class="subtitle">${d.asOf} · ${CUR[st.cur]}计价 · ${d.version}</div></div><div class="flex"><a class="btn" download="观澜评分方法.md" href="/method.md">${icon('file-down',16)} 计算说明</a>${ctx.termPicker()}</div></div>
 <div class="stack scoreMethod">${personalInfo(st)}
 <section class="panel padded"><div class="between"><h2>详情页的四项分数</h2><a class="external" href="#asset/${x.symbol}">${esc(x.name)} · ${TERM[t][0]} ${icon('arrow-right',15)}</a></div>
 ${table(['评分项目','分数','权重','贡献','比较内容'],axes.map((a,i)=>[a.name,fmt(a.score,1),a.weight+'%',fmt(a.score*a.weight/100,2),['涨幅和起伏、不同时间买入的结果','大跌时的损失，以及股市、利率、物价和债市变化的影响','价格、盈利或同类产品的持有条件','成交额和买卖时价格变化的大小'][i]]))}
 <p>四项满分各 100 分，按下面六项的原有比重合并。${axes.map(a=>fmt(a.score*a.weight/100,2)).join(' ＋ ')} ≈ ${fmt(y.score,2)} 分。未来投资价值衡量现有条件。详情中的利息、盈利和派息试算单独列出，不用它们预测回报。</p></section>
 <div class="wideSide">
 <section class="panel padded"><h2>每一分的来历</h2><p>${basic}分数越高，越符合这套挑选条件。它不能告诉你买入以后有几成把握赚钱。</p>
 <div class="methodRows">${d.policy.labels.map((name,i)=>`<div><strong>${name}</strong><p>${guidance[i]}</p><b>${w[i]} 分</b></div>`).join('')}</div>
 <details><summary>三个期限的分值对照</summary>
 ${table(['计划持有',...d.policy.labels,'满分'],Object.entries(TERM).map(([term,a])=>[a[0]+' · '+a[1],...d.terms[term][2],100]))}
 <p>每项先按 100 分打分，再乘表中的比重。长期的估值和经营比重上升，短期更看重价格和成交。所有期限下跌表现至少占 22 分。这是本站对普通投资人承担风险的取舍，未按历史最高回报调参。</p></details>
 </section>
 <section class="panel padded"><div class="between"><h2>${st.account?'公开研究分':'按实际数字算一遍'}</h2>${tag(TERM[t][0]+'第 '+y.rank+' 名','blue')}</div>
 <p><a class="external" href="#asset/${x.symbol}">${esc(x.name)} · ${x.symbol} ${icon('arrow-up-right',15)}</a></p><div class="scoreHero">${fmt(y.score,1)}<small> / 100</small></div>
 <p>${esc(contributions(y,w,names))}${st.account?'':esc(summary(x,t,st.cur))}</p>${st.account?netBrief(assetCash(st,x),st.cur,x.symbol):''}${scoreBars(d,t,y,x)}
 <p class="hint">${y.parts.map((v,i)=>fmt(v*w[i]/100,2)).join(' + ')} ≈ ${fmt(y.score,2)} 分。总分用取整前的数值计算。</p>
 <p>${st.account?'研究分使用未扣个人税费的市场记录。':cashTrial(y,st.cur)}</p><p class="hint">${rankSpan(y)}用旧规则排第 ${y.oldRank} 名。</p></section></div>
 ${marketOverview(d)}
 <section class="panel padded"><h2>各类投资的比较标准</h2><p>银行常靠吸收存款再放贷赚钱，和建厂买设备的公司分开比。算债券时，还得看利率涨了会跌多少。下列数字是“品种特点”这项里的分数，每行合计 100 分。</p>
 ${byClass()}<p class="hint">过去一年的派息包含已分出的钱，今后可能变化。债券价格对利率的反应靠估算。商品价格可能受合约到期换月影响。加密资产的成交只来自公开交易场所。</p></section>
 <section class="panel padded"><h2>数字和公式</h2>
 <details><summary>统一单位、评分资格和名次</summary>
 <p>所有投资按${CUR[st.cur]}计价，包含分红再投入。短期利息参照 ${external(r.url,r.source)}，最近一次为 ${pct(r.pct,3,false)}。各自交易日对照当地日历。完整起点和终点、至少 95% 的交易日和周次、至少 80% 的买入试算，以及有效的汇率和波动数据是打分的前提。发现无法解释的缺口就暂停评分。</p>
 <p>相对分按从弱到强的名次算，100 × (并列平均名次 − 1) / (样本数 − 1)。涨幅和起伏中的名次、跌幅和成交按全榜 70% 加同组 30%。个股按交易市场分组，其他按品种分组。少于 8 项仅用全榜。总分相同的并列。改变页面筛选条件不改变全榜名次。</p>
 <p>看名次是否稳定时，分别在涨幅与下跌表现之间、品种特点与换日买入之间，双向各转移 5 分。四次各只动一对，加原方案取最好、最差名次。旧规则只看走势、与利息相比的回报和波动之比、最大跌幅，短中长期比重分别为 50/25/25、35/35/30、20/40/40。</p></details>
 ${detailText.map(([title,...rows],i)=>`<details><summary>${i+1}. ${title} · ${w[i]} 分</summary>${rows.map(row=>`<p>${row}</p>`).join('')}</details>`).join('')}
 </section>
 <section class="panel padded" id="study">${studyHTML(d,studyPeriod,st)}</section>
 <section class="panel padded"><div class="between"><h2>从排名到组合</h2><a href="#portfolio" class="external">按我的金额试算 ${icon('arrow-right',15)}</a></div>
 <p>先按你的条件找出能买的投资，避开重复持仓，再把同样一笔钱分成几种配法。每种都算一遍赚了多少、行情差时亏了多少。比较结果能看到具体换了哪些资产，各多投或少投了多少钱。</p>
 <details><summary>比较不同配法和整笔资金的盈亏</summary>
 <p>除了按综合分挑选，还试着偏向风险较低的资产、偏向投资价值较高的资产，以及每次换掉一项。每组都试算平均分配、让各种投资对账户涨跌的影响尽量接近、给高分的多分一些钱。再在排得靠前的方案里调整两项的金额。</p>
 <p>先核对每种配法有没有超出你能接受的亏损。再用同一组历史日期，分别按当时的涨跌算整笔钱的盈亏。每段按 31 天、选定的期权期限或所选期限范围的上限计算。中长期也只比较第一段的结果。满 20 段时，留最近约五分之一作对照。</p>
 <p>把赚得最多的几段按紧接着的一段计算，再看前后两半里哪一半表现弱，降低少数大涨的影响。最差一成的平均亏损每多 100 元，平衡方案从比较金额里扣 15 元，优先少亏的扣 30 元，更看重收益的扣 5 元。每一万本金对应的比较金额就是规则分。</p>
 <p>如果没有要求一定要买期权，最高分也不超过零时先留现金。现金按零利息算。没有 12 段共同记录时，页面只显示按额度和交易单位算出的配法。</p>
 <div class="links">${external('https://sites.math.washington.edu/~rtr/papers/rtr187-CVaR2.pdf','最差一段行情的平均损失')}${external('https://doi.org/10.1093/rfs/hhm075','平均分配的对照研究')}</div></details>
 <details><summary>模型参与选择的范围和分数</summary>
 <p>默认在本机按统一规则筛选。选择模型后，最多让它在四份很接近的方案里挑选。任意两份的规则分相差最多 8 分，换仓金额不超过本金的 5%。它不能新增资产、更改预算或放宽交易条件。</p>
 ${table(['比较项','比重','主要依据'],[['收益是否稳定','30%','赚钱的次数、去掉最好一次后的盈亏、前后两半的表现'],['遇到下跌','30%','最差一成的损失、可接受亏损还剩多少、哪项损失最大'],['持仓质量','25%','未来投资价值、资料完整度、资金是否集中'],['买卖成本','15%','费用、交易便利性、期权买卖差价和到期没有收款的次数']])}
 <p>每项先给 0 到 4 分。四项加权后，最高加 6 分。模型选中的方案另加 2 分。两个模型都参与时，第二个模型按相反顺序看方案。两边独立评分，取两次加分的平均值。结果缺项或请求失败，本次只用规则分。选择可能随模型变化，页面会列出换了多少钱。</p>
 <p>可以单独用 OpenAI、DeepSeek、Gemini、Claude、OpenRouter 或自定义接口，也可以选两个模型一起比较。点「生成我的组合」后，入围方案超过一份时才会发送 14 项匿名数字、持有期限和筛选偏好。设置中的连接测试只发送虚拟方案。服务商可能按调用收费。</p>
 <p>比较时段、扣减比例和分数上限由观澜设定。完整公式和入围条件见计算说明第 7 节。</p></details>
 <details><summary>身份、筛选和持仓上限</summary><p>税务居民所在地、投资者类型、持有渠道和美国人士身份均可不填。只用当地证券账户时，按所在市场缩小证券范围。税款和个人账户权限需要另行确认。</p>
 <p>按可买市场、资产类别、最小交易单位、行情完整性和手动排除条件筛选。默认要求分数至少 45，资料覆盖至少 75 分。若两个区间都不及同期利息，且不到一半的买入日超过利息，也先跳过。限定自选时放宽这三项。优先让每类各占一席，再按得分补齐，最多 8 项现货，同类最多 2 项。</p>
 <p>方向相同、两只个股同行业、两只基金已知持仓重合至少 25%、个股在基金中达到 4%、或两年周涨跌的相关系数达到 0.8 时，只留先选入的一项。已披露的持仓可能仅覆盖前 25 项。图表分组另算，只有组内任意两项的相关系数绝对值都大于 0.5 才同图。</p>
 <p>单只股票或房地产信托上限 10%，单只基金 40%，商品单项 15%，加密现货最多一项且上限 5%。期权单列估价，不参加本榜。实际亏损可能超过试算金额。</p></details>
 <details><summary>每项对组合起伏的影响</summary><p>取最近 104 周中至少 80 个共同观察值。用 Ledoit–Wolf 方法把相关矩阵向单位矩阵收缩。各项年方差取本期日涨跌年化方差与两年周涨跌年化方差的平均值，恢复协方差矩阵 Σ。求解 xᵢ(Σx)ᵢ = 1/n 后，把 x 除以总和。缺样本或未收敛时退回按各自波动率的倒数分配。</p><p>单项上限、交易单位、买入费及亏损限制均可能使最终风险贡献不相等。超出可接受亏损时，按比例降低投入再向下取整。24 次后仍超过上限时，缩小范围继续试算，只保留核对过金额的方案。一般要求至少两个方向。只选一类现货或另有期权时可保留单项现货，其余资金留现金。</p></details>
 <details><summary>期权合约和到期收益率</summary>
 <p>主动勾选期权并确认权限后，先查地区限制、报价和可买数量。每次最多持有一种合约，默认最多用本金的 2%，可调至 5%。每个数量都和现货一起试算，成本从本金和亏损额度里各扣一次。限定自选时只看名单内标的的期权。到期不续买。</p>
 <p>组合页会对照不买期权、买期权和其他配法。指定某份合约或要求一定持有期权时，只在满足要求的方案里选。不满足时会说明原因。另看的 5%、10%、20% 涨跌幅不影响组合排名。</p>
 <p>按卖方报价和买入费算成本。到期收到的钱扣除交割费，减去买入成本，再除以成本，得到这笔期权在指定条件下的净收益率。历史试算用过去相近天数的标的价格涨跌，按今天的合约条件计算。它只说明在那些涨跌幅下能拿回多少钱。期权实际成交历史、条件试算和模型估价在页面分开显示。</p>
 <p>股票与 ETF 期权按整张计算。美国标准合约一张 100 股，港股查每份合约的股数，韩股标准合约一张 10 股。没有卖方数量时只按一张试算。按卖价买入，用买卖中间价推算市场计入的波动。只有卖价时会标注，按卖价估算，只允许手选有当日成交的合约。美股和港股考虑提前行权。钉板另演示持有到期的情形。</p>
 <p>期权分析页在同一标的、同一方向、同一到期日里挑选。要有双边报价、价差不超过中间价的 8%、至少 12 段历史记录，且指定情景下扣费后有盈利。利润占到期净收款的比例越高、历史平均保住的本金比例越高，这两项相乘的结果就越大。组合页按整笔资金比较，允许一份单看会亏钱的看跌期权减少全账户的亏损。</p>
 <p>拖动滑杆可以改变现价、行权价、剩余天数、年波动率和利率。证券期权还可以改变派息率。钉板上是持有到期的模型分布，球只用来观察，价格和五项变化率单独算。下方另用同一张图比较实际日涨跌和固定的标准正态曲线。</p>
 <div class="links"><a class="external" href="#options">查看实际合约 ${icon('arrow-right',14)}</a>${external('https://www.theocc.com/clearance-and-settlement/clearing/equity-options-product-specifications','美股合约')}${external('https://www.theocc.com/clearance-and-settlement/clearing/etf-options','ETF 合约')}${external('https://www.hkex.com.hk/Products/Listed-Derivatives/Single-Stock/Stock-Options?sc_lang=zh-cn','港股合约')}${external('https://global.krx.co.kr/contents/GLB/02/0201/0201040402/GLB0201040402.jsp','韩股合约')}${external(rules,'Deribit 合约')}${external(feesPage,'Deribit 费率')}${external(restrictions,'Deribit 地区限制')}</div></details>
 </section>${evidence()}</div>`
 renderStudy(st,studyPeriod)
}
const jobs={'us_data.py':'美国行情','asia_data.py':'港韩行情','macro_data.py':'汇率、利率及加密资产','facts.py':'美国财报和披露日期','asia_facts.py':'亚洲财报','fund_data.py':'基金费用与持仓','options_data.py':'数字货币期权','listed_data.py':'股票与 ETF 期权','environment_data.py':'国债和实际利率','company_data.py':'估值和现金流','product_data.py':'基金价格和派息'}
const deviceLabel={auto:'自动选择',mps:'Apple Silicon · Metal / MPS',cuda:'NVIDIA · CUDA',cpu:'CPU 双精度'}
const stamp=s=>s?new Date(s).toLocaleString('zh-CN',{hour12:false}):'—'
let timer
function jobTable(s){
 const last=s.history?.[0]
 const report=s.busy||s.started?s:last||s
 const pending=Object.entries(report.missing||{})
 const partial=pending.length||Object.values(report.jobs||{}).some(v=>v!=='完成')
 return `<div class="callout ${!s.busy&&(last?.ok===false||partial)?'warn':''}">${esc(s.busy?s.phase||'正在启动更新':s.result||last?.summary||(s.snapshot?.total?'已载入本机数据。':'等待首次更新'))}</div>
 ${Object.entries(report.jobs||{}).map(([k,v])=>kv(jobs[k]||esc(k),esc(v))).join('')}
 ${pending.length?`<details id="pendingSources" ${$('#pendingSources')?.open?'open':''}><summary>查看未更新的资料</summary>
 <p class="hint">能查到上次记录的，仍显示原来的数据和日期。没有记录的项目暂时留空。</p>
 ${pending.map(([name,codes])=>`<p><b>${esc(name)} · ${codes.length} 项</b><br>${codes.map(esc).join('、')}</p>`).join('')}</details>`:''}`
}
function watch(ctx){
 clearTimeout(timer)
 if(!$('#jobState'))return
 const loop=async()=>{
  if(!$('#jobState'))return
  try{
   const s=await ctx.api('status')
   if(!$('#jobState'))return
   ctx.st.status=s;$('#jobState').innerHTML=jobTable(s)
   if(!s.busy){await ctx.load(ctx.st.cur,true);return}
  }catch{if($('#jobState'))$('#jobState').textContent='等待本机服务恢复…'}
  timer=setTimeout(loop,2800)
 }
 timer=setTimeout(loop,1800)
}
async function dataPage(ctx){
 const {main,st,api,valid}=ctx
 const [s,books,delivery,listed]=await Promise.all([api('status'),api('options').catch(()=>[]),api('delivery').catch(()=>({})),api('listed').catch(()=>({items:[]}))])
 if(!valid())return
 const contracts=books.filter(validBook),lastQuote=Math.max(...contracts.map(v=>v.timestamp))
 st.status=s
 const d=st.data,r=d?.method.rates,meta=s.snapshot||{},list=d?.assets||[],fx=d?.method.fx||{}
 const device=meta.engine||{}
 const missing=list.filter(x=>!Object.keys(TERM).every(t=>x.stats[t]?.rank))
 const time=new Date();time.setUTCHours(1,0,0,0)
 const scheduled=time.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
 main.innerHTML=`<div class="between pageHead"><div><h1>数据与设置</h1><div class="subtitle">本机服务 · ${esc(meta.version||'等待首次载入')}</div></div>${btn('refresh',s.busy?'更新中':'立即更新','refresh-cw','primary',s.busy?'disabled':'')}</div>
 <div class="stack">${personalInfo(st)}<div class="dual"><section class="panel padded"><div class="between"><h2>更新状态</h2>${tag(s.busy?'更新中':st.stale?'历史快照':'本机数据库',st.stale?'loss':'gain')}</div>
 ${kv('榜单截止日',ymd(meta.asOf))}${kv('上次计算时间',stamp(meta.updated))}${kv('可用资产',meta.total?meta.total+' 项':'暂无')}
 ${meta.cashBasis?kv('可核对分红',meta.cashBasis.assets+' 项 · '+fmt(meta.cashBasis.events,0)+' 条分配记录'):''}
 ${Object.entries(d?.calendar||{}).map(([k,v])=>kv(MARKET[k]+'最近交易日',v)).join('')}
 <div id="jobState">${jobTable(s)}</div>
 ${missing.length?`<details open><summary>部分期限暂停评分 · ${missing.length} 项</summary>${missing.map(x=>kv(x.symbol,esc(x.issue||Object.values(x.stats).find(z=>z.issue)?.issue))).join('')}</details>`:''}
 </section><section class="panel padded"><h2>更新与计算设备</h2>
 <label class="check"><input type="checkbox" id="auto" ${s.settings.auto?'checked':''}> 每日自动更新</label>
 <p class="hint">服务运行时每天 01:00 UTC（本地约 ${scheduled}）检查上一完整交易日的数据。关闭浏览器不影响服务。关机或退出服务后，下次启动会补查。更新未通过校验时保留之前的版本。</p>
 <label class="field blockHead">计算设备<select id="device">${opt(deviceLabel,s.settings.device)}</select></label>
 ${kv('最近实际使用',esc(device.device||'—'))}${kv('处理器架构',esc(device.arch||'—'))}
 ${device.reason?`<p class="hint">${esc(device.reason)}</p>`:''}
 <p class="hint">显卡用于批量计算共同涨跌的程度，CPU 用双精度核对。显卡不可用或误差超出容差时，自动改用 CPU。</p>
 <div class="blockHead">${btn('settings','保存设置','save','primary',s.busy?'disabled':'')}</div></section></div>
 ${d?`<section class="panel padded"><div class="between"><h2>参评资产与来源</h2>${btn('dataCSV','导出全部资产','download')}</div>
 ${table(['资产类型','总数','短期评分','中期评分','长期评分','主要行情来源'],CAT.slice(1).map(a=>{const g=list.filter(x=>x.category===a);return [a,g.length,...Object.keys(TERM).map(t=>g.filter(x=>x.stats[t]?.rank).length),[...new Set(g.map(x=>x.feed))].map(esc).join('、')]}))}
 <p class="hint">美国上市证券和港韩股票用含分红拆股调整的收盘记录，港韩行情用 NAVER 补充。加密现货按世界时取日线。美国财务资料来自 SEC，港韩财务资料来自 NAVER、Stock Analysis 与公司公告。基金费率与持仓取自发行商或公开摘要。每项详情列出各自日期和链接。下方另列期权报价。</p>
 <div class="links">${external('https://www.sec.gov/search-filings/edgar-application-programming-interfaces','SEC 公司财务资料')}${external('https://finance.yahoo.com/','Yahoo Finance')}${external('https://finance.naver.com/','NAVER')}${external('https://www.hkex.com.hk/eng/stat/smstat/dayquot/qtn.asp','香港交易所')}${external('https://www.coinbase.com/','Coinbase')}${external('https://www.bitstamp.net/','Bitstamp')}</div></section>
 <section class="panel padded"><div class="between"><h2>股票与 ETF 期权</h2><a class="external" href="#options">查看或更新报价 ${icon('arrow-right',15)}</a></div>
 ${table(['市场','名单内证券','有双边报价','可估价证券','有效期内可估价证券','可估价合约','合约总数'],['US','ETF','HK','KR'].map(m=>{
 const subset=listed.items.filter(x=>(x.kind==='ETF'?'ETF':x.market)===m)
 return [m==='ETF'?'美国 ETF':m==='US'?'美国个股及信托':MARKET[m],subset.length,subset.filter(x=>x.books).length,subset.filter(x=>x.models).length,subset.filter(x=>x.models&&!x.retained&&x.validUntil>Date.now()).length,...['models','count'].map(k=>fmt(subset.reduce((s,x)=>s+x[k],0),0))]
 }))}
 <p>${listed.updated?'名录核对时间为 '+stamp(listed.updated)+'。':''}合约有卖价且价格能可靠反推出波动率时可估价。自动挑选还要有买价。报价过期或更新失败后，仅展示旧记录。</p>
 <p>美股和 ETF 按 Nasdaq 延迟报价，港股按港交所实际合约单位和费率。${listed.items.filter(x=>x.market==='KR'&&x.series).length} 只韩股匹配到标准合约，买卖盘来自本机导入。各市场的报价日期分别列在合约页。</p>
 <div class="links">${external('https://www.nasdaq.com/market-activity/quotes/option-chain','Nasdaq 期权链')}${external('https://www.hkex.com.hk/eng/sorc/options/stock_options_search.aspx','港交所买卖报价')}<a class="external" href="#options/005930.KS">韩股名录与导入 ${icon('arrow-right',15)}</a></div></section>
 <section class="panel padded"><div class="between"><h2>数字货币期权与结算记录</h2><a class="external" href="#options/BTC">查看或更新报价 ${icon('arrow-right',15)}</a></div>
 <p>${contracts.length?'最近一份报价于 '+quoteTime(lastQuote)+'。':'还没有完整报价。'}每份合约按自己的时间核对，超过 24 小时只保留历史报价。这里的合约单独计数。</p>
 ${table(['标的','看涨','看跌','报价通过检查','结算记录','最近结算日'],['BTC','ETH'].map(k=>{
  const q=contracts.filter(v=>v.asset===k),rows=delivery[k]?.rows||[]
  return [k,q.filter(v=>v.side==='call').length,q.filter(v=>v.side==='put').length,q.filter(v=>!quoteProblem(v)).length,rows.length+' 天',rows.length?new Date(rows.at(-1)[0]*86400000).toISOString().slice(0,10):'—']
 }))}
 <p class="hint">来源为 Deribit 公开买卖报价、合约成交记录和美元指数结算价。报价合格后还要看持有期、历史记录、目标和实际成本。</p></section>
 <div class="dual"><section class="panel padded"><h2>汇率和现金参照</h2>${kv('本次计价货币',CUR[st.cur]+' · '+st.cur)}${kv('短期利率',pct(r.pct,4,false)+' · '+r.last)}${kv('利率来源',external(r.url,r.source))}
 ${Object.entries(fx).map(([c,q])=>kv('1 美元兑'+CUR[c],fmt(q.value,6)+' · '+q.last)).join('')}
 <p class="hint">${external(fx.EUR?.url,'欧洲央行参考汇率')}。非公布日使用最近有效值。汇率变化会影响用其他货币计算的涨跌和排名。</p></section>
 <section class="panel padded"><h2>历史榜单</h2><div class="flex"><select id="archive" aria-label="历史榜单日期" class="basic">${opt(Object.fromEntries(s.days.map(v=>[v,v])),d.asOf)}</select>${btn('archive','导出当日分数','file-down')}</div>
 <h3 class="blockHead">最近更新记录</h3>${s.history.slice(0,5).map(x=>`<div class="log"><small>${stamp(x.at)}</small><p class="${x.ok?'':'loss'}">${esc(x.summary)}</p></div>`).join('')}</section></div>`:''}
 <section class="panel padded"><h2>保存在本机的内容</h2>
 <p>行情、资产介绍和每日榜单保存在网站文件夹里。自选和对比保存在当前浏览器。身份、金额和可接受亏损只在浏览器里处理，勾选保存后可在组合页清空。重新打开页面需要再次确认期权权限。</p>
 <p>默认按本机规则选择。选用模型并点击生成组合后，只有多份方案入围时才会向所选服务发送期限、偏好和匿名比较指标。临时密钥只在本机服务的内存中，退出服务后清除。API 费用另计。</p>
 <a href="#portfolio" class="external">在投资组合中设置 API 密钥 ${icon('arrow-right',14)}</a></section></div>`
 if(s.busy)watch(ctx)
}
export async function openPage(ctx){if(ctx.st.route==='methods')methodPage(ctx);else await dataPage(ctx)}
export async function action(a,b,ctx){
 const {st,api}=ctx
 if(a==='study'){studyPeriod=+b.dataset.value;$('#study').innerHTML=studyHTML(st.data,studyPeriod,st);renderStudy(st,studyPeriod)}
 if(a==='studyCSV')return st.account?exportPersonalStudy(st,studyPeriod):exportStudy(st.data,studyPeriod)
 if(a==='settings'||a==='refresh'){
  b.disabled=true
  try{
   const s=await api(a,a==='settings'?{auto:$('#auto').checked,device:$('#device').value}:{})
   st.status=s;toast(a==='settings'?'已保存更新设置。':'正在获取新行情，可继续浏览。')
   await ctx.render()
   if(s.busy)watch(ctx)
  }finally{b.disabled=false}
 }
 if(a==='dataCSV'){
  const terms=Object.keys(TERM)
  const fields=terms.flatMap(t=>dimensions(null,st.data.terms[t][2]).map(v=>TERM[t][0]+v.name+'分'))
  csvFile('观澜-全部资产-'+st.cur+'-'+st.data.asOf,[['代码','名称','交易所','计价货币','收盘','日期',...(st.account?terms.flatMap(t=>netColumns().map(k=>TERM[t][0]+k)):[]),'短期分数','中期分数','长期分数',...fields,'主要对照','介绍','风险','来源'],...st.data.assets.map(x=>[x.symbol,x.name,x.exchange,st.cur,x.price,x.latest,...(st.account?terms.flatMap(t=>netExport(assetCash(st,x,t))):[]),...terms.map(t=>x.stats[t]?.score),...terms.flatMap(t=>dimensions(x.stats[t],st.data.terms[t][2]).map(v=>v.score)),x.bench,x.about,x.risk,x.feed])])
 }
 if(a==='archive'){
  const data=await api('archive/'+st.cur+'/'+$('#archive').value)
  const history={}
  if(st.account){
   for(const t of Object.keys(TERM)){
    const list=data.assets.map(v=>{
     const asset=st.by[v.symbol],y=v.stats[t]
     const z=asset&&y?.rank&&y.start?compareCash(st.account,asset,toDay(y.start),toDay(data.asOf)):{error:'本期资料不足'}
     history[v.symbol+'/'+t]=z
     return z
    }).filter(v=>!v.error).sort((a,b)=>b.roi-a.roi)
    list.forEach((v,i)=>{v.rank=i&&Math.abs(list[i-1].roi-v.roi)<1e-12?list[i-1].rank:i+1})
   }
  }
  const cols=data.policy?.labels||['价格分','相对现金分','跌幅分']
  const axes=(y,t)=>cols.length===6&&data.terms?.[t]?.[2]?.length===6?dimensions(y,data.terms[t][2]):[]
  csvFile('观澜-历史排名-'+st.cur+'-'+data.asOf,[['代码','日期','价格','币种','期限',...(st.account?netColumns():[]),'研究分名次','分数',...axes(null,'mid').map(v=>v.name+'分'),...cols,'有效权重%','规则版本'],...data.assets.flatMap(x=>Object.entries(x.stats).map(([t,y])=>[x.symbol,x.latest,x.price,data.currency,TERM[t][0],...(st.account?netExport(history[x.symbol+'/'+t]):[]),y.rank,y.score,...axes(y,t).map(v=>v.score),...(y.parts||cols.map(()=>null)),y.support,data.version]))])
 }
}
