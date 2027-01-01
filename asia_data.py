"""Daily HKEX/KRX observations used by the local reader.

Prices are in the native trading currency. Observations are dated in the
exchange's time zone. Yahoo Finance supplies the adjusted-close series.
When it reports a blank or zero-volume bar, NAVER Finance may provide the
actual observation. Never impute a return across missing days.
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import math
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time
from urllib.parse import urlparse
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import requests
from cash_events import distributions, merge_events

ROOT = Path(__file__).resolve().parent
HK = [x + ".HK" for x in (
    "0700 9988 3690 1810 1299 0005 0939 1398 3988 2318 0941 0883 "
    "0857 0386 1211 0016 0001 0002 0003 0066 0823 0027 2018 1928"
).split()]
KS = [x + ".KS" for x in (
    "005930 000660 005380 000270 035420 035720 051910 006400 068270 207940 105560 055550 "
    "086790 005490 012330 028260 017670 030200 003550 015760 033780 011200 000810 066570"
).split()]
SYMBOLS = KS + HK
BENCHMARKS = ["069500.KS", "2800.HK"]
QUOTES = SYMBOLS + BENCHMARKS
HKEX = "https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx"
KRX = "https://global.krx.co.kr/contents/GLB/01/0109/0109000000/guide_to_trading_in_the_korean_stock_market.pdf"
YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range={period}&interval=1d&events=div%2Csplits%2CcapitalGains"
NAVER = "https://api.stock.naver.com/chart/{part}/day?startDateTime={since}0000&endDateTime={until}2359"
DAILY = "https://m.stock.naver.com/api/stock/{code}/price?pageSize=20&page={page}"
# KRX's ex-rights date is absent from the primary vendor's split calendar.
EX_RIGHTS = {"207940.KS": {
    "2022-02-28": "https://kind.krx.co.kr/external/2022/02/25/000917/20220225002100/99301.htm"
}}
LOCAL = {".KS": dt.timezone(dt.timedelta(hours=9)), ".HK": dt.timezone(dt.timedelta(hours=8))}
UTC = dt.timezone.utc
CLOSE = {".KS": dt.time(16, 10), ".HK": dt.time(17, 0)}
X = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
SESSION = requests.Session()
PAUSED = set()


def load(path):
    return json.loads(path.read_bytes()) if path.exists() else {}


def atomic_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    blob = json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    with tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as f:
        tmp = Path(f.name)
        f.write(blob + "\n")
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def fetch(url):
    """Reuse public connections and stop retrying an unavailable provider."""
    host = urlparse(url).hostname
    if host in PAUSED:
        raise requests.ConnectionError("本轮暂停访问 " + host)
    for attempt in range(2):
        try:
            result = SESSION.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=(6, 15))
            if result.status_code in (403, 429):
                PAUSED.add(host)
            result.raise_for_status()
            return result.content
        except (requests.ConnectionError, requests.Timeout):
            if attempt:
                PAUSED.add(host)
                raise
            time.sleep(1)


def read_lots(blob):
    """Read HKEX price-currency board lots, including HK REITs.

    The exchange file's worksheet dimension may say 8 rows, while the
    underlying sheet contains thousands. Read rows, not that hint.
    """
    lots = {s: 1 for s in KS}
    by_code = {s[:4].zfill(5): s for s in HK}
    asof = None
    with ZipFile(io.BytesIO(blob)) as z:
        if sum(it.file_size for it in z.infolist()) > 80_000_000:
            raise ValueError("港交所文件大小异常")
        strings = []
        if "xl/sharedStrings.xml" in z.namelist():
            tree = ET.fromstring(z.read("xl/sharedStrings.xml"))
            strings = ["".join(r.itertext()) for r in tree]
        with z.open("xl/worksheets/sheet1.xml") as sheet:
            for _, node in ET.iterparse(sheet):
                if node.tag != X + "row":
                    continue
                values = {}
                for cell in node:
                    col = cell.get("r", "").rstrip("0123456789")
                    if col not in {"A", "E", "Q"}:
                        continue
                    v = cell.findtext(X + "v", "")
                    if cell.get("t") == "s":
                        v = strings[int(v)]
                    elif cell.get("t") == "inlineStr":
                        v = "".join(cell.itertext())
                    values[col] = v.strip()
                node.clear()
                key = values.get("A", "")
                if key.startswith("Updated as at "):
                    stamp = key.removeprefix("Updated as at ").strip()
                    asof = dt.datetime.strptime(stamp, "%d/%m/%Y").date().isoformat()
                if key == "Stock Code" and values.get("E") != "Board Lot":
                    raise ValueError("港交所文件列名变更")
                if not key.isdigit() or key.zfill(5) not in by_code or values.get("Q") != "HKD":
                    continue
                sym = by_code[key.zfill(5)]
                lot = int(values["E"].replace(",", ""))
                if not 0 < lot <= 100_000 or sym in lots:
                    raise ValueError("交易单位异常 " + sym)
                lots[sym] = lot
    if set(lots) != set(SYMBOLS) or not asof:
        raise ValueError("未能核对所有交易单位或生效日期")
    return lots, asof


def valid(x):
    return isinstance(x, (int, float)) and math.isfinite(x) and x > 0


def cutoff(symbol, now):
    """Wait for a normal close plus a publication delay, even on half days."""
    suffix = symbol[-3:]
    local = now.astimezone(LOCAL[suffix])
    return local.date() - dt.timedelta(days=int(local.time() < CLOSE[suffix]))


def foreign_urls(symbol, start, end):
    part = "domestic/item/" + symbol.split(".")[0] if symbol.endswith(".KS") else "foreign/item/" + symbol
    return NAVER.format(part=part, since=start.replace("-", ""), until=end.replace("-", ""))


def parse_quotes(payload, symbol, now):
    chart = json.loads(payload)["chart"]
    if chart.get("error") or not chart.get("result"):
        raise ValueError("无有效行情 " + symbol)
    result = chart["result"][0]
    meta = result["meta"]
    suffix = symbol[-3:]
    if (meta["symbol"] != symbol or meta["currency"] != ("KRW" if suffix == ".KS" else "HKD")
            or meta["exchangeName"] != ("KSC" if suffix == ".KS" else "HKG")):
        raise ValueError("代码、交易所或币种不一致")
    last = cutoff(symbol, now)
    quote = result["indicators"]["quote"][0]
    adj = result["indicators"]["adjclose"][0]["adjclose"]
    bars = {}
    for ts, price, adjusted, volume in zip(result["timestamp"], quote["close"], adj, quote["volume"], strict=True):
        day = dt.datetime.fromtimestamp(ts, tz=LOCAL[suffix]).date()
        if day <= last and day.weekday() < 5:
            bars[day.isoformat()] = (price, adjusted, volume)
    if not bars:
        raise ValueError("暂无已收盘数据")
    live = dt.datetime.fromtimestamp(meta["regularMarketTime"], tz=LOCAL[suffix]).date().isoformat()
    ev = {
        dt.datetime.fromtimestamp(e["date"], tz=LOCAL[suffix]).date().isoformat()
        for kind in ("dividends", "splits", "capitalGains") for e in result.get("events", {}).get(kind, {}).values()
    }
    meta["_cash"] = distributions(result, LOCAL[suffix], max(bars))
    return meta, bars, live, ev


def parse_naver(blob):
    result = {}
    for item in json.loads(blob):
        close = item.get("closePrice")
        vol = item.get("accumulatedTradingVolume")
        if valid(close) and valid(vol):
            day = dt.datetime.strptime(item["localDate"], "%Y%m%d").date()
            if day.weekday() < 5:
                result[day.isoformat()] = (close, vol)
    return result


def complete(bars, naver, meta, live, events):
    """Match market observations on the same calendar day, never interpolate.

    When vendor split bases differ, normalize only if nearby overlapping
    days agree. For a missing adjustment require adjacent factors to agree
    and no corporate action during the gap.
    """
    first, last = min(bars), max(bars)
    days = sorted(set(bars).union(d for d in naver if first <= d <= last))
    good = {d for d, values in bars.items() if all(valid(x) for x in values)}
    raw = {}
    repairs = {}
    for i, day in enumerate(days):
        price, adjusted, vol = bars.get(day, (None, None, None))
        if day in good:
            raw[day] = (price, adjusted, int(vol))
            continue
        if day == live and valid(meta.get("regularMarketPrice")) and valid(meta.get("regularMarketVolume")):
            # On HK half-days the last daily bar may have no volume and an
            # intraday price, even though the final quote is available.
            market = meta["regularMarketPrice"]
            if day in naver and abs(market / naver[day][0] - 1) > 0.0001:
                raise ValueError("收盘现价与第二来源不符 " + day)
            raw[day] = (market, market, int(meta["regularMarketVolume"]))
            repairs[day] = "close+naver" if day in naver else "close"
            continue
        if day not in naver or day in events:
            continue
        near = [d for d in days[max(i - 7, 0):i + 8] if d in good and d in naver]
        if len(near) < 4:
            continue
        scales = [bars[d][0] / naver[d][0] for d in near]
        scale = statistics.median(scales)
        if abs(scale - 1) < 0.0001:
            scale = 1.0
        if sum(abs(a / scale - 1) < 0.0006 for a in scales) < max(4, math.ceil(0.65 * len(scales))):
            continue
        if valid(price) and valid(adjusted):
            factor = adjusted / price
        else:
            prev = [d for d in near if d < day]
            nxt = [d for d in near if d > day]
            if not prev or not nxt:
                continue
            a, b = prev[-1], nxt[0]
            if any(a < e <= b for e in events):
                continue
            factor = bars[a][1] / bars[a][0]
            if abs((bars[b][1] / bars[b][0]) / factor - 1) > 0.00003:
                continue
        close = naver[day][0] * scale
        raw[day] = (close, close * factor, int(naver[day][1]))
        repairs[day] = "naver" if scale == 1 else "naver-scaled"
    return raw, repairs


def read_daily_tape(symbol, naver, bars, quotes, prior, today):
    """Recover unresolved gaps from unadjusted prints, not vendor chart prices.

    The endpoint is paginated relative to today. Preserve the original print
    and surrounding reference prices so later stock splits can be applied
    using the then-current Yahoo series without relying on stale page numbers.
    """
    tape = dict(prior.get("dailyTape", {}))
    if not symbol.endswith(".KS"):
        return tape
    dates = sorted(naver, reverse=True)
    first, last = min(bars), max(bars)
    pages = {}
    for index, day in enumerate(dates):
        if day in quotes or day in tape or not first < day < last:
            continue
        page = 1 + index // 20
        for p in (page, page + 1, page - 1):
            if p < 1:
                continue
            url = DAILY.format(code=symbol[:6], page=p)
            if p not in pages:
                if len(pages) >= 6:
                    break
                if pages:
                    time.sleep(0.8)
                pages[p] = {
                    row["localTradedAt"]: (float(row["closePrice"].replace(",", "")), row["accumulatedTradingVolume"])
                    for row in json.loads(fetch(url)) if valid(row.get("accumulatedTradingVolume"))
                }
            if day not in pages[p]:
                continue
            price, vol = pages[p][day]
            tape[day] = dict(price=price, volume=vol, url=url, checked=today,
                             references={d: px for d, (px, _) in pages[p].items() if d != day})
            break
    return tape


def apply_daily_tape(symbol, bars, quotes, repaired, events, tape):
    boundaries = events | set(EX_RIGHTS.get(symbol, {}))
    for day, item in tape.items():
        if day in quotes or not min(bars) <= day <= max(bars):
            continue
        ratios = []
        for d in sorted(item["references"], key=lambda d: abs((dt.date.fromisoformat(d) - dt.date.fromisoformat(day)).days)):
            if d not in bars or not all(valid(x) for x in bars[d]):
                continue
            if any(min(d, day) < e <= max(d, day) for e in boundaries):
                continue
            plain = item["references"][d]
            ratios.append((bars[d][0] / plain, bars[d][1] / plain))
            if len(ratios) == 4:
                break
        if len(ratios) < 2:
            continue
        close, adj = zip(*ratios)
        if any(max(r) / min(r) - 1 > 0.00003 for r in (close, adj)):
            continue
        price = item["price"]
        scale = statistics.median(close)
        quotes[day] = (price * scale, price * statistics.median(adj), round(item["volume"] / scale))
        repaired[day] = "naver-daily"


def needs_full(previous, bars, events):
    if not previous:
        return True
    old = {r[0]: r[1:] for r in previous["rows"]}
    recent = sorted(set(bars).intersection(old))
    if len(recent) < 5 or any(day > max(old) for day in events):
        return True
    pairs = [(bars[d], old[d]) for d in recent if all(valid(v) for v in bars[d])]
    if len(pairs) < 3:
        return True
    # Even a revision of an older dividend can change the complete series.
    return any(abs(a[0] / b[0] - 1) > 0.0001 or abs(a[1] / b[1] - 1) > 0.0001 for a, b in pairs)


def compile_record(symbol, now, meta, bars, live, events, naver, previous, lot_date, full, daily_tape=None):
    quotes, repaired = complete(bars, naver, meta, live, events)
    tape = previous.get("dailyTape", {}) if daily_tape is None else daily_tape
    if tape:
        apply_daily_tape(symbol, bars, quotes, repaired, events, tape)
    if not quotes:
        raise ValueError("缺少有效收盘记录")
    if previous and max(quotes) < previous["rows"][-1][0]:
        raise ValueError("日期早于缓存，已保留原记录")
    if not full:
        old = {day: (p, a, v) for day, p, a, v in previous["rows"]}
        if (repaired.get(live) == "close" and previous.get("repairs", {}).get(live) == "close+naver"
                and old.get(live) == quotes.get(live)):
            repaired[live] = "close+naver"
        older_repairs = {d: v for d, v in previous.get("repairs", {}).items() if d not in quotes}
        quotes = {**old, **quotes}
        repaired = {**older_repairs, **repaired}
    if len(quotes) < 1000 or len(quotes) < len(previous.get("rows", [])) * 0.96:
        raise ValueError("历史长度异常，已保留原记录")
    if len(quotes) < 0.95 * len(bars):
        raise ValueError("行情缺口大于 5%")
    rows = [[d, round(p, 6), round(a, 8), v] for d, (p, a, v) in sorted(quotes.items())]
    if any(not valid(p) or not valid(a) for d, p, a, _ in rows):
        raise ValueError("存在无效价格")
    if any(abs(b[2] / a[2] - 1) > 0.55 for a, b in zip(rows, rows[1:])):
        raise ValueError("单日涨跌幅异常，需复核拆股")
    sources = ["Yahoo Finance 复权收盘价含已记录的分红及拆股。"]
    n_naver = sum(k.startswith("naver") for k in repaired.values())
    n_scaled = sum(k == "naver-scaled" for k in repaired.values())
    if n_naver:
        extra = f"，其中 {n_scaled} 天已按相邻交易日的报价换算到同一口径" if n_scaled else ""
        sources.append(f"缺价或零成交量时，用 NAVER 同日记录补足 {n_naver} 天{extra}。")
    if "naver-daily" in repaired.values():
        sources.append("遇到分红或股本变化，另核对原始成交价和同一股本口径下的复权比例。")
    if repaired.get(rows[-1][0], "").startswith("close"):
        verified = "，已与 NAVER 核对" if repaired[rows[-1][0]] == "close+naver" else ""
        sources.append(f"最近交易日采用收盘后确认的行情{verified}。")
    if symbol.endswith(".KS") and n_naver:
        sources.append("补充行情可能包含盘后交易。")
    if symbol == "207940.KS" and rows[0][0] < "2025-10-30" < rows[-1][0]:
        sources.append("公司分拆期间停牌，2025 年 10 月 30 日至 11 月 21 日没有交易记录。")
    if symbol in BENCHMARKS:
        sources.append("此基金仅作市场比较，回报包含基金本身的成本和跟踪偏差。")
    name = meta.get("longName") or meta.get("shortName")
    return {
        "symbol": symbol,
        "currency": meta["currency"],
        "name": name or symbol,
        "exchange": "KRX" if symbol.endswith(".KS") else "HKEX",
        "source": "Yahoo Finance" + (" · NAVER" if n_naver or "close+naver" in repaired.values() else ""),
        "url": f"https://finance.yahoo.com/quote/{symbol}/history/",
        "api": YAHOO.format(symbol=symbol, period="10y"),
        "secondaryUrl": foreign_urls(symbol, rows[0][0], rows[-1][0]),
        "lotUrl": None if symbol in BENCHMARKS else KRX if symbol in KS else HKEX,
        "lotAsOf": lot_date if symbol in HK else None,
        "adjustment": "total",
        "note": "".join(sources),
        "repairs": repaired,
        **({"dailyTape": tape, "exRightsSources": EX_RIGHTS.get(symbol, {})} if tape else {}),
        "cashEvents": merge_events([] if full else previous.get("cashEvents", []), meta.get("_cash", []), min(bars)),
        "rows": rows,
        "retrievedAt": now.astimezone(UTC).isoformat(timespec="seconds"),
        "fullRefresh": now.date().isoformat() if full else previous["fullRefresh"],
    }


def update_symbol(symbol, store, now, lot_date, force_full=False):
    path = store / "raw" / (symbol + ".json")
    prior = load(path)
    full = force_full or not prior or not prior.get("fullRefresh") or "cashEvents" not in prior
    if not full:
        full = (now.date() - dt.date.fromisoformat(prior["fullRefresh"])).days >= 30
    def quote(period):
        data = fetch(YAHOO.format(symbol=symbol, period=period))
        return parse_quotes(data, symbol, now)
    meta, bars, live, events = quote("10y" if full else "3mo")
    if not full and needs_full(prior, bars, events):
        full = True
        meta, bars, live, events = quote("10y")
    naver = {}
    if full or any(not all(valid(x) for x in vals) for vals in bars.values()):
        try:
            naver = parse_naver(fetch(foreign_urls(symbol, min(bars), max(bars))))
        except (ValueError, KeyError, requests.RequestException) as ex:
            if full and prior.get("repairs"):
                raise ValueError("补充行情暂缺，已保留原记录") from ex
            print(f"{symbol} 补充行情暂缺 {type(ex).__name__}", file=sys.stderr)
    tape = None
    if full and naver and symbol.endswith(".KS"):
        current, _ = complete(bars, naver, meta, live, events)
        try:
            tape = read_daily_tape(symbol, naver, bars, current, prior, now.date().isoformat())
        except (ValueError, KeyError, TypeError, requests.RequestException) as exc:
            print(f"{symbol} 原始成交数据暂缺 {type(exc).__name__}", file=sys.stderr)
    new = compile_record(symbol, now, meta, bars, live, events, naver, prior, lot_date, full, tape)
    atomic_json(path, new)
    return new["rows"][-1][0]


def main():
    p = argparse.ArgumentParser(description="更新港股和韩股历史行情、复权数据和每手股数。")
    p.add_argument("--store", type=Path, default=ROOT / "store")
    p.add_argument("--full", action="store_true", help="从来源重新下载最近十年历史")
    p.add_argument("symbols", nargs="*", help="只更新清单中的指定行情代码")
    args = p.parse_args()
    if any(s not in QUOTES for s in args.symbols):
        p.error("仅可指定清单中的港股及韩股")
    store, now = args.store, dt.datetime.now(UTC)
    lot_path = store / "asia_lots.json"
    try:
        lots, lot_date = read_lots(fetch(HKEX))
        atomic_json(lot_path, lots)
    except Exception as exc:
        if set(load(lot_path)) != set(SYMBOLS):
            raise
        lot_date = next((r["lotAsOf"] for s in HK if (r := load(store / "raw" / (s + ".json"))).get("lotAsOf")), None)
        print(f"交易单位沿用上次记录 {lot_date}，本次未更新 {type(exc).__name__}", file=sys.stderr)
    symbols = args.symbols or QUOTES
    ok = []
    for i, symbol in enumerate(symbols):
        if i:
            time.sleep(0.85)
        try:
            last = update_symbol(symbol, store, now, lot_date, args.full)
            ok.append(symbol)
            print(f"{symbol} {last}", flush=True)
        except Exception as exc:
            print(f"{symbol} 未更新，保留已有历史 {str(exc)[:220]}", file=sys.stderr, flush=True)
            if urlparse(YAHOO).hostname in PAUSED:
                print("主要行情源暂不可用，暂停本轮", file=sys.stderr)
                break
    print(f"港韩更新完成 {len(ok)}/{len(symbols)}")
    return int(len(ok) != len(symbols))


if __name__ == "__main__":
    raise SystemExit(main())
