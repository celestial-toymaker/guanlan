"""Latest actual annual accounts and local-currency book values for HK and KR.

Values in financial statements are single units of statementCurrency. Book
value is always in the price currency. Ratios except P/B are percentages.
Publication dates stay null where the feed only gives an accounting period.
"""
from __future__ import annotations

import argparse
import calendar
import csv
import datetime as dt
from html.parser import HTMLParser
import io
import json
import math
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlparse

import requests

from asia_data import ROOT, SYMBOLS, UTC, atomic_json, load, valid

FINS = {"0005.HK", "0939.HK", "1398.HK", "3988.HK", "1299.HK", "2318.HK",
        "105560.KS", "055550.KS", "086790.KS", "000810.KS"}
NAVER_KR = "https://m.stock.naver.com/api/stock/{}/"
STOCKA = "https://stockanalysis.com/quote/krx/{}/financials/balance-sheet/"
EAST = "https://datacenter-web.eastmoney.com/api/data/v1/get"
ECB = ("https://data-api.ecb.europa.eu/service/data/EXR/D.USD+HKD+CNY.EUR.SP00.A"
       "?startPeriod={}&endPeriod={}&format=csvdata")
HSBC = ("https://www.hsbc.com/-/files/hsbc/investors/hsbc-results/2026/3q/pdfs/"
        "hsbc-holdings-plc/261027-3q-2026-earnings-release-6-k.pdf#page=43")
LINK = ("https://www.linkreit.com/-/media/linkreit/investor-relations/financial-reports-and-presentations/"
        "financial-report/2026/fy2526-annual-report_governance-disclosures-and-financial-statements_b2_en.pdf"
        "?hash=1526F2F567F1DACA81E177AA69545FD5&rev=6d28d1c56614433fb185c3b1210fce86#page=117")
LINK_BOOK = ("https://www.linkreit.com/-/media/linkreit/investor-relations/regulatory-disclosure/"
             "announcements-and-circulars/2026/e_20261112_interim-results-announcement.pdf"
             "?hash=C4E96CA0FE4B45DA6C44BE869CAA4E30&rev=fb6f77602098438992a6d11abf0b2e0c#page=25")
LINK_NV = "https://api.stock.naver.com/stock/0823.HK/basic"
MILLION = 1_000_000
HUNDRED_MILLION = 100_000_000
date = dt.date.fromisoformat


class PublicData:
    def __init__(self):
        self.session = requests.Session()
        self.next_get = {}
        self.blocked = set()
        self.fx = {}

    def get(self, url):
        host = urlparse(url).hostname
        if host in self.blocked:
            raise ValueError("本轮暂停访问 " + host)
        time.sleep(max(0, self.next_get.get(host, 0) - time.monotonic()))
        self.next_get[host] = time.monotonic() + (2.1 if host == "stockanalysis.com" else 1)
        try:
            res = self.session.get(url, timeout=(6, 20))
            if res.status_code in (403, 429):
                self.blocked.add(host)
            res.raise_for_status()
            return res.content
        except requests.ConnectionError:
            self.blocked.add(host)
            raise

    def rates(self, day):
        if day not in self.fx:
            start = date(day) - dt.timedelta(days=7)
            url = ECB.format(start.isoformat(), day)
            rows = csv.DictReader(io.StringIO(self.get(url).decode("utf-8-sig")))
            rates = {}
            for row in rows:
                stamp, ccy = row["TIME_PERIOD"], row["CURRENCY"]
                if (start.isoformat() <= stamp <= day and row["CURRENCY_DENOM"] == "EUR"
                        and row["OBS_VALUE"] and row["UNIT_MULT"] == "0"):
                    rates.setdefault(stamp, {})[ccy] = float(row["OBS_VALUE"])
            stamp = max(d for d, r in rates.items() if all(valid(r.get(c)) for c in ("USD", "HKD", "CNY")))
            self.fx[day] = stamp, rates[stamp], url
        return self.fx[day]


def annual(s, end, prior, ccy, assets, previous, equity, prior_eq, op, net, source, balance, note):
    if not (340 <= (date(end) - date(prior)).days <= 390):
        raise ValueError("两期年报间隔异常")
    if not all(valid(v) for v in (assets, previous)):
        raise ValueError("资产合计缺失")
    avg = (equity + prior_eq) / 2 if valid(equity) and valid(prior_eq) else None
    if s in FINS:
        op = None
        note += "银行和保险公司的经营利润口径不同，只比较净利润。"
    return dict(cik=None, period=end, priorPeriod=prior, filing=None,
                source=source, incomeSource=source if net is not None else None,
                balanceSource=balance, statementCurrency=ccy, assets=assets, priorAssets=previous,
                equity=equity, priorEquity=prior_eq, avgEquity=avg,
                operatingIncome=op, netIncome=net,
                profitability=op / avg * 100 if avg and op is not None else None,
                roe=net / avg * 100 if avg and net is not None else None,
                growth=(assets / previous - 1) * 100, annualNote=note)


