"""Local daily close snapshots. No API keys, user data, or trading endpoints."""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import os
import platform
import re
import sys
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "store" / "raw"
START = date(2014, 1, 1)
UTC = timezone.utc
DAY = timedelta(days=1)
CURRENCIES = ("KRW", "HKD", "CNY", "EUR", "JPY")
RESIDENCE_FX = ("GBP", "CAD", "AUD", "SGD")
COINS = {"BTC": "Bitcoin", "ETH": "Ethereum", "SOL": "Solana", "XRP": "XRP",
         "ADA": "Cardano", "LTC": "Litecoin", "BCH": "Bitcoin Cash",
         "LINK": "Chainlink", "DOGE": "Dogecoin", "XLM": "Stellar"}
ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip"
HKMA = "https://api.hkma.gov.hk/public/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity"
HKMA_HIST = "https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/er-ir/hk-interbank-ir-daily"
BOK = "https://www.bok.or.kr/portal/singl/baseRate/list.do?dataSeCd=01&menuNo=200643"
BOJ = "https://www.stat-search.boj.or.jp/api/v1/getDataCode"
EAST = "https://datacenter-web.eastmoney.com/api/data/v1/get"
BITSTAMP = "https://www.bitstamp.net/api/v2"
COINBASE = "https://api.exchange.coinbase.com/products"
ALL = [c + "-USD" for c in COINS] + ["USD" + c for c in CURRENCIES] + ["RATE_" + c for c in ("USD", *CURRENCIES)]
LOCAL = threading.local()


def fetch(url, **params):
    # Reuse each worker's TLS connections across dated pages.
    if not hasattr(LOCAL, "client"):
        LOCAL.client = requests.Session()
    started = time.monotonic()
    for attempt in range(3):
        try:
            result = LOCAL.client.get(url, params=params, timeout=(6, 18))
            if result.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                wait = result.headers.get("Retry-After", "")
                if not wait.isdigit() or int(wait) <= 12:
                    time.sleep(max(1 + attempt * 2, int(wait) if wait.isdigit() else 0))
                    continue
            result.raise_for_status()
            return result
        except (requests.Timeout, requests.ConnectionError):
            # System DNS timeouts can exceed the HTTP connect timeout.
            if attempt == 2 or time.monotonic() - started > 20:
                raise
            time.sleep(1 + 2 * attempt)


def existing(symbol):
    path = RAW / f"{symbol}.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def validate_history(symbol, points, end):
    """Validate the local file the same way as a newly fetched series."""
    rate = symbol.startswith("RATE_")
    coin = symbol.endswith("-USD")
    previous = None
    recent = 0
    if len(points) < 1000:
        raise ValueError(f"{symbol}: truncated time series")
    for key, price, adjusted, volume in points:
        d = date.fromisoformat(key)
        if (previous and d <= previous) or d > end or d < START:
            raise ValueError(f"{symbol}: invalid date on {d}")
        if adjusted != price or not math.isfinite(price) or (not rate and price <= 0) or (rate and abs(price) >= 100):
            raise ValueError(f"{symbol}: invalid value on {d}")
        if coin and (volume is None or not math.isfinite(volume) or volume <= 0):
            raise ValueError(f"{symbol}: invalid volume on {d}")
        if not coin and volume is not None:
            raise ValueError(f"{symbol}: unexpected volume on {d}")
        if d > end - 1095 * DAY:
            recent += 1
            if coin and previous and d - previous > DAY:
                raise ValueError(f"{symbol}: missing daily spot price before {d}")
        previous = d
    if recent < (1095 if coin else 670) or (end - previous).days > (0 if coin else 14):
        raise ValueError(f"{symbol}: stale or sparse observations")


def check_files(end):
    """Offline check with a separate double-precision reduction on Apple Silicon."""
    accelerator = None
    if sys.platform == "darwin" and platform.machine() == "arm64":
        import ctypes as ct
        accelerator = ct.CDLL("/System/Library/Frameworks/Accelerate.framework/Accelerate").vDSP_meanvD
        accelerator.argtypes = (ct.POINTER(ct.c_double), ct.c_long, ct.POINTER(ct.c_double), ct.c_ulong)
        accelerator.restype = None
    total = 0
    fx_dates = None
    for symbol in ALL:
        item = existing(symbol)
        if item.get("symbol") != symbol or not item.get("url", "").startswith("https://"):
            raise ValueError(f"{symbol}: missing or malformed source")
        rows = item["rows"]
        validate_history(symbol, rows, end)
        if symbol.startswith("USD"):
            dates = [r[0] for r in rows]
            if fx_dates is not None and dates != fx_dates:
                raise ValueError(f"{symbol}: unmatched fixing dates")
            fx_dates = dates
        if symbol.endswith("-USD") and not (item.get("lot", 0) > 0 and item.get("minUSD", 0) > 0):
            raise ValueError(f"{symbol}: order sizing unavailable")
        if accelerator:
            prices = [point[1] for point in rows]
            buf = (ct.c_double * len(prices))(*prices)
            mean = ct.c_double()
            accelerator(buf, 1, ct.byref(mean), len(prices))
            if not math.isclose(mean.value, math.fsum(prices) / len(prices), rel_tol=1e-10, abs_tol=1e-12):
                raise ArithmeticError(f"{symbol}: Accelerate check failed")
        total += len(rows)
        print(f"{symbol}: {len(rows)} rows {rows[0][0]}..{rows[-1][0]}")
    backend = "Apple Accelerate + Python" if accelerator else "Python"
    print(f"OK: {len(ALL)} series, {total} rows · {backend}")


