import {external} from './base.js'
const refs=[
 ['https://www.msci.com/indexes/documents/methodology/2_MSCI_Momentum_Indexes_Methodology_20250417.pdf#page=4','MSCI · 动量指数方法','中期参考跳过最近一个月的 6 个月和 12 个月表现，并考虑波动。这里换用本币利息、独立的波动估计和计分函数。'],
 ['https://web.stanford.edu/~wfsharpe/art/sr/sr.htm','William Sharpe · 回报与风险','先扣去同时期可作比较的回报，再看差额的平均值和起伏。'],
 ['https://www.nber.org/papers/t0055','Newey 与 West · 相邻观测的关联','用相邻数周的共同变化调整分母。4 周及最小波动限制由本站设定。'],
 ['https://www.morningstar.com/investing-definitions/morningstar-rating-for-funds','Morningstar · 基金同类比较','同类产品放在一起比较，考虑风险。本站同时保留跨类别比较，没有采用星级。'],
 ['https://www.msci.com/indexes/index/705130/msci-world-enhanced-value-index','MSCI · 增强价值指数','参考在行业内看价格相对经营数据的做法。没有使用分析师预测利润。'],
 ['https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_5_factors_2x3.html','Fama 与 French · 盈利、估值和资产扩张','参考盈利能力和资产增长的研究思路。使用的会计指标与论文组合有区别。'],
 ['https://www.aqr.com/insights/research/working-paper/quality-minus-junk','AQR · 企业质量','同时看赚钱能力和财务安全。本站采用经营现金、资本回报和股东权益等可查指标。'],
 ['https://www.spglobal.com/spdji/en/indices/dividends-factors/sp-500-quality-index/','标普道琼斯 · 质量指数','盈利、负债和会计质量是不同问题。这里未使用标普的成分、官方评级或权重。'],
 ['https://www.bis.org/committees/bcbs/basel-framework/standard/mar/10/inforce/2022-01-01/published/2019-12-15','巴塞尔委员会 · 尾部损失','参考极端亏损的平均值。本站用历史上最差 5% 的日子，口径和监管资本要求不同。'],
 ['https://www.math.columbia.edu/~chekhlov/ChekhlovUryasevZabarankin--03-2004.pdf','Chekhlov、Uryasev、Zabarankin · 深度回撤','比较一组较深的下跌。这里按每日相对高点的百分比计算，取最深的一成。'],
 ['https://www.msci.com/research-and-insights/paper/the-msci-macro-finance-model','MSCI · 宏观金融模型','参考把市场变化拆开估计的思路。本站使用四个公开市场指标，估计方法与压力幅度自行设定。'],
 ['https://vlab.stern.nyu.edu/docs/liquidity/ILLIQ-HIST','纽约大学 V-Lab · Amihud 流动性指标','每单位成交金额对应的价格变化，与日成交额一起比较。'],
 ['https://syndication.finra.org/content/duration-what-interest-rate-hike-could-do-your-bond-portfolio','FINRA · 利率与债券价格','用久期估算利率变动的影响。本站久期为粗估，不是基金当日公布的数字。'],
 ['https://www.reit.com/glossary/funds-operation-ffo','Nareit · 房地产经营收益','比较地产信托时，考虑房地产折旧和资产出售的影响。'],
 ['https://www.aqr.com/-/media/AQR/Documents/White-Papers/AQR-Time-to-Diversify.pdf?sc_lang=en#page=3','AQR · 分散持有与物价风险','检验股票和债券一起下跌、通胀预期上升时的商品表现。本站使用当周价格关系。'],
 ['https://www.nber.org/papers/w25882','Liu、Tsyvinski、Wu · 加密资产风险','单独检查加密市场的共同风险。周末成交和冷清日比较是本站的观察指标。'],
 ['https://ledoit.net/honey_abstract.htm','Ledoit 与 Wolf · 改善协方差估计','减少对短样本中极端相关性的依赖。本站在标准化周回报上向单位矩阵收缩。'],
 ['https://scikit-learn.org/stable/modules/generated/sklearn.covariance.ledoit_wolf.html','Ledoit–Wolf · 收缩估计计算参考','组合计算先估相关性，再恢复各资产各自的波动。'],
 ['https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1271972','Maillard、Roncalli、Teïletche · 等风险贡献','让每项对组合波动的影响接近。实际买入比例还受金额和交易单位限制。'],
 ['https://statistics.stanford.edu/technical-reports/stationary-bootstrap','Politis 与 Romano · 连续片段重抽样','新旧方法按同一期配对，保留部分相邻关系，检查结果对样本的依赖。'],
 ['https://www.sec.gov/search-filings/edgar-application-programming-interfaces','美国 SEC · 公开财报数据','用各份年报的提交日期和文件编号，检查当时已经公开的会计数据。'],
 ['https://www.itl.nist.gov/div898/handbook/eda/section3/eda3661.htm','NIST · 标准正态曲线','所有投资共用一个固定公式作参照，保留实际涨跌的差异。'],
 ['https://www.columbia.edu/~mh2078/FoundationsFE/BlackScholes.pdf#page=7','哥伦比亚大学 · 期权定价','期权价格及变化率由公式独立计算，落球只用来观察。']
]
export function evidence(){
 return `<section class="panel padded"><h2>研究和数据依据</h2>
 <p>下面列出各项参考了哪些做法。具体的分值、比重、门槛和筛选规则由观澜制定。这些机构没有给本榜单打分或背书。</p>
 <div class="sourceGrid">${refs.map(([url,title,note])=>`<div class="refitem">${external(url,title)}<p>${note}</p></div>`).join('')}</div></section>`
}
