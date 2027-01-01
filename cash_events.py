"""Dated cash events per split-adjusted share. All dates use the listing exchange."""
from __future__ import annotations
import datetime as dt
import math


# Cash is in the issuer's declared currency. In particular, HKD quotes do
# not turn Alibaba's USD dividend into HKD at one constant exchange rate.
KODEX = 'https://m.samsungfund.com/sheet/20230215/2ETF01_20230131.pdf#page=1'
DECLARED = {
    ('069500.KS', '2022-07-28'): (70, 'KRW', 'https://kind.krx.co.kr/external/2022/07/27/000208/20220727000622/68659.htm'),
    ('069500.KS', '2022-10-28'): (105, 'KRW', KODEX),
    ('069500.KS', '2023-07-28'): (75, 'KRW', 'https://kind.krx.co.kr/external/2023/07/27/000296/20230727000596/68659.htm'),
    ('9988.HK', '2023-12-20'): (0.125, 'USD', 'https://www.hkexnews.hk/listedco/listconews/sehk/2023/1206/2023120600093_c.pdf#page=1'),
    ('9988.HK', '2024-06-12'): (0.2075, 'USD', 'https://www.hkexnews.hk/listedco/listconews/sehk/2024/0531/2024053100038_c.pdf#page=1'),
    ('9988.HK', '2025-06-11'): (0.25, 'USD', 'https://www.hkexnews.hk/listedco/listconews/sehk/2025/0529/2025052901149_c.pdf#page=1'),
    ('9988.HK', '2026-06-10'): (0.13125, 'USD', 'https://www1.hkexnews.hk/listedco/listconews/sehk/2026/0618/2026061801590.pdf#page=1'),
    ('0005.HK', '2026-11-05'): (0.7831943, 'HKD', 'https://www1.hkexnews.hk/listedco/listconews/sehk/2026/1207/2026120701753.pdf#page=2'),
}


def distributions(result, zone, through):
    events = result.get('events') or {}
    values = {}
    for key, kind in [('dividends', 'income'), ('capitalGains', 'capital')]:
        for item in (events.get(key) or {}).values():
            day = dt.datetime.fromtimestamp(item['date'], zone).date().isoformat()
            value = float(item['amount'])
            if day > through or not math.isfinite(value) or value <= 0:
                continue
            values[day,kind] = values.get((day,kind),0.0) + value
    return [[d,round(v,9),k] for (d,k),v in sorted(values.items())]


def merge_events(old, fresh, start):
    return [v for v in old if v[0] < start] + [v for v in fresh if v[0] >= start]


def settlement(m, members, stamp, *, events_dir=None, fx_dir=None):
    """Public calculation inputs, never an investor's position or tax information.

    Share prices are split-adjusted closes, never the total return column.
    Cash distributions are paid separately; the event dates available here are
    ex dates, not guaranteed bank credit dates. All numbers in listing units.
    """
    from market import CURRENCIES, EXTRA, check_series, date, epoch, load, month_before
    import numpy as np
    cutoff = month_before(m.end, 74)
    info = {'format': 1, 'asOf': m.asof, 'updated': stamp, 'fx': {}, 'assets': {},
            'symbols': [item['symbol'] for item in m.index], 'baskets': members}
    absent, records = [], 0
    for symbol in list(m.names) + list(EXTRA):
        if symbol not in m.values:
            absent.append(symbol)
            continue
        meta = m.headers[symbol]
        d, c, _, _ = m.values[symbol]
        first = int(d.searchsorted(cutoff))
        if first == len(d):
            absent.append(symbol)
            continue
        events = meta.get('cashEvents')
        if m.names.get(symbol) == 'crypto':
            events = []
        elif events_dir:
            source = load(events_dir / (symbol + '.json'))
            if (source['asOf'] < date(d[-1]) or source['currency'] != meta['currency']
                    or source['symbol'] != symbol):
                raise ValueError('分配记录与证券不匹配 ' + symbol)
            events = source['cashEvents']
        if events is None:
            absent.append(symbol)
            continue
        # The feed lists two October events and skips the July distribution.
        # Reconcile to the issuer's record dates and Korean exchange notices above.
        if symbol == '069500.KS':
            events = [e for e in events if (e[0], e[2]) != ('2022-10-27', 'income')]
            if not any(e[0] == '2022-07-28' and e[2] == 'income' for e in events):
                events.append(['2022-07-28', 70, 'income'])
        if symbol == 'VGK':
            # One quarterly event, shown twice in this older feed (Friday
            # and Monday). The first study starts after both dates.
            if any(e[:2] == ['2020-12-21', .378] for e in events):
                events = [e for e in events if e[:2] != ['2020-12-18', .378]]
        seen, payouts = set(), []
        for day, amount, kind in events:
            if not d[first] <= epoch(day) <= d[-1]:
                continue
            if (day, kind) in seen or not math.isfinite(amount) or amount <= 0 or kind not in ('income', 'capital'):
                raise ValueError('分配记录有误 ' + symbol + ' ' + day)
            seen.add((day, kind))
            correction = DECLARED.get((symbol, day)) if kind == 'income' else None
            if correction:
                amount, currency, url = correction
                payouts.append([epoch(day), amount, kind, currency, url])
            else:
                payouts.append([epoch(day), amount, kind])
        records += len(payouts)
        info['assets'][symbol] = dict(currency=meta['currency'], dates=d[first:].tolist(),
                                      close=np.round(c[first:], 9).tolist(), events=sorted(payouts))
    for ccy in [*CURRENCIES[1:], 'GBP', 'CAD', 'AUD', 'SGD', 'TWD']:
        key = 'USD' + ccy
        values = m.values.get(key)
        if values is None:
            item = load((fx_dir or (m.store / 'raw')) / (key + '.json'), {})
            if item.get('symbol') != key or item.get('currency') != ccy:
                continue
            try:
                values = check_series(item, m.end)
            except (KeyError, ValueError, IndexError):
                continue
        days, _, rates, _ = values
        first = int(days.searchsorted(cutoff - 15))
        if first < len(days):
            info['fx'][ccy] = dict(dates=days[first:].tolist(), values=np.round(rates[first:], 10).tolist())
    info['coverage'] = dict(assets=len(set(m.names) & set(info['assets'])), events=records, missing=absent,
                            fx={k: date(v['dates'][-1]) for k, v in info['fx'].items()})
    return info


def verify_update(tape, prior=None):
    """A feed may return every price but silently drop the distributions section."""
    if tape['coverage']['assets'] < max(200, math.ceil(.9 * len(tape['symbols']))):
        raise ValueError('可核对分红的资产不足，请重新获取完整行情。')
    if not prior:
        return
    for symbol, fresh in tape['assets'].items():
        old = prior['assets'].get(symbol)
        if not old or not old['events']:
            continue
        first, last = fresh['dates'][0], fresh['dates'][-1]
        # Permit one correction to the ex date within an exchange week. Each
        # new event can match at most one past event of the same kind.
        current = [(d, kind) for d, _, kind, *_ in fresh['events']]
        for day, _, kind, *_ in old['events']:
            if first <= day <= last:
                match = min((item for item in current if item[1] == kind),
                            key=lambda item: abs(day-item[0]), default=None)
                if match is None or abs(match[0]-day) > 5:
                    from market import date
                    raise ValueError(f'{symbol} 的 {date(day)} 分配记录缺失，需核对新行情。')
                current.remove(match)