def save(symbol, currency, name, exchange, source, url, values, end, **meta):
    points = [[d.isoformat(), price, price, volume] for d, (price, volume) in sorted(values.items())
              if START <= d <= end]
    validate_history(symbol, points, end)
    old = existing(symbol).get("rows", [])
    if old and (points[-1][0] < old[-1][0] or len(points) < len(old) * .99):
        raise ValueError(f"{symbol}: regression in date or history length")
    snapshot = dict(symbol=symbol, currency=currency, name=name, exchange=exchange,
                    source=source, url=url, adjustment="total", rows=points,
                    fetched=datetime.now(UTC).isoformat(timespec="seconds"), **meta)
    target = RAW / f"{symbol}.json"
    tmp = target.with_suffix(f".{os.getpid()}.tmp")
    try:
        tmp.write_text(json.dumps(snapshot, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
                       encoding="utf-8")
        tmp.replace(target)
    finally:
        tmp.unlink(missing_ok=True)
    print(f"{symbol}: {len(points)} rows {points[0][0]}..{points[-1][0]}  {points[-1][1]}", flush=True)


def fx(end):
    # ECB quotes foreign-currency units per EUR. Divide rates with matched
    # fixing dates before rounding to units per USD.
    payload = fetch(ECB).content
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        if archive.getinfo("eurofxref-hist.csv").file_size > 20_000_000:
            raise ValueError("unexpected ECB archive size")
        content = archive.read("eurofxref-hist.csv").decode("utf-8-sig")
    out = {c: {} for c in CURRENCIES + RESIDENCE_FX}
    for record in csv.DictReader(io.StringIO(content)):
        d = date.fromisoformat(record["Date"])
        if not START <= d <= end:
            continue
        if any(record[c] in ("", "N/A", None) for c in ("USD", "KRW", "HKD", "JPY", "CNY")):
            continue
        for c in out:
            if c in RESIDENCE_FX and record.get(c) in ("", "N/A", None):
                continue
            quote = 1.0 if c == "EUR" else float(record[c])
            out[c][d] = (round(quote / float(record["USD"]), 10), None)
    for c in out:
        if c in RESIDENCE_FX and not out[c]:
            continue
        save("USD" + c, c, f"US dollar in {c}", "ECB", "ECB", ECB, out[c], end,
             reference="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html")


def twd(end):
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXTAUS"
    raw = fetch(url).content.decode("utf-8-sig")
    values = {date.fromisoformat(v["observation_date"]): (float(v["DEXTAUS"]), None)
              for v in csv.DictReader(io.StringIO(raw)) if v["DEXTAUS"] not in ("", ".", "NA")}
    save("USDTWD", "TWD", "US dollar in TWD", "FRED", "Federal Reserve · H.10", url, values, end,
         reference="https://fred.stlouisfed.org/series/DEXTAUS")


def fred(end, c, series, title):
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}"
    raw = fetch(url).content.decode("utf-8-sig")
    values = {date.fromisoformat(v["observation_date"]): (float(v[series]), None)
              for v in csv.DictReader(io.StringIO(raw)) if v[series] not in ("", ".", "NA")}
    save("RATE_" + c, c, title, "FRED", f"FRED · {series}", url, values, end,
         reference=f"https://fred.stlouisfed.org/series/{series}")


