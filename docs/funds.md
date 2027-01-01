# 基金费用与持仓

这份数据用来查看买进一只基金后，资金主要投向哪些证券，以及几只基金买了多少相同的证券。持仓公布有时差，比较时请同时看每只基金的持仓日期和披露范围。

## 本地数据

2027 年 1 月 1 日获取的首批数据覆盖 99 只产品，包括 48 只股票基金、32 只债券基金、14 只商品产品和 5 只房地产基金。85 只基金共识别出 52,863 条股票和债券持仓，同一证券出现在两只基金中会各计一条。

每只产品都列出了费用来源。87 只采用发行商公布的费用，10 只的费用与发行商资料核对一致。[UNG 天然气基金](https://stockanalysis.com/etf/ung/) 和 [CPER 铜基金](https://stockanalysis.com/etf/cper/) 暂用第三方摘要。

| 资料范围 | 数量 | 持仓日期 | 比较时的用法 |
| --- | ---: | --- | --- |
| 发行商持仓文件 | 55 | 2026-12-30 | 读取文件中能识别的股票和债券，包含小额持仓 |
| 公开前 25 项 | 30 | 5 只为 2026-12-30，QQQ 为 2026-12-29，24 只 Vanguard 为 2026-11-30 | 只算能够确认证券身份的项目，实际重合可能更多 |
| 商品产品 | 14 | 暂无可比明细 | 只列费用。期货保证金、抵押品和实物金属的含义不同，分开处理 |

以 SPY 和 VTI 为例，SPY 有 503 条可识别持仓，VTI 公布在摘要中的 25 条合计占 45.55%。在这两个日期的清单中，把两只基金都持有的证券逐一找出，再把每项较小的权重相加，得到约 45.55%。这个结果只覆盖可核对的部分。没有匹配到的证券也可能出现在 VTI 的其余持仓里。

## 更新和检查

在 `vista` 目录下运行以下命令。脚本使用 Python 3 标准库，无需账户或密钥。只向公开资料页请求基金信息，用户的持仓、金额和偏好均留在本机。

```sh
python3 fund_data.py
python3 fund_data.py --symbols SPY QQQ
python3 fund_data.py --check
```

第一行更新全部基金，第二行只更新指定代码，第三行离线检查费用、来源、日期、权重和重复记录。基金清单包括 `symbols.json` 中 `fund`、`bond`、`commodity` 的全部代码，以及 `reit` 的前五项。数据保存在 `store/funds.json`。

脚本分别更新费用和持仓。遇到网络失败、页面格式不符、持仓日期倒退或已有持仓突然全部缺失时，保留受影响字段的上次有效值和原日期。首次获取失败时，缺少的数值留空。整份文件写完后一次替换旧文件，运行期间仍可读取原数据。

## 费用口径

`fee` 已用百分数表示。SPY 的 `0.0945` 表示 0.0945%，按持有金额全年维持 10,000 美元估算，折合约 9.45 美元。基金日常开支通常已体现在净值中，用净值或交易价格计算过去收益时不要再扣一次。交易价差、交易佣金和个人税款另计。详见[美国证监会的基金费用说明](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/mutual-fund-and-etf-fees-and-expenses-investor-bulletin)。

- 基金费用来自 [iShares 产品目录](https://www.ishares.com/us/products/etf-investments)、[State Street 产品页](https://www.ssga.com/us/en/intermediary/etfs/state-street-spdr-sp-500-etf-trust-spy)、[Vanguard 产品页](https://investor.vanguard.com/investment-products/etfs/profile/vti)、发行商公开资料及 [Stock Analysis 产品摘要](https://stockanalysis.com/etf/qqq/)。每项费用都保留对应链接和原始口径。净费率已考虑适用的减免，公布的总费率可能高于净费率。
- [CORN](https://etfs.teucrium.com/CORN/fund_facts) 和 [WEAT](https://etfs.teucrium.com/WEAT/fund_facts) 采用 Teucrium 公布的一年收支平衡口径，分别为 0.61% 和 0.62%。比较时要留意这一差异。
- 另有 12 只产品在 2027 年 1 月 1 日逐一核对过发行商资料，记录在 `issuerCheck`。其中 [DBC](https://www.invesco.com/us/en/financial-products/etfs/invesco-db-commodity-index-tracking-fund.html) 和 [DBA](https://www.invesco.com/us/en/financial-products/etfs/invesco-db-agriculture-fund.html) 的基金详情页分别列出 0.82% 和 0.83% 的净费率。第三方摘要仍分别显示 0.84% 和 0.93% 时，优先列出已核对的净费率，并把第三方数据保存在 `secondaryFee`。第三方数值更新后，脚本采用新值，原核对日期保持不变。

## 持仓来源和识别

- [iShares 持仓 CSV 示例](https://www.ishares.com/us/products/239710/ishares-russell-2000-etf/latest-holdings.csv) 将权重显示到小数点后两位。为保留小额持仓，脚本用每项市值除以文件中所有正负市值的净和。逐行与公布权重核对，误差超过 0.0051 个百分点就拒绝此次更新。
- [State Street 持仓表示例](https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx) 直接采用表内权重。读取前核对基金代码和日期，只解析工作表中的数据。
- 对使用 [Stock Analysis 持仓摘要](https://stockanalysis.com/etf/qqq/holdings/) 的基金，仅保留公开前 25 项中有可靠标识的持仓。港股与韩股代码保留前导零，同一公司的不同类别股票独立计算。普通美国国债只在发行人、到期日和票息与 [AGG 官方清单](https://www.ishares.com/us/products/239458/ishares-core-u-s-aggregate-bond-etf/latest-holdings.csv) 唯一匹配时统一证券代码。
- EDV 的 2026 年 11 月 30 日摘要没有列出证券代码。前十项按面值和权重核对了 [Vanguard 公布的美国国债本金及利息分拆证券](https://advisors.vanguard.com/investments/products/edv/vanguard-extended-duration-treasury-etf)。这份对应关系只适用于该期数据。

## 字段

| 字段 | 含义 |
| --- | --- |
| `asOf`、`fetchedAt` | 官方或摘要标明的持仓日期、实际获取日期或 UTC 时间 |
| `source`、`url`、`identityUrl` | 持仓来源、原始链接、额外核对证券代码的资料。商品产品的来源栏指向费率资料 |
| `feeSource`、`feeUrl`、`feeType` | 费用来源、原始链接和发行商或摘要标注的口径 |
| `feeAsOf`、`feeFetchedAt` | 来源明确注明的费率日期、资料实际获取时间。未写明的日期为 `null` |
| `holdings` | 按权重从高到低排列，每项依次是证券代码、名称和持仓百分数 |
| `scope` | `issuer` 表示发行商文件，`top25` 表示部分持仓，`commodity` 表示仅记录商品产品费用。缺少可识别资料时为 `unidentified` 或 `none` |
| `coverage` | 已识别股票和债券的权重之和。现金、未上市权利、卖空和衍生品等已排除。基金买入证券后仍有款项等待结算时，持仓合计可能超过 100%。没有可比持仓时为 `null` |
