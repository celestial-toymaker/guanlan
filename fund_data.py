"""Refresh published ETF costs and identifiable positive holdings for local research.

The public datasets are downloaded without credentials. Inputs contain no client
positions, balances or preferences. Invalid or missing updates keep prior data.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import os
import re
import socket
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET
from source_status import report_missing

HERE = Path(__file__).resolve().parent
OUT = HERE / 'store' / 'funds.json'
SOURCE = HERE / 'symbols.json'
ISHARES = 'https://www.ishares.com/us/products/etf-investments'
EDV_SOURCE = 'https://advisors.vanguard.com/investments/products/edv/vanguard-extended-duration-treasury-etf'
# The 2026-11-30 top ten published by Vanguard. The public summary omits tickers
# for these STRIPS. Match only this dated record by both face amount and weight.
EDV_NOV_2026 = {
    '380,681,000': ('912803HQ9', '2055-11-15', 1.94),
    '370,085,000': ('912803HV8', '2056-05-15', 1.85),
    '364,084,000': ('912803HS5', '2056-02-15', 1.84),
    '366,241,000': ('912803HX4', '2056-08-15', 1.81),
    '341,237,000': ('912803HZ9', '2056-11-15', 1.67),
    '222,648,000': ('912834SZ2', '2047-11-15', 1.63),
    '232,110,000': ('912834UB2', '2048-11-15', 1.60),
    '222,488,000': ('912834TF5', '2048-02-15', 1.60),
    '227,371,000': ('912834TV0', '2048-08-15', 1.59),
    '211,748,000': ('912834RK6', '2047-05-15', 1.59),
}
# Dated supplementary checks against issuers that render their fee tables in
# JavaScript or publish them in PDF only. These dates must never advance when
# refreshing a secondary quote. Each tuple has issuer, ratio, type, evidence.
INVESCO = 'https://www.invesco.com/us/en/financial-products/etfs'
SCHWAB = 'https://www.schwabassetmanagement.com/products/'
ABERDEEN = 'https://www.aberdeeninvestments.com/docs?editionid='
ISSUER_CHECKS = {
    'QQQ': ('Invesco', .18, 'Total', INVESCO + '.html'),
    'RSP': ('Invesco', .20, 'Total', INVESCO + '.html'),
    'DBC': ('Invesco', .82, 'Net', INVESCO + '/invesco-db-commodity-index-tracking-fund.html'),
    'DBA': ('Invesco', .83, 'Net', INVESCO + '/invesco-db-agriculture-fund.html'),
    'PDBC': ('Invesco', .59, 'Net', INVESCO + '/invesco-optimum-yield-diversified-commodity-strategy-no-k-1-etf.html'),
    'SCHD': ('Schwab', .06, 'Total', SCHWAB + 'schd'),
    'SCHH': ('Schwab', .07, 'Net', SCHWAB + 'schh'),
    'SMH': ('VanEck', .35, 'Net', 'https://www.vaneck.com/us/en/investments/semiconductor-etf-smh-fact-sheet.pdf#page=1'),
    'ANGL': ('VanEck', .25, 'Net', 'https://www.vaneck.com/us/en/angl-value-proposition.pdf#page=4'),
    'PPLT': ('Aberdeen', .60, 'Total', ABERDEEN + 'f759aacf-4314-41c1-b8b3-3e02c2967aed#page=1'),
    'PALL': ('Aberdeen', .60, 'Total', ABERDEEN + '0f2bbbf3-25ce-4024-9343-765d2e4e3e01#page=1'),
    'USO': ('USCF', .86, 'Total', 'https://www.uscfinvestments.com/uso'),
}
ISSUER_CHECKED = '2027-01-01'
OUTDATED_SECONDARY_RATIOS = {'DBC': .84, 'DBA': .93}
VANGUARD = set('VTI VUG VTV VO VB VIG VT VXUS VEA VWO VGK EDV BND BSV BIV BLV VCSH VCIT VCLT VWOB BNDX VTEB VNQ VNQI'.split())
SPDR = {
    'SPY': 'state-street-spdr-sp-500-etf-trust-spy',
    'BIL': 'funds/spdr-bloomberg-1-3-month-t-bill-etf-bil',
    'DIA': 'spdr-dow-jones-industrial-average-etf-trust-dia',
    'JNK': 'state-street-spdr-bloomberg-high-yield-bond-etf-jnk',
    'KRE': 'state-street-spdr-sp-regional-banking-etf-kre',
    'BWX': 'spdr-bloomberg-international-treasury-bond-etf-bwx',
    'GLD': 'spdr-gold-shares-gld',
}
for _ticker, _sector in zip(
        'XLB XLC XLE XLF XLI XLK XLP XLRE XLU XLV XLY'.split(),
        'materials communication-services energy financial industrial technology consumer-staples real-estate utilities health-care consumer-discretionary'.split()):
    SPDR[_ticker] = 'state-street-' + _sector + '-select-sector-spdr-etf-' + _ticker.lower()


def number(value):
    value = float(str(value).replace('%', '').replace(',', '').strip())
    if not math.isfinite(value):
        raise ValueError('Non-finite value')
    return value


def iso(raw, fmt='%b %d, %Y'):
    stamp = datetime.strptime(raw.strip(), fmt).date()
    if stamp > datetime.now(timezone.utc).date():
        raise ValueError('Future date')
    return stamp.isoformat()


class Tables(HTMLParser):
    """Only parse visible data cells, labels and the issuer's fund metadata."""
    def __init__(self, raw):
        super().__init__()
        self.rows = []
        self.labels = []
        self.links = {}
        self.cell = self.row = self.link = None
        self.vanguard = {}
        self.silent = 0
        self.feed(raw.decode('utf-8-sig'))
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style', 'svg'):
            self.silent += 1
        if self.silent:
            return
        if tag == 'tr':
            self.row = []
        if tag in ('td', 'th') and self.row is not None:
            self.cell = []
        if tag == 'a':
            self.link = dict(attrs).get('href')
        if tag == 'div':
            profile = dict(attrs).get('data-vgn-funds-profile')
            if profile:
                self.vanguard = json.loads(profile)['dashboard']

    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'svg'):
            self.silent = max(0, self.silent - 1)
        if tag == 'a':
            self.link = None
        if tag in ('td', 'th') and self.cell is not None and self.row is not None:
            self.row.append(' '.join(self.cell))
            self.cell = None
        if tag == 'tr' and self.row is not None:
            self.rows.append(self.row)
            self.row = None

    def handle_data(self, data):
        value = ' '.join(data.strip().split())
        if self.silent or not value:
            return
        if self.cell is not None:
            self.cell.append(value)
        if self.link:
            self.links.setdefault(value, self.link)
        self.labels.append(value)


