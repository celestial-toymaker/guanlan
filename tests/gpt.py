"""Exercise the real local HTTP routes. Replay blinded ratings at the OpenAI
transport boundary so package validation never needs an API key or a paid call."""
from __future__ import annotations

import concurrent.futures
import itertools
import json
import os
import secrets
import sys
import threading
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ.pop('OPENAI_API_KEY', None)
import gpt_investor as g
import server

records = json.loads((ROOT/'tests/gpt-fixture.json').read_text(encoding='utf-8'))
assert len(records) == 5
test_key = 'sk-' + secrets.token_urlsafe(32)
assert not g.status()['configured']
checks = []


def original(row, index):
    data = dict(row['request'])
    data['model'] = g.MODELS[index]
    if index:
        data['evidence'] = data['evidence'][::-1]
    return data


def response_for(rating):
    ids = list('ABCD'[:len(rating['grades'])])
    costs = {label: dict(zip(g.AXES, grade)) for label, grade in zip(ids, rating['grades'])}
    answer = dict(costs, choice=ids[rating['choice']], factor=g.AXES[rating['factor']])
    part = dict(type='output_text', text=json.dumps(answer))
    return dict(status='completed', model=rating['model'], output=[
        {'type': 'reasoning'}, dict(role='assistant', type='message', content=[part])])


class Reply:
    def __init__(self, body, status=200):
        self.body = body
        self.status_code = status

    def json(self):
        return self.body


def simulated(client, url, *, headers, json: dict, timeout, allow_redirects):
    assert url == 'https://api.openai.com/v1/responses' and not allow_redirects
    assert not client.trust_env and client.verify and timeout == (6, 75)
    assert headers == {'Authorization': 'Bearer '+test_key}
    assert set(json) == {'instructions', 'model', 'input', 'text', 'max_output_tokens', 'store', 'reasoning'}
    assert json['store'] is False and json['instructions'] == g.RUBRIC
    assert json['max_output_tokens'] <= 2400 and json['reasoning'] == {'effort': 'low'}
    assert test_key not in str(json)
    row = __import__('json').loads(json['input'])
    assert set(row) == {'candidates', 'horizon', 'preference', 'rule'}
    assert row['rule'] == g.VERSION
    for record, index in itertools.product(records, range(2)):
        data = original(record, index)
        if g.validate(data) == row['candidates'] and data['model'] == json['model']:
            assert g.PREFERENCES[data['goal']] == row['preference'] and g.TERMS[data['term']] == row['horizon']
            fmt = json['text']['format']
            assert fmt['strict'] and fmt['type'] == 'json_schema'
            assert fmt['schema'] == g.shape(list(row['candidates']))
            assert not fmt['schema']['additionalProperties']
            checks.append(data['model'])
            return Reply(response_for(record['replies'][index]))
    raise AssertionError('evidence changed')


