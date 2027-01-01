# 香港和韩国市场数据

网站在本机保存日线和财务资料。价格用交易所当地货币，日期按当地交易日记录。香港的 24 项包含领展房产基金，韩国有 24 只股票。另外两只基金只作市场比较，不增加可选资产数。

## 首次收录范围

下表记录 2027 年 1 月 1 日核对的快照。以后查看每份文件中的最后交易日和抓取时间。

| 市场 | 数量 | 日线条数 | 最后收盘日 | 单位 |
|---|---:|---:|---|---|
| 香港 | 24 | 57,542 | 2026-12-31 | 港元 |
| 韩国 | 24 | 58,702 | 2026-12-30 | 韩元 |
| [盈富基金 2800.HK](https://www.trahk.com.hk/en-hk/trahk-fund/) | 1 | 2,461 | 2026-12-31 | 港元 |
| [KODEX 200 069500.KS](https://www.samsungfund.com/etf/product/view.do?id=2ETF01) | 1 | 2,450 | 2026-12-30 | 韩元 |

全部 50 项共 121,155 条。两只比较基金跟踪各自市场的主要指数，回报包含费用和跟踪偏差。大部分历史始于 2017 年 1 月。小米、美团和阿里巴巴分别从 2018-07-09、2018-09-20 和 2019-11-26 的香港上市日开始。保留停牌和休市日期的空缺，不将缺口当成零涨跌。

## 本机更新

在 `vista` 目录执行，先更新行情再更新财务估值。使用本机原生 Python 3.11 和 requests。

```sh
python3 -B asia_data.py
python3 -B asia_facts.py
```

两个脚本都支持 `--store` 指向独立的存储目录，支持 `--full` 强制刷新，也可在最后给出若干代码。仅行情脚本接受比较基金代码。写入时先在同一目录生成临时文件，校验后替换旧文件。失败的项目保留上次记录，终端会显示代码和原因。行情源限流或连接连续失败时暂停该来源。免费接口会出现网络故障、修订和延时，不能把抓取日当作收盘日。

默认检查最近三个月行情。遇到新分红、拆股、历史价格修订、缓存过短，或距上次全量刷新满 30 天，重新获取最近十年。财务脚本每天检查最新每股净资产，按本地最新收盘价重算市净率。同一天且收盘记录未变时直接使用缓存，年报源每七天复查一次。

## 行情与交易单位

- `store/raw/<代码>.json` 的每行依次是交易日、来源收盘价、复权收盘价、成交量。日线按日期升序排列。历史收盘价可能已按后续拆股调整。计算收益用复权收盘价，估算购买金额用最近收盘价。分红和拆股以数据商已经记录的项目为准。个别分拆、赠股和实物分派可能不完整。
- 主要来源为 [Yahoo Finance 历史行情](https://finance.yahoo.com/quote/0700.HK/history/)。在缺价或日线成交量为零时，再用 [NAVER 当地日线](https://api.stock.naver.com/chart/foreign/item/0700.HK/day?startDateTime=202612010000&endDateTime=202612312359) 核对。遇到半日市，查询收盘后确认的最后价格。首次收录时所有香港项目的 12 月 31 日收盘价均已用第二个来源复核。
- 两个来源记录历史拆股、分红的方式可能不同。补缺先检查相邻重合日的价格比例。复权比例变化或发生公司行动时，不能直接沿用前一天的比例。仍有缺口的韩国记录再调取 NAVER 未复权成交价，至少用两个同一口径下的交易日核对比例。原始成交记录保存在 `dailyTape`。来源按页返回，新数据到来后网址里的页码会移动。韩国补充成交量可能包含盘后交易。
- `repairs` 列出每次核对或替换的日期和来源。初始快照共 870 项，包含 25 个半日收盘核对。韩国有 7 天另行核对原始成交记录，其中 2022 年 2 月 28 日的三星生物制剂按[韩国交易所除权通知](https://kind.krx.co.kr/external/2022/02/25/000917/20220225002100/99301.htm)确定新旧价格的分界。2025 年公司分拆时[交易暂停](https://kind.krx.co.kr/external/2025/10/30/000131/20251030000255/68629.htm)，10 月 30 日至 11 月 21 日无成交。两年的合并报表范围也发生了变化。
- `store/asia_lots.json` 只收录 48 项。港股逐项采用[香港交易所证券清单](https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx)的港币交易柜台每手数量。首次取得的清单标注 2027-01-04，即下一个交易日。韩国普通股每次可交易一股，见[韩国交易所交易指南](https://global.krx.co.kr/contents/GLB/01/0109/0109000000/guide_to_trading_in_the_korean_stock_market.pdf)。交易单位用于当前金额估算，不用于追溯历史交易规则。

## 财务口径

`store/asia_facts.json` 按代码保存最新已公布的数据。年报金额按 `statementCurrency` 的一个货币单位记账。每股净资产 `bookPerShare` 与价格使用相同货币，市净率 `pb` 为收盘价除以每股净资产。年报期末 `period`、每股数据期末 `bookDate`、估值日 `pbDate` 和抓取时间 `retrievedAt` 含义不同。源数据未提供年报首次公开日期时，`filing` 留空。这份快照只供当前比较，不用于还原过去某天能得到的财务信息。

| 指标 | 计算方式 | 首次有值的数量 |
|---|---|---:|
| 每股净资产、市净率 | 使用最近已公布的账面价值与当地收盘价 | 48 |
| 总资产增长 `growth` | 两个年末的总资产之比减一 | 48 |
| 净资产收益率 `roe` | 归属股东的净利润除以年初与年末股东权益的平均值 | 47 |
| 营业利润与平均股东权益之比 `profitability` | 年报营业利润除以同一平均值 | 37 |

后三项以百分数保存，例如 12.5 表示 12.5%。银行和保险企业的经营收入与一般企业差别较大，十家金融企业只采用净资产收益率衡量盈利。领展按基金单位计算净资产，企业盈利比率留空。缺项用 `null` 表示。

### 香港

采用东方财富按报表原币公布的[资产负债表](https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_HKF10_FN_BALANCE&columns=ALL&filter=%28SECUCODE%3D%2200700.HK%22%29&pageSize=60&sortColumns=REPORT_DATE&sortTypes=-1)和利润表。只取连续两期年报，先核对币种、起止日期和代码。可对照[腾讯 2025 年年报](https://static.www.tencent.com/uploads/2026/04/09/62d786fcf3d3c8cb7e54791ee95439ac.pdf#page=130)。文件中的 `source`、`balanceSource`、`bookSource` 和 `shareSource` 可追溯到具体公司。

每股净资产一般按最新报表中的股东权益除以估值时全部已发行普通股估算。若优先股、永久资本或其他权益工具计入股东权益且金额单列，先扣除。期间若有增发、回购或重大交易，估计值会与财报日每股数字有差异。三家以美元、十四家以人民币报告的公司，先用[欧洲央行参考汇率](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)换算至港币。选估值日或此前七天内最近一个同时有美元、人民币和港币参考价的日期。汇率为每日参考值，公布时间可能晚于港股收盘。

两处采用公司直接披露的数据，需随新报表核对。汇丰采用[2026 年第三季度报告第 42 页](https://www.hsbc.com/-/files/hsbc/investors/hsbc-results/2026/3q/pdfs/hsbc-holdings-plc/261027-3q-2026-earnings-release-6-k.pdf#page=43)披露的普通股每股净资产 10.14 美元。后续报表若不能分开核对其他权益工具，脚本会保留旧记录并提示。领展的年末资产和持有人净资产来自[2025/26 年报](https://www.linkreit.com/-/media/linkreit/investor-relations/financial-reports-and-presentations/financial-report/2026/fy2526-annual-report_governance-disclosures-and-financial-statements_b2_en.pdf?hash=1526F2F567F1DACA81E177AA69545FD5&rev=6d28d1c56614433fb185c3b1210fce86#page=117)，该年度数据为固定摘录。每单位净资产通过 NAVER 更新，初始值 56.99 港币与[2026 年中报](https://www.linkreit.com/-/media/linkreit/investor-relations/regulatory-disclosure/announcements-and-circulars/2026/e_20261112_interim-results-announcement.pdf?hash=C4E96CA0FE4B45DA6C44BE869CAA4E30&rev=fb6f77602098438992a6d11abf0b2e0c#page=25)一致。

### 韩国

[NAVER 年报数据](https://m.stock.naver.com/api/stock/005930/finance/annual)提供实际营业利润、归属母公司股东的净利润和净资产收益率。排除市场预测列。利润以亿韩元公布，[Stock Analysis 的年度资产负债表](https://stockanalysis.com/quote/krx/005930/financials/balance-sheet/)以百万韩元公布，统一换算为韩元。股东权益扣除非控股股东权益，计算出的净资产收益率再与 NAVER 比较。首次收录的 24 家公司差异均小于 0.1 个百分点。可对照[三星电子正式财务报告第 28 页](https://images.samsung.com/is/content/samsung/assets/global/ir/docs/2026_1Q_Interim_Report.pdf#page=28)。

## 核验结果

已重放所有 50 项下载的完整历史及其最近三个月切片，验证全量与增量结果一致。逐项检查了日期唯一且递增、价格及成交量有效、价格修订触发全量更新、收盘前过滤当日记录。48 项估值均使用各自最后一个收盘价，所有非空财务比率均由底层金额复算。免费数据的使用范围以各来源条款为准。