def east_url(s, kind, annual_only=False):
    flt = f'(SECUCODE="0{s}")'
    if annual_only:
        flt += '(DATE_TYPE_CODE="001")'
    params = dict(reportName="RPT_HKF10_FN_" + kind, columns="ALL", filter=flt,
                  pageNumber=1, pageSize=6 if kind == "MAININDICATOR" else 320,
                  sortColumns="REPORT_DATE", sortTypes=-1, source="F10", client="PC")
    return requests.Request("GET", EAST, params=params).prepare().url


def east_data(src, s, url):
    records = json.loads(src.get(url))["result"]["data"]
    if not records or any(r["SECUCODE"] != "0" + s for r in records):
        raise ValueError("报表代码不符")
    return records


def east_period(data, day):
    records = [r for r in data if r["REPORT_DATE"][:10] == day]
    ccy, = {r["CURRENCY_CODE"] for r in records}
    if ccy not in {"CNY", "HKD", "USD"}:
        raise ValueError("未识别的报表币种")
    items = {}
    for r in records:
        key = r["ITEM_NAME"]
        if key in items and items[key] != r["AMOUNT"]:
            raise ValueError("同一项目有多个值")
        items[key] = r["AMOUNT"]
    return ccy, items


def parent_equity(items):
    return items.get("股东权益", items.get("归属于母公司股东权益"))


def hk_annual(src, s):
    if s == "0823.HK":
        # Link REIT's unitholder capital isn't ordinary company equity.
        return annual(s, "2026-03-31", "2025-03-31", "HKD",
                      219781 * MILLION, 229177 * MILLION, 150096 * MILLION, 163470 * MILLION,
                      None, None, LINK, LINK, "领展以基金单位计价。资产数据取自 2025/26 年报，基金持有人的净资产单列，不计算企业盈利比率。")
    bs, inc = east_url(s, "BALANCE", True), east_url(s, "INCOME", True)
    b, i = east_data(src, s, bs), east_data(src, s, inc)
    if any(r["DATE_TYPE_CODE"] != "001" for r in b + i):
        raise ValueError("年报中混有其他报告期")
    end, prior = sorted({r["REPORT_DATE"][:10] for r in b}, reverse=True)[:2]
    if i[0]["REPORT_DATE"][:10] != end or not 340 <= (date(end) - date(i[0]["START_DATE"][:10])).days <= 390:
        raise ValueError("利润表时间不符")
    ccy, current = east_period(b, end)
    prev_ccy, old = east_period(b, prior)
    net_ccy, income = east_period(i, end)
    if not ccy == net_ccy == prev_ccy:
        raise ValueError("年报币种不同")
    return annual(s, end, prior, ccy, current["总资产"], old["总资产"], parent_equity(current),
                  parent_equity(old), income.get("经营溢利"), income.get("股东应占溢利"),
                  inc, bs, "东方财富按年报原币列示，净利润取归属股东的部分。")


class StatementTable(HTMLParser):
    """Parse the visible annual columns of the public balance sheet."""
    def __init__(self):
        super().__init__()
        self.rows, self.row, self.cell = [], None, None
        self.krw = False

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        elif tag in ("th", "td") and self.row is not None:
            self.cell = []

    def handle_data(self, text):
        if text.strip().startswith("Financials in millions KRW."):
            self.krw = True
        if self.cell is not None and text.strip():
            self.cell.append(text.strip())

    def handle_endtag(self, tag):
        if tag in ("th", "td") and self.cell is not None:
            self.row.append(self.cell)
            self.cell = None
        if tag == "tr" and self.row:
            self.rows.append(self.row)
            self.row = None


def parse_number(value):
    if value in ("", None, "-", "N/A"):
        return None
    n = float(value.replace(",", "").replace("원", "").strip())
    if not math.isfinite(n):
        raise ValueError("数字无效")
    return int(n) if n.is_integer() else n


