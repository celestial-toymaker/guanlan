# 汇率、短期利率与加密资产

首轮在 2027 年 1 月 1 日取数。21 份文件共 69,547 行，保存在 `store/raw/`。10 种加密资产计入投资清单，汇率和利率仅供换算与比较。每份文件分别记录取数时刻、数据来源和逐日观察值。最新一天取实际可用记录，数据日期和取数日期可能不同。

## 换算计价货币

使用[欧洲央行同一批次的参考汇率](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)。原始价格以欧元为基准。以韩元为例，把每欧元对应的韩元数除以每欧元对应的美元数，就得到每美元对应的韩元数。

| 文件代码 | 每美元可换的货币 | 首轮观察日 |
| --- | --- | --- |
| USDKRW | 韩元 | 2014-01-02 至 2026-12-31 |
| USDHKD | 港元 | 同上 |
| USDCNY | 人民币 | 同上 |
| USDEUR | 欧元 | 同上 |
| USDJPY | 日元 | 同上 |

这五组数据各有 3,327 个日期。将 A 币种的金额换成 B 币种时，先除以当日的美元兑 A 汇率，再乘以当日的美元兑 B 汇率。美元自身按 1 计算。参考汇率与证券收盘时间可能不同，实际兑换还要考虑价差和手续费。没有发布汇率的日期不另造报价。

## 现金比较的参考利率

每项都以年利率的百分数保存。比如 4.46 表示年利率 4.46%，算收益时先除以 100。各地利率的期限和用途有差别，只适合当作相应币种的比较基准。用户自己的存款利率、现金余额利息和借款成本可能不同。

| 文件代码 | 数据来源和口径 | 首轮最后日期 |
| --- | --- | --- |
| RATE_USD | [美国联邦储备委员会 H.15，经 FRED 发布](https://fred.stlouisfed.org/series/DGS3MO)，3 个月美国国债收益率 | 2026-12-30 |
| RATE_KRW | [韩国银行](https://www.bok.or.kr/portal/singl/baseRate/list.do?dataSeCd=01&menuNo=200643)，生效中的基准利率 | 2026-12-31 |
| RATE_HKD | [香港金管局统计月报的每日记录](https://apidocs.hkma.gov.hk/documentation/market-data-and-statistics/monthly-statistical-bulletin/er-ir/hk-interbank-ir-daily/)及[最新每日数据](https://apidocs.hkma.gov.hk/documentation/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity/)，1 个月港元拆息 | 2026-12-31 |
| RATE_CNY | [东方财富的银行间拆借利率](https://data.eastmoney.com/shibor/shibor.aspx)，3 个月上海银行间同业拆放利率 | 2026-12-31 |
| RATE_EUR | [欧洲央行，经 FRED 发布](https://fred.stlouisfed.org/series/ECBDFR)，存款便利利率 | 2026-12-30 |
| RATE_JPY | [日本银行 FM01](https://www.stat-search.boj.or.jp/ssi/mtshtml/fm01_d_1_en.html)，无担保隔夜拆借日均利率 | 2026-12-28 |

韩国银行发布利率变更生效日。网站按变更表逐日记录当时生效的值。首轮最后一次调整为 2026 年 11 月 26 日。原始生效日与利率保存在 `changes`，最近一次生效日记为 `lastChange`。这组数据包含周末。

香港金管局每日文件的部分早期记录与统计月报有出入。例如 2019 年 9 月 19 日的每日文件写为 199.286，月报中为 1.99286。程序优先使用月报中的每日定盘利率，月报截止日之后才补入每日发布的同一指标。两个接口均记录在文件内，便于复核。

## 美元现货价格

加密资产按世界时的完整自然日取最后一笔成交价。文件中的成交量以相应币种的枚数计。全部直接使用美元现货，未将稳定币等同于美元。为保持可比，每种资产的全段历史采用同一交易场所。没有成交记录的日子留空。

| 交易场所 | 代码 | 首轮最早至最晚记录 |
| --- | --- | --- |
| [Coinbase Exchange](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles) | BTC-USD | 2015-07-20 至 2026-12-31 |
| Coinbase Exchange | ETH-USD | 2016-05-18 至 2026-12-31 |
| Coinbase Exchange | SOL-USD | 2021-06-17 至 2026-12-31 |
| [Bitstamp](https://www.bitstamp.net/api/) | XRP-USD | 2016-12-16 至 2026-12-31 |
| Coinbase Exchange | ADA-USD | 2021-03-18 至 2026-12-31 |
| Coinbase Exchange | LTC-USD | 2016-08-17 至 2026-12-31 |
| Coinbase Exchange | BCH-USD | 2017-12-20 至 2026-12-31 |
| Coinbase Exchange | LINK-USD | 2019-06-27 至 2026-12-31 |
| Coinbase Exchange | DOGE-USD | 2021-06-03 至 2026-12-31 |
| Coinbase Exchange | XLM-USD | 2019-03-14 至 2026-12-31 |

首轮实测每项最近五年都有连续的每日成交记录。更早的个别交易日没有数据，尤其是刚上线的时期。日线只反映相应交易场所，交易所报价可能不同。这些价格未计手续费、质押收益或分叉后取得的其他币。

数量步长保存在 `lot`，最低美元金额保存在 `minUSD`，来源保存在 `lotURL`。程序每天核对[Coinbase 产品信息](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-single-product)和 [Bitstamp 市场信息](https://www.bitstamp.net/api/v2/markets/)。若当日无法核对交易限制，最新价格可供查看，缺少交易限制的项目应退出组合分配。用户实际可买的品种、最低金额和费用取决于所用平台及所在地区。

## 运行和复核

在网站目录内使用本机 Python 3.11 或更新版本，网络请求依赖 requests。无需登录、密钥或交易授权。命令只请求公开行情与品种参数，不上传个人偏好或持仓。

```sh
python3 macro_data.py
python3 macro_data.py --check
```

第一条命令获取最近一个完整世界时自然日及以前的资料。每次最多并行 4 个任务。汇率、利率重读历史，加密资产默认重读本机最后一笔之前的两周并补齐后续数据。当天已核对完最新日线和交易限制的加密资产会跳过重复下载。单个项目通过验证后才替换同名文件。行情请求失败或记录异常时，保留该项目上次成功的文件并返回非零状态。

第二条命令离线核对日期、价格、成交量、近三年完整度和交易限制。Apple Silicon 上额外使用系统 Accelerate 框架复核双精度均值。跨过世界时零点后，应先更新再验证。

单独更新汇率可运行 `python3 macro_data.py FX`。单独更新一种利率或加密资产可运行 `python3 macro_data.py RATE_USD BTC-USD`。需要重取全部加密历史时，使用 `python3 macro_data.py --rebuild`。

每行依次为观察日、数值、相同数值、成交量。这些序列无股票分红拆股调整，沿用全站相同的数据结构。没有适用成交量的字段为 null。日线全部排除当前尚未结束的世界时自然日。利率发布可能滞后，回看历史时应注意观察日与首次公布日的差别。当前文件采用最新可得的历史修订值，无法重建全部过往版本。