def bok(end):
    # The Bank of Korea publishes effective dates only. This is a step
    # function, not a new market quote on a weekend or holiday.
    html = fetch(BOK).content.decode("utf-8")
    listed = {}
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", html, re.I | re.S):
        fields = [cell.strip() for cell in re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.I | re.S)]
        if len(fields) != 3 or not fields[0].isdigit():
            continue
        parts = re.fullmatch(r"(\d{1,2})월\s*(\d{1,2})일", fields[1])
        if parts:
            d = date(int(fields[0]), int(parts[1]), int(parts[2]))
            listed[d] = float(fields[2])
    if len(listed) < 40 or min(listed) > START:
        raise ValueError("bank rate history table unavailable")
    prior = existing("RATE_KRW")
    history = [[d.isoformat(), v] for d, v in sorted(listed.items()) if d <= end]
    if prior.get("changes") and history[-1][0] < prior["changes"][-1][0]:
        raise ValueError("bank rate change table is older than local copy")
    rate = listed[max(d for d in listed if d <= START)]
    values = {}
    for i in range((end - START).days + 1):
        d = START + DAY * i
        rate = listed.get(d, rate)
        values[d] = (rate, None)
    save("RATE_KRW", "KRW", "Bank of Korea base rate in effect", "BOK", "BOK", BOK,
         values, end, changes=history, observation="effective daily rate", lastChange=history[-1][0])


def boj(end):
    response = fetch(BOJ, format="json", lang="en", db="FM01", startDate=START.strftime("%Y%m"),
                     endDate=end.strftime("%Y%m"), code="STRDCLUCON")
    data = response.json()
    item = data["RESULTSET"][0]
    if data.get("NEXTPOSITION") or item["SERIES_CODE"] != "STRDCLUCON":
        raise ValueError("unexpected BOJ series")
    observations = item["VALUES"]
    values = {datetime.strptime(str(key), "%Y%m%d").date(): (float(v), None)
              for key, v in zip(observations["SURVEY_DATES"], observations["VALUES"], strict=True)
              if v is not None}
    save("RATE_JPY", "JPY", item["NAME_OF_TIME_SERIES"], "BOJ", "BOJ · FM01", response.url, values, end,
         reference="https://www.stat-search.boj.or.jp/ssi/mtshtml/fm01_d_1_en.html")


def hkma(end):
    # The monthly bulletin provides the reviewed daily fixings. The live
    # daily release can include transcription errors in older observations.
    values = {}
    for offset in range(0, 12000, 1000):
        page = fetch(HKMA_HIST, segment="hibor.fixing", pagesize=1000,
                     offset=offset, sortby="end_of_day", sortorder="desc")
        if not offset:
            historical_url = page.url
        rows = page.json()["result"]["records"]
        for v in rows:
            if v["ir_1m"] is not None:
                values[date.fromisoformat(v["end_of_day"])] = (float(v["ir_1m"]), None)
        if len(rows) < 1000 or min(values) <= START:
            break
    final_day = max(values)
    latest = fetch(HKMA, pagesize=120, offset=0, sortby="end_of_date", sortorder="desc")
    current = latest.json()["result"]["records"]
    if not any(date.fromisoformat(v["end_of_date"]) <= final_day for v in current):
        raise ValueError("HKMA publication gap")
    for v in current:
        d = date.fromisoformat(v["end_of_date"])
        if d > final_day and v["hibor_fixing_1m"] is not None:
            values[d] = (float(v["hibor_fixing_1m"]), None)
    save("RATE_HKD", "HKD", "Hong Kong one-month HIBOR fixing", "HKMA", "HKMA · HIBOR 1M",
         latest.url, values, end, historicalURL=historical_url, historicalThrough=final_day.isoformat(),
         reference="https://apidocs.hkma.gov.hk/documentation/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity/")


def shibor(end):
    values = {}
    for number in range(1, 30):
        page = fetch(EAST, reportName="RPT_IMP_INTRESTRATEN", columns="ALL",
                     filter='(RATE_ITEM="EMM00166256")', pageNumber=number, pageSize=500,
                     sortColumns="REPORT_DATE", sortTypes=-1, source="WEB", client="WEB")
        if number == 1:
            url = page.url
        data = page.json()["result"]
        for v in data["data"]:
            if (v["MARKET_CODE"], v["CURRENCY_CODE"], v["INDICATOR_ID"]) != ("001", "CNY", "203"):
                raise ValueError("unexpected SHIBOR instrument")
            if v["IR_RATE"] is not None:
                values[date.fromisoformat(v["REPORT_DATE"][:10])] = (float(v["IR_RATE"]), None)
        if data["pages"] <= number or min(values) <= START:
            break
    save("RATE_CNY", "CNY", "Shanghai three-month SHIBOR", "Eastmoney", "东方财富 · SHIBOR 3M", url,
         values, end, reference="https://data.eastmoney.com/shibor/shibor.aspx")


def minimums(coin):
    if coin == "XRP":
        url = f"{BITSTAMP}/markets/"
        row = next(x for x in fetch(url).json() if x["market_symbol"] == "xrpusd")
        if row["trading"] != "Enabled" or row["market_type"] != "SPOT":
            raise ValueError("market offline")
        return dict(lot=10.0 ** -int(row["base_decimals"]),
                    minUSD=float(row["minimum_order_value"]), lotURL=url)
    url = f"{COINBASE}/{coin}-USD"
    product = fetch(url).json()
    if product["status"] != "online" or product["trading_disabled"] or product["cancel_only"]:
        raise ValueError("market offline")
    return dict(lot=float(product["base_increment"]), minUSD=float(product["min_market_funds"]), lotURL=url)