def run():
    srv = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
    loop = threading.Thread(target=srv.serve_forever, daemon=True)
    loop.start()
    base = 'http://127.0.0.1:'+str(srv.server_port)
    headers = {'Content-Type': 'application/json', 'X-Vista': server.TOKEN, 'Origin': base}

    def fetch(endpoint, data=None, code=200, **overwrite):
        try:
            req = Request(base+'/api/'+endpoint, None if data is None else json.dumps(data).encode(),
                          headers={**headers, **overwrite})
            with urlopen(req, timeout=8) as r:
                assert r.status == code and r.headers['Cache-Control'] == 'no-store'
                body = r.read()
                assert test_key.encode() not in body
                return json.loads(body)
        except HTTPError as exc:
            assert exc.code == code, (endpoint, exc.code, code)
            assert test_key.encode() not in exc.read()

    def submit(req):
        return fetch('portfolio-judge', req)

    try:
        assert not fetch('gpt-status')['configured']
        ask = original(records[0], 0)
        for path, payload in [('portfolio-judge', ask), ('gpt-key', {'key': test_key}), ('test-model', {'provider':'gemini'})]:
            fetch(path, payload, 403, Origin='https://foreign.example')
            fetch(path, payload, 403, **{'X-Vista': 'missing'})
            fetch(path, payload, 403, Host='foreign.example')
            fetch(path, payload, 400, **{'Content-Type': 'text/plain'})
            fetch(path, {'bad': 'a'*5000}, 400)
            fetch(path, None, 404)
        for k in [None, 'key', 'sk-'+'A'*524, test_key+'\nextra']:
            fetch('gpt-key', {'key': k}, 400)
        assert not submit(ask)['ok']
        assert fetch('gpt-key', {'key': test_key})['source'] == 'memory'
        assert 'OPENAI_API_KEY' not in os.environ
        invalid = [{**ask, f: v} for f, v in [
            ('mod', 'surplus'), ('amount', 5000), ('term', 'day'), ('goal', ['bad']),
            ('evidence', []), ('evidence', ask['evidence']+ask['evidence']),
            ('model', 'other'), ('version', 'old')]]
        for k, v in [('amount', 9700), ('code', 'private'), ('stressUsedPct', 110),
                     ('badLossBp', -1), ('optionBp', 501), ('feeBp', float('nan')),
                     ('feeBp', 12.345), ('feeBp', True), ('feeBp', 10**410)]:
            invalid.append(dict(ask, evidence=[dict(ask['evidence'][0], **{k: v}), ask['evidence'][1]]))
        for value in invalid:
            assert submit(value)['ok'] is False
        assert not checks
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            for reply in pool.map(submit, [ask]*4):
                assert reply == records[0]['replies'][0]
        assert len(checks) == 1
        for record in records:
            for i in range(2):
                assert submit(original(record, i)) == record['replies'][i]
        assert len(checks) == 10
        fetch('gpt-key', {'key': ''})
        assert not fetch('gpt-status')['configured'] and not submit(ask)['ok']
        assert fetch('gpt-key', {'key': test_key})['configured']
        assert submit(ask)['ok'] and len(checks) == 11
        base_reply = response_for(records[0]['replies'][0])
        bad = [Reply({'error': test_key}, s) for s in [302, 401, 403, 404, 429, 500]]
        bad += [Reply(dict(base_reply, **{k: v})) for k, v in [
            ('model', 'gpt-unknown'), ('error', test_key), ('status', 'incomplete'),
            ('output', []), ('output', [None]), ('output', base_reply['output']*2)]]
        raw = json.loads(base_reply['output'][-1]['content'][0]['text'])
        duplicate = json.dumps(raw)[:-1] + ',"factor":"quality"}'
        contradicted = dict(raw)
        contradicted[raw['choice']] = dict.fromkeys(g.AXES, 0)
        for part in [{'type': 'refusal'}, {'type': 'output_text', 'text': 'bad'},
                     {'type': 'output_text', 'text': duplicate},
                     {'type': 'output_text', 'text': json.dumps(contradicted)}]+[
                {'type': 'output_text', 'text': json.dumps(dict(raw, **{k: v}))}
                for k, v in [('choice', 'Z'), ('factor', 'other'), ('A', {}), ('A', dict(raw['A'], safety=5)),
                             ('B', dict(raw['B'], quality=True)), ('name', test_key)]]:
            bad.append(Reply(dict(base_reply, output=[dict(type='message', role='assistant', content=[part])])))
        for reply in bad:
            g._infer.cache_clear()
            with patch.object(g.requests.Session, 'post', return_value=reply):
                assert not submit(ask)['ok']
        with patch.object(g.requests.Session, 'post', side_effect=g.requests.Timeout(test_key)):
            assert not submit(ask)['ok']
        assert not fetch('gpt-key', {'key': ''})['configured']
        with patch.dict(g._ENV, {'openai': g.connection('openai', test_key)}):
            assert fetch('gpt-status')['source'] == 'environment'
            assert submit(ask)['ok']
        g._infer.cache_clear()
        trial = dict(D=100, S=100, K=100, r=0, dividend=0, side='call', sigma=.2)
        a = fetch('american-value', trial)
        b = fetch('american-value', dict(trial, D=25, sigma=.4))
        assert abs(a['C']-4.17441245) < .0008 and abs(a['C']-b['C']) < .0001
        assert abs(a['theta']*4-b['theta']) < .00002 and abs(a['dayChange']-a['theta']) > .00001
        for side in ['call', 'put']:
            k = dict(trial, D=29, sigma=.1682, S=723.41, K=705, r=.0436, dividend=.011, side=side)
            v = fetch('american-value', k)
            tomorrow = fetch('american-value', dict(k, D=28))
            assert abs(v['dayChange']-(tomorrow['C']-v['C'])) < 1e-6
            assert v['C'] >= max(0, (1 if side == 'call' else -1)*(k['S']-k['K']))-1e-6
        for bad_val in [dict(trial, r=1), dict(trial, S=0), dict(trial, D=1.2), dict(trial, id='test')]:
            fetch('american-value', bad_val, 400)
        print('GPT transport replay: 5 anonymized pairs. Key lifecycle, caching, invalid responses, network failures, local isolation and American repricing passed.')
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == '__main__':
    with patch.object(g.requests.Session, 'post', simulated):
        run()
