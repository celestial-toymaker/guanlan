"""Read-only, compact option universe for the account comparison.

Keep the selection in the browser. No portfolio, identity, eligibility flag,
watch list, or holding amount is needed to build this market snapshot.
"""
from __future__ import annotations
import contextlib
import threading
from functools import lru_cache
from build import open_db, encode, unpack
from market import STORE, CURRENCIES

DIRECTORY = STORE / 'listed'
LOCK = threading.Lock()


def _version():
    return tuple((p.name, p.stat().st_mtime_ns) for p in sorted(DIRECTORY.glob('*.json.gz')))


@lru_cache(maxsize=1)
def _books(version):
    packs = []
    for file, _ in version:
        if file == 'catalog.json.gz':
            continue
        pack = unpack((DIRECTORY / file).read_bytes())
        if not pack.get('meta') or not pack.get('rows'):
            continue
        # The JS checker independently enforces market, bid/ask, size, volume,
        # time, calibration, eligibility, budget and all account constraints.
        rows = [q for q in pack['rows'] if q.get('featured') is not False
                and q.get('model') and 14 <= q['D'] <= 93 and q.get('bid', 0)
                and q.get('ask', 0) and 2*(q['ask']-q['bid']) <= .08*(q['ask']+q['bid'])]
        if rows:
            packs.append({'meta': pack['meta'], 'rows': rows})
    return packs


@lru_cache(maxsize=2)
def _snapshot(currency, version, stamp):
    packs = _books(version)
    history = {}
    with contextlib.closing(open_db()) as db:
        db.execute('BEGIN')
        def read(key):
            row = db.execute('SELECT payload FROM current WHERE key=?', (key,)).fetchone()
            return unpack(row[0]) if row else None
        if read('status')['updated'] != stamp:
            raise ValueError('行情已切换')
        for pack in packs:
            sym = pack['meta']['asset']
            d = read(currency + '/' + sym)
            if not d or not d.get('native') or not d.get('adjusted'):
                continue
            # A matched, unadjusted close and the exchange rate used by the
            # cash asset on that day. Option exercise never uses total return.
            fx = [round(v/a, 9) if a and v else None for a, v in zip(d['adjusted'], d['values'])]
            history[sym] = {'dates': d['dates'], 'native': d['native'], 'fx': fx}
    if _version() != version:
        raise ValueError('期权已更新')
    return encode({'packs': packs, 'history': history, 'updated': stamp})


def snapshot(currency):
    if currency not in CURRENCIES:
        raise ValueError('币种不存在')
    with LOCK, contextlib.closing(open_db()) as db:
        stamp = unpack(db.execute("SELECT payload FROM current WHERE key='status'").fetchone()[0])['updated']
        return _snapshot(currency, _version(), stamp)