def kr_annual(src, s):
    code = s[:6]
    income, balance = NAVER_KR.format(code) + "finance/annual", STOCKA.format(code)
    d = json.loads(src.get(income))["financeInfo"]
    if d["itemCode"] != code:
        raise ValueError("韩股报表代码不符")
    # Do not use Naver's estimate columns, even for an ended year.
    key = max(t["key"] for t in d["trTitleList"] if t["isConsensus"] == "N")
    if not re.fullmatch(r"\d{4}12", key):
        raise ValueError("未识别的年报月份")
    year = int(key[:4])
    amounts = {r["title"]: parse_number(r["columns"].get(key, {}).get("value")) for r in d["rowList"]}
    parser = StatementTable()
    parser.feed(src.get(balance).decode("utf-8"))
    if not parser.krw:
        raise ValueError("韩股资产负债表计量单位改变")
    table = {r[0][0]: r for r in parser.rows if r and r[0]}
    header = [c[0] for c in table["Fiscal Year"]]
    stats = []
    for yr in (year, year - 1):
        index = header.index(f"FY {yr}")
        if f"Dec 31, {yr}" not in table["Period Ending"][index]:
            raise ValueError("韩股资产负债表报告期不符")
        def val(field):
            return parse_number(table[field][index][0]) * MILLION
        minority = val("Minority Interest") if "Minority Interest" in table else None
        if minority is None:
            # Standalone statements need an independent consistency check.
            column = str(yr) + "12"
            values = {r["title"]: parse_number(r["columns"].get(column, {}).get("value")) for r in d["rowList"]}
            if (values.get("비지배주주순이익") not in (0, None)
                    or values.get("지배주주순이익") is None or values["당기순이익"] != values["지배주주순이익"]):
                raise ValueError("缺少少数股东权益")
            minority = 0
        stats.append((val("Total Assets"), val("Shareholders' Equity") - minority))
    op, net = amounts["영업이익"], amounts["지배주주순이익"]
    item = annual(s, f"{year}-12-31", f"{year-1}-12-31", "KRW", stats[0][0], stats[1][0],
                  stats[0][1], stats[1][1], op * HUNDRED_MILLION if op is not None else None,
                  net * HUNDRED_MILLION if net is not None else None, income, balance,
                  "NAVER 年报利润以亿韩元公布，Stock Analysis 的资产负债表以百万韩元公布。已换成韩元并扣除少数股东权益。")
    if item["roe"] is not None and amounts.get("ROE") is not None and abs(item["roe"] - amounts["ROE"]) > 0.1:
        raise ValueError("净资产收益率与第二来源不符")
    if s == "207940.KS" and year == 2025:
        item["annualNote"] += "2025 年发生公司分拆，两年合并范围不同，资产变动包含分拆的影响。"
        item["eventSource"] = "https://kind.krx.co.kr/external/2025/10/23/000198/20251023000595/68054.htm"
    return item


def naver_book(src, s):
    is_kr = s.endswith(".KS")
    url = NAVER_KR.format(s[:6]) + "integration" if is_kr else LINK_NV
    obj = json.loads(src.get(url))
    if obj.get("reutersCode") != (s[:6] if is_kr else s):
        raise ValueError("每股净资产代码不符")
    infos = obj["totalInfos" if is_kr else "stockItemTotalInfos"]
    bps = next(r for r in infos if r["code"] == "bps")
    year, month = map(int, (bps.get("valueDesc") or bps["keyDesc"]).strip(".").split("."))
    end = dt.date(year, month, calendar.monthrange(year, month)[1]).isoformat()
    value = parse_number(bps["value"])
    note = "每股净资产取自 NAVER，报告期按公布月份的最后一天记录。"
    if s == "0823.HK" and end == "2026-09-30":
        if value != 56.99:
            raise ValueError("每单位净资产与中期报告不符")
        url, note = LINK_BOOK, "每单位净资产来自领展中期报告。"
    return dict(bookDate=end, bookSource=url, shareSource=None, shareDate=None,
                nativeBookPerShare=value, nativeBookCurrency="KRW" if is_kr else "HKD", bookNote=note)


