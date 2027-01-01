"""Verify refresh ordering and retention without any network I/O."""
from collections import Counter
from pathlib import Path
import sys
import threading
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


def verify_sources(asian_result):
    order = []
    prices_done = threading.Event()
    other_source = threading.Event()

    def run_job(name):
        order.append(name)
        if name == 'asia_data.py':
            assert other_source.wait(3)
            prices_done.set()
            return asian_result
        if name == 'asia_facts.py':
            assert prices_done.is_set()
        else:
            other_source.set()
        return '完成'

    with patch.object(server, 'state', {'jobs': {}}), patch.object(server, 'job', side_effect=run_job):
        server.download_sources()
        assert Counter(order) == Counter(server.JOBS.keys())
        assert server.state['jobs']['asia_data.py'] == asian_result
        assert server.state['jobs']['asia_facts.py'] == '完成'
        assert set(server.state['jobs']) == set(server.JOBS)


def verify_failure():
    with patch.object(server, 'state', {'busy': True}), patch.object(server, 'job', return_value='离线'), \
            patch.object(server, 'run') as rank, patch.object(server, 'log') as log:
        server.refresh()
        rank.assert_not_called()
        log.assert_called_once()
        assert log.call_args.args[0]['ok'] is False
        assert not server.state['busy'] and '保留上次完整记录' in server.state['result']


if __name__ == '__main__':
    verify_sources('完成')
    verify_sources('部分来源未更新')
    verify_failure()
    print('Verified parallel sources, exchange closes before Asian financials and offline retention.')