def crypto(end, coin, rebuild=False):
    symbol = coin + "-USD"
    # Coinbase had a multi-year trading suspension for XRP. Do not splice venues.
    stamp = coin == "XRP"
    provider = "Bitstamp" if stamp else "Coinbase"
    base = f"{BITSTAMP}/ohlc/xrpusd/" if stamp else f"{COINBASE}/{symbol}/candles"
    old = existing(symbol)
    if rebuild or old.get("exchange") != provider:
        old = {}
    # A second refresh on the same UTC day cannot add a completed candle.
    if (old.get("rows") and old["rows"][-1][0] == end.isoformat()
            and old.get("fetched", "")[:10] == (end + DAY).isoformat()
            and old.get("lot", 0) > 0 and old.get("minUSD", 0) > 0):
        validate_history(symbol, old["rows"], end)
        print(f"{symbol}: UTC close already checked through {end}", flush=True)
        return
    values = {date.fromisoformat(d): (float(p), v) for d, p, _, v in old.get("rows", [])}
    start = max(START, max(values) - DAY * 14) if values else START
    last = end
    first_request = True
    received_end = False
    while last >= start:
        first = max(start, last - (999 if stamp else 298) * DAY)
        if stamp:
            response = fetch(base, step=86400, limit=(last - first).days + 1,
                             start=(first - date(1970, 1, 1)).days * 86400,
                             exclude_current_candle="true")
            items = response.json()["data"]
            if items["pair"] != "XRP/USD":
                raise ValueError("unexpected pair")
            quotes = [(int(o["timestamp"]), float(o["close"]), float(o["volume"])) for o in items["ohlc"]]
        else:
            response = fetch(base, granularity=86400, start=first.isoformat(), end=last.isoformat())
            quotes = [(int(o[0]), float(o[4]), float(o[5])) for o in response.json()]
        if first_request:
            url = response.url
        if not quotes:
            if first_request:
                raise ValueError("no daily quotes")
            break
        first_request = False
        for timestamp, price, volume in quotes:
            d = datetime.fromtimestamp(timestamp, UTC).date()
            if timestamp % 86400:
                raise ValueError("non-UTC bucket")
            if first <= d <= last and volume > 0:
                values[d] = (price, volume)
                received_end |= d == end
        last = first - DAY
        time.sleep(.35)
    if not received_end:
        raise ValueError("latest complete UTC day unavailable")
    try:
        sizes = minimums(coin)
        if not all(math.isfinite(sizes[k]) and sizes[k] > 0 for k in ("lot", "minUSD")):
            raise ValueError("invalid product metadata")
    except (ValueError, KeyError, StopIteration, requests.RequestException) as e:
        print(f"{symbol}: order size unavailable ({type(e).__name__})", file=sys.stderr, flush=True)
        sizes = {}
    save(symbol, "USD", COINS[coin], provider, provider, url, values, end,
         timezone="UTC", quoteType="spot", **sizes)


def update(selected=(), rebuild=False):
    RAW.mkdir(parents=True, exist_ok=True)
    end = datetime.now(UTC).date() - DAY
    tasks = {"FX": (fx, end), "TWD": (twd, end), "RATE_USD": (fred, end, "USD", "DGS3MO", "US three-month Treasury yield"),
             "RATE_EUR": (fred, end, "EUR", "ECBDFR", "ECB deposit facility rate"),
             "RATE_KRW": (bok, end), "RATE_HKD": (hkma, end), "RATE_CNY": (shibor, end),
             "RATE_JPY": (boj, end)}
    tasks.update({c + "-USD": (crypto, end, c, rebuild) for c in COINS})
    if selected:
        if set(selected) - tasks.keys():
            raise ValueError("unknown task")
        tasks = {k: tasks[k] for k in selected}
    errors = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        pending = {pool.submit(fn, *args): name for name, (fn, *args) in tasks.items()}
        for future in as_completed(pending):
            try:
                future.result()
            except Exception as e:
                errors.append(pending[future])
                print(f"{pending[future]}: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Update local macro and spot price history.")
    parser.add_argument("selected", nargs="*", help="Optional task names e.g. FX RATE_USD BTC-USD")
    parser.add_argument("--rebuild", action="store_true", help="Redownload full crypto history")
    parser.add_argument("--check", action="store_true", help="Audit all existing files offline")
    opts = parser.parse_args()
    if opts.check:
        check_files(datetime.now(UTC).date() - DAY)
        sys.exit(0)
    sys.exit(int(bool(update(opts.selected, opts.rebuild))))