def hk_book(src, s, day, close):
    bs = east_url(s, "BALANCE")
    data = east_data(src, s, bs)
    end = data[0]["REPORT_DATE"][:10]
    ccy, items = east_period(data, end)
    if s == "0005.HK" and end == "2026-09-30":
        # Other equity securities are bundled in the generic bank data.
        return dict(bookDate=end, bookSource=HSBC, shareSource=HSBC, shareDate=end,
                    nativeBookPerShare=10.14, nativeBookCurrency="USD",
                    bookNote="采用汇丰三季度报告第 42 页的普通股每股净资产。")
    if s == "0005.HK" and not any(k in items for k in ("优先股", "永久资本证券", "其他权益工具")):
        raise ValueError("汇丰普通股净资产须核对新报告")
    source = east_url(s, "MAININDICATOR")
    issued = east_data(src, s, source)[0]
    shares = issued["ISSUED_COMMON_SHARES"]
    if (issued["REPORT_DATE"][:10] != end or not valid(shares)
            or not valid(issued["TOTAL_MARKET_CAP"]) or abs(issued["TOTAL_MARKET_CAP"] / shares / close - 1) > 0.0002):
        raise ValueError("股本来源和本地收盘价日期或金额不符")
    deduction = sum(items.get(k) or 0 for k in ("优先股", "永久资本证券", "其他权益工具"))
    ordinary = parent_equity(items) - deduction
    note = "每股净资产按最新报表和收盘时全部已发行普通股估算。"
    if deduction:
        note += "已扣除单列的优先股、永续资本或其他权益工具。"
    return dict(bookDate=end, bookSource=bs, shareSource=source, shareDate=day, shares=shares,
                bookEquity=ordinary, nativeBookPerShare=ordinary / shares,
                nativeBookCurrency=ccy, bookNote=note)


def update(src, quote, previous, stamp, full=False):
    s = quote["symbol"]
    day, close = quote["rows"][-1][:2]
    today = stamp[:10]
    if not full and previous.get("retrievedAt", "")[:10] == today and previous.get("pbDate") == day and previous.get("pbPrice") == close:
        return previous
    old = previous.get("annualRetrievedAt", "")[:10]
    record = dict(previous)
    if full or not old or (date(today) - date(old)).days >= 7:
        accounts = kr_annual(src, s) if s.endswith(".KS") else hk_annual(src, s)
        if accounts["period"] > today or accounts["period"] < previous.get("period", ""):
            raise ValueError("年报日期异常")
        record.update(accounts, annualRetrievedAt=stamp)
    if s.endswith(".KS") or s == "0823.HK":
        book = naver_book(src, s)
    else:
        book = hk_book(src, s, day, close)
    if book["bookDate"] > today or book["bookDate"] < previous.get("bookDate", ""):
        raise ValueError("每股净资产日期异常")
    ccy = quote["currency"]
    rate, fxday, url = 1, None, None
    if ccy != book["nativeBookCurrency"]:
        fxday, rates, url = src.rates(day)
        rate = rates[ccy] / rates[book["nativeBookCurrency"]]
        book["bookNote"] += "已按欧洲央行参考汇率换成港币。"
    bps = book["nativeBookPerShare"] * rate
    if not valid(bps) or not valid(close):
        raise ValueError("缺少有效股价或每股净资产")
    record.update(book, symbol=s, company=quote["name"], bookCurrency=ccy,
                  bookPerShare=bps, pb=close / bps, pbDate=day, pbPrice=close, fxSource=url,
                  fxRate=rate, fxDate=fxday, retrievedAt=stamp, note=record["annualNote"] + book["bookNote"])
    return record


def main():
    parser = argparse.ArgumentParser(description="更新港韩个股的年报、每股净资产及市净率。")
    parser.add_argument("--store", type=Path, default=ROOT / "store")
    parser.add_argument("--full", action="store_true", help="忽略本地刷新间隔")
    parser.add_argument("symbols", nargs="*")
    args = parser.parse_args()
    symbols = args.symbols or SYMBOLS
    if not set(symbols).issubset(SYMBOLS):
        parser.error("只支持清单内的港股和韩股")
    dest = args.store / "asia_facts.json"
    data = load(dest)
    src = PublicData()
    stamp = dt.datetime.now(UTC).isoformat(timespec="seconds")
    errors = []
    for s in symbols:
        try:
            quote = load(args.store / "raw" / (s + ".json"))
            if quote.get("symbol") != s:
                raise ValueError("缺少同代码收盘记录")
            d = update(src, quote, data.get(s, {}), stamp, args.full)
            if d != data.get(s):
                data[s] = d
                atomic_json(dest, data)
            print(s, d["period"], d["bookDate"], d["pbDate"], f'{d["pb"]:.3f}', flush=True)
        except Exception as exc:
            errors.append(s)
            print(s, "财务数据未更新，保留上次结果", str(exc)[:160], file=sys.stderr, flush=True)
    print(f"港韩财务更新完成 {len(symbols) - len(errors)}/{len(symbols)}")
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