def catalog(raw):
    page = Tables(raw)
    names = {}
    columns = None
    for row in page.rows:
        if row and row[0] == 'Ticker':
            columns = row
        elif columns and len(row) == len(columns):
            record = dict(zip(columns, row))
            href = page.links.get(row[0], '')
            if 'Gross Expense Ratio (%)' in record and href.startswith('/us/products/'):
                value = record['Net Expense Ratio (%)']
                if value in ('-', '', 'N/A'):
                    continue
                names[row[0]] = ('https://www.ishares.com' + href, number(value))
    if not names:
        raise ValueError('No iShares products in issuer feed')
    return names


def spreadsheet(raw):
    """Read only the first worksheet's literal data. Never evaluate formulas."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        def parse(path):
            if z.getinfo(path).file_size > 32 * 1024**2:
                raise ValueError('Unexpected workbook size')
            return ET.fromstring(z.read(path))
        strings = [''.join(node.itertext()) for node in parse('xl/sharedStrings.xml')]
        sheet = parse('xl/worksheets/sheet1.xml')
        for row in sheet.findall('.//{*}row'):
            values = {}
            for cell in row.findall('{*}c'):
                text = cell.findtext('{*}v')
                if not text or cell.find('{*}f') is not None:
                    continue
                column = cell.attrib['r'].rstrip('0123456789')
                values[column] = strings[int(text)] if cell.get('t') == 's' else text
            yield values


EXCHANGES = {
    'Hong Kong Exchanges And Clearing Ltd': 'HKG', 'Korea Exchange (Stock Market)': 'KRX',
    'Taiwan Stock Exchange': 'TPE', 'Tokyo Stock Exchange': 'TYO', 'Toronto Stock Exchange': 'TSX',
    'Shanghai Stock Exchange': 'SHA', 'Shenzhen Stock Exchange': 'SHE',
    'National Stock Exchange Of India': 'NSE', 'SIX Swiss Exchange': 'SWX',
    'Xetra': 'ETR', 'Euronext Amsterdam': 'AMS', 'Asx - All Markets': 'ASX',
    'London Stock Exchange': 'LON', 'Nyse Euronext - Euronext Paris': 'EPA',
    'Bolsa De Madrid': 'BME', 'XBSP': 'BVMF', 'Borsa Italiana': 'BIT',
    'Deutsche Boerse Xetra': 'ETR', 'Korea Exchange (Kosdaq)': 'KOSDAQ',
    'Nasdaq Omx Nordic': 'STO', 'Saudi Stock Exchange': 'TADAWUL',
    'Singapore Exchange': 'SGX', 'Nyse Euronext - Euronext Brussels': 'EBR',
    'Omx Nordic Exchange Copenhagen A/S': 'CPH', 'Nasdaq Omx Helsinki Ltd.': 'HEL',
    'Athens Exchange S.A. Cash Market': 'ATH', 'Abu Dhabi Securities Exchange': 'ADX',
    'Dubai Financial Market': 'DFM', 'Irish Stock Exchange - All Market': 'ISE',
    'Nyse Euronext - Euronext Lisbon': 'ELI', 'Wiener Boerse Ag': 'VIE',
    'Gretai Securities Market': 'TPEX', 'Non-Nms Quotation Service (Nnqs)': 'OTC',
    'TXE': '', 'Bse Ltd': 'BOM', 'Johannesburg Stock Exchange': 'JSE',
    'NYSE': '', 'NASDAQ': '', 'Cboe BZX': '', 'Nyse Mkt Llc': '',
}


def identifier(ticker, exchange=None, currency=None):
    code = ticker.strip().upper()
    if code in ('-', '', 'N/A', 'CASH', 'USD', 'US DOLLAR', 'U.S. DOLLAR'):
        return None
    if exchange == 'NO MARKET (E.G. UNLISTED)':
        return None
    if exchange:
        prefix = EXCHANGES.get(exchange, currency or exchange)
        if prefix:
            code = prefix + ':' + code
    venue, sep, local = code.partition(':')
    if sep:
        if venue == 'HKG' and local.isdigit():
            return str(int(local)).zfill(4) + '.HK'
        if venue in ('KRX', 'KOSDAQ'):
            return local.zfill(6) + ('.KS' if venue == 'KRX' else '.KQ')
        if venue in ('CPH', 'STO'):
            return venue + ':' + local.replace(' ', '.')
        return code
    return code.replace('.', '-').replace(' ', '-')


def blackrock(raw):
    items = list(csv.reader(io.StringIO(raw.decode('utf-8-sig'))))
    stamp = iso(next(r[1] for r in items if len(r) == 2 and r[0] == 'Fund Holdings as of'))
    pos = next(i for i, r in enumerate(items) if 'Weight (%)' in r and 'Market Value' in r)
    rows = [dict(zip(items[pos], r)) for r in items[pos + 1:] if len(r) == len(items[pos])]
    # Small positions round down to 0.00% in the file. Recover precise positive
    # weights from the same file's signed net value only after checking every row.
    total = math.fsum(number(row['Market Value']) for row in rows)
    if total <= 0:
        raise ValueError('Invalid net market value')
    positions = []
    for row in rows:
        weight = number(row['Market Value']) / total * 100
        if abs(weight - number(row['Weight (%)'])) > .0051:
            raise ValueError('Holding and reported weight disagree')
        if weight <= 0:
            continue
        name = row['Name']
        if row['Asset Class'] == 'Equity' and 'Ticker' in row:
            code = identifier(row['Ticker'], row.get('Exchange'), row.get('Market Currency'))
        elif row['Asset Class'] == 'Fixed Income' or name == 'TREASURY BILL':
            code = row.get('ISIN', '')
            if not re.fullmatch('[A-Z]{2}[A-Z0-9]{9}[0-9]', code):
                continue
            if row['Maturity'] not in ('', '-'):
                if code.startswith('US9128') and re.fullmatch(
                        r'TREASURY (NOTE|BOND)( \([A-Z0-9]+\))?|US TREASURY N/B', name):
                    name += ' · ' + row['Coupon (%)'] + '%'
                name += ' · ' + row['Maturity']
        else:
            continue
        if code:
            positions.append((code, name, weight))
    return stamp, positions


def street(ticker, raw):
    sheet = list(spreadsheet(raw))
    meta = {r.get('A'): r.get('B') for r in sheet[:4]}
    if meta.get('Ticker Symbol:') != ticker:
        raise ValueError('Unexpected issuer ticker')
    stamp = iso(meta['Holdings:'], 'As of %d-%b-%Y')
    header = next(i for i, r in enumerate(sheet) if 'Name' in r.values() and 'Weight' in r.values())
    columns = sheet[header]
    positions = []
    for r in sheet[header + 1:]:
        row = {name: r.get(k, '') for k, name in columns.items()}
        if not row.get('Weight') or not row.get('Name'):
            continue
        if 'Ticker' in row:
            code = identifier(row['Ticker'])
            if not code or not re.fullmatch('[A-Z]{1,5}(-[A-Z])?', code):
                continue
        else:
            code = row['Identifier']
            if not re.fullmatch('[A-Z]{2}[A-Z0-9]{9}[0-9]', code):
                continue
        weight = number(row['Weight'])
        if weight > 0:
            positions.append((code, row['Name'], weight))
    return stamp, positions


def distributed(ticker, raw, bond):
    page = Tables(raw)
    if not page.labels[0].upper().startswith(ticker + ' '):
        raise ValueError('Unexpected holdings page')
    stamp = next(iso(page.labels[i + 1]) for i, text in enumerate(page.labels[:-1])
                 if text in ('Updated', 'As of', 'Last updated:')
                 and re.fullmatch(r'[A-Z][a-z]{2} \d{1,2}, \d{4}', page.labels[i + 1]))
    positions = []
    for row in page.rows[:26]:
        if len(row) < 4 or not row[0].isdigit() or not row[3].endswith('%'):
            continue
        code = row[1] if bond and row[1] not in ('n/a', '', '-') else identifier(row[1])
        name = row[2]
        value = number(row[3])
        if (ticker == 'EDV' and stamp == '2026-11-30'
                and len(row) == 5 and row[4] in EDV_NOV_2026):
            code, maturity, expected = EDV_NOV_2026[row[4]]
            if value != expected:
                raise ValueError('EDV cross-check failed')
            kind = '本金' if code.startswith('912803') else '利息'
            name = '美国国债' + kind + ' · ' + maturity
        if not code or code == 'N/A':
            continue
        if value > 0:
            positions.append((code, name, value))
    return stamp, positions


def fee_from_html(raw, ticker):
    page = Tables(raw)
    if not any(ticker in s.upper().split() or '(' + ticker + ')' in s.upper() for s in page.labels[:100]):
        raise ValueError('Unexpected product')
    for kind in ('Net Expense Ratio', 'Expense Ratio', 'Gross Expense Ratio'):
        for row in page.rows:
            if len(row) >= 2 and row[0].startswith(kind) and row[-1].endswith('%'):
                return number(row[-1]), kind
    raise ValueError('No expense ratio')


def grouped(positions):
    combined = {}
    for code, name, amount in positions:
        if not code or not name or not (0 < amount <= 110):
            raise ValueError('Invalid position')
        if code in combined:
            combined[code][2] += amount
        else:
            combined[code] = [code, name, amount]
    output = [[code, name, round(amount, 8)] for code, name, amount in combined.values() if amount >= .000000005]
    if sum(item[2] for item in output) > 130:
        raise ValueError('Positive weights out of range')
    return sorted(output, key=lambda r: (-r[2], r[0]))


def match_treasuries(results, reference):
    """Use the issuer's AGG file to match ordinary US nominal Treasury issues.

    Secondary tables may show issuer/coupon/date shorthand instead of ISIN.
    Match US Treasuries only, never another issuer sharing ticker T (e.g. AT&T).
    Require one ISIN at the same maturity within the reported rounding precision.
    """
    if reference.get('source') != 'iShares':
        return
    by_date = {}
    for code, name, _ in reference['holdings']:
        fields = name.split(' · ')
        if (code.startswith('US9128') and len(fields) == 3 and fields[1].endswith('%')
                and 'TREASURY' in fields[0]):
            by_date.setdefault(fields[2], []).append((number(fields[1]), code))
    for record in results.values():
        if record.get('scope') != 'top25':
            continue
        found = False
        for position in record['holdings']:
            code, name, _ = position
            if name not in ('US Treasury Note', 'United States Treasury Notes',
                            'US Treasury Bond', 'United States Treasury Bonds'):
                continue
            match = re.fullmatch(r'T\.(\d+(?:\.\d+)?) (\d{2}\.\d{2}\.\d{2})', code)
            if not match:
                continue
            coupon = number(match[1])
            try:
                maturity = datetime.strptime(match[2], '%m.%d.%y')
            except ValueError:
                continue
            issues = by_date.get(maturity.strftime('%b %d, %Y'), ())
            candidates = {isin for rate, isin in issues if abs(coupon - rate) <= .005001}
            if len(candidates) == 1:
                found = True
                position[0] = candidates.pop()
                position[1] = f'美国国债 · {coupon:g}% · {maturity.date().isoformat()}'
        if found:
            record['holdings'] = grouped(record['holdings'])
            record['identityUrl'] = reference['url']


def now():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


class Fetcher:
    def __init__(self, fixtures=None):
        self.fixtures = fixtures
        self.lock = threading.Lock()
        self.pending = {}

    def __call__(self, url, key):
        if self.fixtures:
            return (self.fixtures / key).read_bytes()
        host = urlsplit(url).netloc
        with self.lock:
            target = max(self.pending.get(host, 0), time.monotonic())
            self.pending[host] = target + .65
        wait = target - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        request = Request(url, headers={'User-Agent': 'Vista/1.0 (local portfolio research)'})
        for attempt in range(2):
            try:
                with urlopen(request, timeout=12) as r:
                    data = r.read(10_000_001)
                break
            except (TimeoutError, ConnectionError, URLError) as exc:
                if attempt or isinstance(exc, HTTPError) or not isinstance(
                        getattr(exc, 'reason', exc), (socket.gaierror, TimeoutError, ConnectionError)):
                    raise
                time.sleep(2)
        if len(data) > 10_000_000:
            raise ValueError('Response too large')
        return data


def refresh(symbol, prev, products, is_bond, is_commodity, get, *, received=None, retry=None):
    obj = dict(prev or {'asOf': None, 'source': None, 'url': None, 'fee': None,
                        'holdings': [], 'feeUrl': None, 'scope': 'none', 'coverage': None})
    lower = symbol.lower()
    fallback = f'https://stockanalysis.com/etf/{lower}/'
    provider = 'Stock Analysis'
    fee_url = fallback
    fee_provider = 'Stock Analysis'
    holdings_url = fallback + 'holdings/'
    errors = []
    def record_fee(value, url, publisher, kind, as_of=None):
        if not 0 <= value <= 10:
            raise ValueError('Unexpected fee')
        obj.update(fee=value, feeUrl=url, feeSource=publisher, feeType=kind,
                   feeAsOf=as_of, feeFetchedAt=now())
        obj.pop('secondaryFee', None)
        obj.pop('issuerCheck', None)
        if publisher == 'Stock Analysis' and symbol in ISSUER_CHECKS:
            issuer, ratio, basis, evidence = ISSUER_CHECKS[symbol]
            obj['issuerCheck'] = dict(source=issuer, fee=ratio, type=basis + ' Expense Ratio',
                                      url=evidence, checkedOn=ISSUER_CHECKED)
            if OUTDATED_SECONDARY_RATIOS.get(symbol) == value:
                # These observed secondary figures conflict with each issuer's
                # current net ratio. Keep both, including the real retrieval date.
                obj['secondaryFee'] = dict(source=publisher, fee=value, type=kind,
                                           url=url, fetchedAt=obj['feeFetchedAt'])
                obj.update(fee=ratio, feeUrl=evidence, feeSource=issuer,
                           feeType=basis + ' Expense Ratio', feeFetchedAt=ISSUER_CHECKED)
        if received is not None:
            received.add('fees')
    if symbol in products:
        url, ratio = products[symbol]
        provider = 'iShares'
        record_fee(ratio, url, provider, 'Net Expense Ratio')
        holdings_url = url + '/latest-holdings.csv'
    else:
        try:
            if symbol in VANGUARD:
                fee_url = f'https://investor.vanguard.com/investment-products/etfs/profile/{lower}'
                details = Tables(get(fee_url, symbol + '.vanguard')).vanguard
                if details['ticker'] != symbol:
                    raise ValueError('Unexpected Vanguard product')
                record_fee(number(details['expenseRatio']), fee_url, 'Vanguard', 'Expense Ratio',
                           iso(details['expenseRatioAsOfDate'], '%m/%d/%Y'))
            elif symbol in ('CORN', 'WEAT'):
                fee_url = f'https://etfs.teucrium.com/{symbol}/fund_facts'
                fee, _ = fee_from_html(get(fee_url, lower + '_official'), symbol)
                record_fee(fee, fee_url, 'Teucrium', 'Expense Ratio (break-even)')
            elif symbol in SPDR:
                provider = fee_provider = 'State Street'
                fee_url = 'https://www.ssga.com/us/en/intermediary/etfs/' + SPDR[symbol]
                holdings_url = 'https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-' + lower + '.xlsx'
                fee, kind = fee_from_html(get(fee_url, symbol + '.ssga'), symbol)
                record_fee(fee, fee_url, fee_provider, kind)
            else:
                fee, kind = fee_from_html(get(fee_url, symbol + '.profile'), symbol)
                record_fee(fee, fee_url, fee_provider, kind)
        except Exception as exc:
            errors.append('fee: ' + str(exc))
            if fee_url != fallback and obj.get('fee') is None:
                try:
                    fee, kind = fee_from_html(get(fallback, symbol + '.profile'), symbol)
                    record_fee(fee, fallback, 'Stock Analysis', kind)
                except Exception as secondary:
                    errors.append('fallback fee: ' + str(secondary))
    if is_commodity:
        # A fund's collateral position does not represent its futures exposure.
        obj.update(scope='commodity', source=obj.get('feeSource'), url=obj.get('feeUrl'),
                   fetchedAt=obj.get('feeFetchedAt'))
    else:
        try:
            if symbol in products:
                stamp, holdings = blackrock(get(holdings_url, symbol + '.csv'))
            elif symbol in SPDR:
                stamp, holdings = street(symbol, get(holdings_url, symbol + '.xlsx'))
            else:
                stamp, holdings = distributed(symbol, get(holdings_url, symbol + '.holdings'), is_bond)
            visible = grouped(holdings)
            if prev and prev.get('asOf') and stamp < prev['asOf']:
                raise ValueError('Date rolled back')
            if not visible and prev and prev.get('holdings'):
                raise ValueError('Holdings disappeared')
            obj.pop('identityUrl', None)
            if symbol == 'EDV' and stamp == '2026-11-30' and visible:
                obj['identityUrl'] = EDV_SOURCE
            obj.update(holdings=visible, asOf=stamp, source=provider, url=holdings_url,
                       scope=('issuer' if symbol in products or symbol in SPDR else 'top25') if visible else 'unidentified',
                       coverage=round(sum(item[2] for item in visible), 6) if visible else None,
                       fetchedAt=now())
            if received is not None and visible:
                received.add('holdings')
        except Exception as exc:
            # A successful catalogue response may be followed by a brief
            # DNS outage. Retry only those holdings, never an HTTP denial,
            # a malformed file, or an older disclosure.
            if (retry is not None and symbol in products and not isinstance(exc, HTTPError)
                    and isinstance(getattr(exc, 'reason', exc), socket.gaierror)):
                retry.add(symbol)
            errors.append('holdings: ' + str(exc))
    if errors:
        print(symbol, ' | '.join(errors), flush=True)
    return obj


def universe(requested=None):
    assets = json.loads(SOURCE.read_text(encoding='utf-8'))
    symbols = assets['fund'] + assets['bond'] + assets['commodity'] + assets['reit'][:5]
    if requested:
        unknown = set(requested).difference(symbols)
        if unknown:
            raise ValueError('Unknown ETF(s) ' + ', '.join(sorted(unknown)))
    return assets, symbols


def check(path=OUT, requested=None):
    """Validate the local cache without making any network requests."""
    assets, symbols = universe(requested)
    data = json.loads(path.read_text(encoding='utf-8'))
    count = 0
    for ticker in requested or symbols:
        value = data[ticker]
        if not (0 <= number(value['fee']) <= 10 and value.get('feeFetchedAt')):
            raise ValueError(f'{ticker} missing verified cost')
        for key in ('url', 'feeUrl'):
            link = urlsplit(value[key])
            if link.scheme != 'https' or not link.hostname:
                raise ValueError(f'{ticker} invalid {key}')
        positions = value['holdings']
        if ticker in assets['commodity']:
            if positions or value['scope'] != 'commodity' or value['coverage'] is not None:
                raise ValueError(f'{ticker} incompatible commodity records')
            continue
        iso(value['asOf'], '%Y-%m-%d')
        if not positions or positions != grouped(positions):
            raise ValueError(f'{ticker} holdings missing, unsorted or duplicated')
        if abs(number(value['coverage']) - math.fsum(p[2] for p in positions)) > .000001:
            raise ValueError(f'{ticker} coverage inconsistent')
        count += len(positions)
    print('ETF cache verified', len(requested or symbols), 'funds,', count, 'positions')


def update(path=OUT, fixtures=None, requested=None, *, missing=None):
    assets, symbols = universe(requested)
    deadline = time.monotonic() + 540
    get = Fetcher(fixtures)
    prior = json.loads(path.read_text(encoding='utf-8')) if path.is_file() else {}
    try:
        products = catalog(get(ISHARES, 'ishareslist'))
    except Exception as err:
        print('iShares list unavailable', err, flush=True)
        products = {}
    def run(t):
        received, retry = set(), set()
        if t not in products and prior.get(t, {}).get('feeSource') == 'iShares':
            return prior[t], received, False
        item = refresh(t, prior.get(t), products, t in assets['bond'], t in assets['commodity'],
                       get, received=received, retry=retry)
        return item, received, bool(retry)
    selected = [x for x in symbols if not requested or x in requested]
    with ThreadPoolExecutor(4) as pool:
        records = dict(zip(selected, pool.map(run, selected)))
        # A single later pass leaves headroom for the outer job timeout.
        pending = [t for t in selected if records[t][2]]
        def recover(t):
            return run(t) if time.monotonic() < deadline else records[t]
        if pending:
            records.update(zip(pending, pool.map(recover, pending)))
    results = {}
    for ticker, (item, received, _) in records.items():
        results[ticker] = item
        if missing is not None:
            if 'fees' not in received:
                missing.setdefault('fees', []).append(ticker)
            if 'holdings' not in received and ticker not in assets['commodity']:
                missing.setdefault('holdings', []).append(ticker)
    match_treasuries(results, results.get('AGG', prior.get('AGG', {})))
    prior.update(results)
    current = {s: prior[s] for s in symbols if s in prior}
    if not any(item['holdings'] or item['fee'] is not None for item in current.values()):
        raise RuntimeError('No valid ETF data')
    path.parent.mkdir(exist_ok=True, parents=True)
    temp = path.with_suffix(f'.json.{os.getpid()}.new')
    try:
        temp.write_text(json.dumps(current, ensure_ascii=False, allow_nan=False, separators=(',', ':')), encoding='utf-8')
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
    print('ETF', len(current), 'fees', sum(v['fee'] is not None for v in current.values()),
          'holdings', sum(bool(v['holdings']) for v in current.values()), flush=True)
    return current


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--symbols', nargs='+', type=str.upper, help='Only process these symbols')
    parser.add_argument('--check', action='store_true', help='Check local files without using the network')
    args = parser.parse_args()
    if args.check:
        check(requested=args.symbols)
    else:
        pending = {}
        update(requested=args.symbols, missing=pending)
        if report_missing(**pending):
            raise SystemExit(1)
