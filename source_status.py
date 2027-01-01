"""Carry only public ticker codes from an update worker into the status page."""
import json

PREFIX = 'GUANLAN_MISSING '
LABELS = {
    'prices': '美国行情',
    'filings': '美国财报',
    'companies': '估值和现金流',
    'products': '基金价格和派息',
    'fees': '基金费率',
    'holdings': '基金持仓',
    'contracts': '期权资料',
}


def report_missing(**groups):
    """Return true when one or more requested records could not be refreshed."""
    missing = {k: sorted(set(items)) for k, items in groups.items() if items}
    if not missing:
        return False
    print(PREFIX + json.dumps(missing, separators=(',', ':')), flush=True)
    return True


def read_missing(output, allowed):
    # A worker's network errors and response bodies belong only in the local log.
    end = output.rstrip().rsplit('\n', 1)[-1]
    if not end.startswith(PREFIX):
        return {}
    try:
        groups = json.loads(end[len(PREFIX):])
    except (ValueError, RecursionError):
        return {}
    if not isinstance(groups, dict):
        return {}
    pending = {}
    for key, label in LABELS.items():
        items = groups.get(key)
        if isinstance(items, list):
            codes = sorted({s for s in items if isinstance(s, str) and s in allowed})
            if codes:
                pending[label] = codes
    return pending
