"""Exercise all vendor protocols without contacting vendors or reading keys."""
from __future__ import annotations

import json
import os
import secrets
import sys
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model_providers import SERVICES, endpoint, matches_model, read_environment

for spec in SERVICES.values():
    os.environ.pop(spec.variable, None)
os.environ.pop('GUANLAN_COMPAT_NO_KEY', None)
import gpt_investor as g
import server
from gpt import records, original, response_for, Reply

KEYS = {provider: 'sk-test-'+secrets.token_urlsafe(28) for provider in SERVICES}
EXTRA = {'openrouter': {'model': 'vendor/sample:free'},
         'compatible': {'model': 'local/model:7b', 'base': 'https://gateway.example/api/v1/'}}
QUESTION = original(records[0], 0)
RATING = records[0]['replies'][0]
RAW = response_for(RATING)['output'][-1]['content'][0]['text']
LABELS = list(g.validate(QUESTION))
EXPECTED = {k: RATING[k] for k in ('grades', 'choice', 'factor')}
URLS = {'openai': 'https://api.openai.com/v1/responses',
        'deepseek': 'https://api.deepseek.com/chat/completions',
        'gemini': 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        'claude': 'https://api.anthropic.com/v1/messages',
        'openrouter': 'https://openrouter.ai/api/v1/chat/completions',
        'compatible': 'https://gateway.example/api/v1/chat/completions'}


@contextmanager
def serving(handler):
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server_instance:
        worker = threading.Thread(target=server_instance.serve_forever, daemon=True)
        worker.start()
        try:
            yield 'http://127.0.0.1:'+str(server_instance.server_port)
        finally:
            server_instance.shutdown()
            worker.join()


def safe(obj):
    assert not any(key in str(obj) for key in KEYS.values())


def configure(provider, **kwargs):
    payload = dict(provider=provider, revision=g.status()['providers'][provider]['revision'],
                   key=KEYS[provider], **EXTRA.get(provider, {}))
    return {**payload, **kwargs}


def ask(provider):
    info = g.status()['providers'][provider]
    return dict(QUESTION, provider=provider, revision=info['revision'], model=info['model'])


def answer(provider, model, raw=RAW):
    if provider == 'openai':
        result = response_for(RATING)
        result['model'] = model
        result['output'][-1]['content'][0]['text'] = raw
        return result
    if provider == 'claude':
        return dict(type='message', role='assistant', model=model, stop_reason='end_turn',
                    content=[{'type': 'thinking'}, {'type': 'text', 'text': raw}])
    return {'model': model, 'choices': [{'finish_reason': 'stop', 'message': {'role': 'assistant', 'content': raw}}]}


def transport(provider, mode, called):
    def post(session, url, *, headers, json, timeout, allow_redirects):
        assert url == URLS[provider] and not allow_redirects
        assert not session.trust_env and session.verify and timeout == (6, 75)
        assert json['model'] == ask(provider)['model']
        invoked = json['model']
        safe(json)
        assert all(k not in str(headers) for p, k in KEYS.items() if p != provider)
        if provider == 'claude':
            assert headers['x-api-key'] == KEYS[provider] and headers['anthropic-version'] == '2026-10-21'
            assert 'Authorization' not in headers
            assert json['system'] == g.RUBRIC
            assert json['output_config']['format']['schema'] == g.shape(LABELS)
        else:
            assert headers == {'Authorization': 'Bearer '+KEYS[provider]}
        if provider == 'openai':
            assert json['instructions'] == g.RUBRIC and not json['store']
            raw = json['input']
        else:
            raw = json['messages'][-1]['content']
            assert json['max_tokens'] == 2400
            if provider != 'claude':
                instruction = json['messages'][0]['content']
                assert instruction.startswith(g.RUBRIC)
                if mode == 'schema':
                    fmt = json['response_format']
                    assert fmt['type'] == 'json_schema' and fmt['json_schema']['strict']
                    assert fmt['json_schema']['schema'] == g.shape(LABELS)
                else:
                    assert 'JSON Schema' in instruction
                    if mode == 'json':
                        assert json['response_format'] == {'type': 'json_object'}
                    else:
                        assert 'response_format' not in json
                if provider in ('deepseek', 'gemini'):
                    assert json['reasoning_effort'] == 'low'
                if provider == 'openrouter' and mode != 'prompt':
                    assert json['provider']['require_parameters'] is True
        data = __import__('json').loads(raw)
        assert set(data) == {'horizon', 'preference', 'candidates', 'rule'}
        assert data['candidates'] == g.validate(QUESTION)
        assert all(len(v) == 14 for v in data['candidates'].values())
        called.append(provider)
        actual = {'deepseek': 'deepseek-v4.1-flash-1214', 'openrouter': 'vendor/sample',
                  'gemini': 'models/'+invoked}.get(provider, invoked)
        return Reply(answer(provider, actual, '```json\n'+RAW+'\n```' if mode == 'prompt' else RAW))
    return post


def exercise(base):
    def request(path, payload=None, status=200):
        req = Request(base+'/api/'+path, None if payload is None else json.dumps(payload).encode(),
                      headers={'Origin': base, 'X-Vista': server.TOKEN, 'Content-Type': 'application/json'})
        try:
            with urlopen(req, timeout=5) as r:
                assert r.status == status and r.headers['Cache-Control'] == 'no-store'
                raw = r.read()
                safe(raw)
                return json.loads(raw)
        except HTTPError as error:
            assert status == error.code
            safe(error.read())

    def setkey(payload, status=200):
        return request('gpt-key', payload, status)

    def submit(payload):
        return request('portfolio-judge', payload)

    called = []
    with patch.object(g.requests.Session, 'post', side_effect=AssertionError('settings must not use the network')):
        st = request('gpt-status')
        assert set(st['providers']) == set(SERVICES)
        assert not any(d['configured'] for d in st['providers'].values())
        for provider in SERVICES:
            st = setkey(configure(provider))
            assert st['providers'][provider]['source'] == 'memory'
        assert all(d['configured'] for d in st['providers'].values())
        # No config or stale tab may substitute a key, address or model at inference.
        for bad in [{'model': 'unknown'}, {'revision': 'outdated'}, {'provider': ['a']},
                    {'provider': 'fake'}, {'key': 'sk-1'}, {'base': URLS['deepseek']}, {'amount': 100}]:
            assert not submit({**ask('gemini'), **bad})['ok']
        for bad in [{'provider': ['a']}, {'provider': 'fake'}, {'base': 'https://elsewhere.example'},
                    {'model': '<script>'}, {'model': KEYS['openai']}, {'mode': 'prompt'},
                    {'key': 'key\ninjection'}, {'keyless': True}, {'unknown': True},
                    {'revision': 'old'}, {'model': []}, {'reuse': 1}]:
            setkey({**configure('deepseek'), **bad}, 400)
        for url in ('http://vendor.example/v1', 'file:///tmp/x', 'https://example.com@host/v1',
                    'https://example.com#key', 'https://example.com?key=abc', 'https://example.com/../v1',
                    'https://example.com/v1/%2f', 'https://example.com:70000/v1', 'http://localhost.invalid',
                    'http://127.0.0.1:8888@evil.example', 'http://[::1]not-local.example:8080/api',
                    'https://x.invalid/\\api', 'https://169.254.169.254/v1', 'https://example.com/sk-secret'):
            setkey(configure('compatible', base=url), 400)
        setkey(configure('compatible', key='', base='https://remote.example', keyless=True), 400)
        setkey(configure('compatible', key='', base='https://elsewhere.example', reuse=True), 400)
        assert endpoint('http://[::1]:8080/v1', True) == 'http://[::1]:8080/v1/chat/completions'
        assert endpoint(URLS['compatible']+'/') == URLS['compatible']
        assert matches_model('openrouter', 'vendor/sample:free', 'vendor/sample:free')
        assert matches_model('openrouter', 'vendor/sample:free', 'vendor/sample')
        assert not matches_model('openrouter', 'vendor/sample:free', 'other/sample')
        assert not matches_model('gemini', 'abc', 'abc-extra')
    for provider in SERVICES:
        for mode in (('schema', 'json', 'prompt') if provider in EXTRA else (SERVICES[provider].mode,)):
            config = configure(provider, mode=mode)
            setkey(config)
            setkey(config, 400)
            question = ask(provider)
            before = len(called)
            with patch.object(g.requests.Session, 'post', transport(provider, mode, called)):
                result = submit(question)
                assert result['ok'], (provider, result)
                assert result['provider'] == provider and result['requested'] == question['model']
                assert result['revision'] == question['revision']
                assert all(result[k] == v for k, v in EXPECTED.items())
                assert result == submit(question)
            assert len(called) == before+1
        # Test invalid responses even with valid HTTP status.
        model = question['model']
        malformed = [answer(provider, 'wrong-model'), answer(provider, model, RAW+' extra'),
                     answer(provider, model, RAW[:-1]+',"choice":"A"}'), answer(provider, model, KEYS[provider]),
                     {'model': model, 'error': KEYS[provider]}, {'model': model, 'choices': []}]
        if provider == 'claude':
            malformed += [{**answer(provider, model), 'stop_reason': 'max_tokens'},
                          {**answer(provider, model), 'content': [{'type': 'tool_use'}]}]
        elif provider != 'openai':
            for bad in ['length', 'content_filter', 'tool_calls']:
                broken = answer(provider, model)
                broken['choices'][0]['finish_reason'] = bad
                malformed.append(broken)
            for field in ('refusal', 'tool_calls'):
                broken = answer(provider, model)
                broken['choices'][0]['message'][field] = KEYS[provider]
                malformed.append(broken)
        g._infer.cache_clear()
        for response in [Reply(body) for body in malformed]+[Reply(KEYS[provider], 302), Reply({}, 401)]:
            with patch.object(g.requests.Session, 'post', return_value=response):
                assert not submit(question)['ok']
        with patch.object(g.requests.Session, 'post', side_effect=g.requests.Timeout(KEYS[provider])):
            assert not submit(question)['ok']
        clear = dict(provider=provider, key='', revision=question['revision'])
        assert not setkey(clear)['providers'][provider]['configured']
        assert not submit(question)['ok']
    assert len(called) == 10
    # A click on "test" must check the live credential even after a previous
    # successful test. No portfolio, amount or browser fields may be included.
    setkey(configure('deepseek'))
    target = {k: ask('deepseek')[k] for k in ('provider', 'model', 'revision')}
    demo = json.dumps(dict(A=dict.fromkeys(g.AXES, 4), B=dict.fromkeys(g.AXES, 2), choice='A', factor='safety'))
    with patch.object(g.requests.Session, 'post', return_value=Reply(answer('deepseek', target['model'], demo))) as send:
        assert not request('test-model', dict(target, evidence=[1, 2]))['ok']
        assert not request('test-model', dict(target, amount=4))['ok']
        assert not send.called
        for _ in range(2):
            assert request('test-model', target) == {'ok': True, 'model': target['model']}
        assert send.call_count == 2
        data = json.loads(send.call_args.kwargs['json']['messages'][-1]['content'])
        assert list(data['candidates']) == ['A', 'B']
        assert data['candidates']['A']['profitablePct'] == 72
        assert data['candidates']['B']['profitablePct'] == 48
    print('Six providers, 10 transport/format combinations, strict result validation, key isolation, stale requests and error handling passed.')


class Gateway(BaseHTTPRequestHandler):
    requests_received = []

    def log_message(self, *args):
        pass

    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.requests_received.append((self.path, self.headers.get('Authorization'), req))
        raw = json.dumps(answer('compatible', req['model'])).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


def direct_gateway():
    with serving(Gateway) as local:
        for keyless in (True, False):
            key = '' if keyless else KEYS['compatible']
            st = g.set_key(configure('compatible', base=local+'/v1', keyless=keyless, key=key))
            safe(st)
            assert not st['configured'] and st['providers']['compatible']['configured']
            assert g.decide(ask('compatible'))['ok']
            path, auth, body = Gateway.requests_received[-1]
            assert path == '/v1/chat/completions'
            assert auth == (None if keyless else 'Bearer '+key)
            assert body['model'] == EXTRA['compatible']['model']
            assert 'response_format' not in body
        previous = ask('compatible')
        g.set_key(configure('compatible', key='', base=local+'/v1', model='sample-v2', mode='json', reuse=True))
        assert not g.decide(previous)['ok']
        assert g.decide(ask('compatible'))['ok']
        path, auth, body = Gateway.requests_received[-1]
        assert auth and body['model'] == 'sample-v2' and body['response_format']['type'] == 'json_object'
        assert len(Gateway.requests_received) == 3
    print('OpenAI-compatible local gateway: real HTTP, no-key opt-in, Bearer, format switch and model change passed.')


def check_environment():
    settings = {v.variable: KEYS[k] for k, v in SERVICES.items()}
    settings.update(OPENROUTER_MODEL='vendor/sample', GUANLAN_COMPAT_MODEL='local/model',
                    GUANLAN_COMPAT_BASE_URL='https://gateway.example/v1', ANTHROPIC_WORKSPACE_ID='wrkspc_test')
    with patch.dict(os.environ, settings, clear=True):
        env = read_environment()
        assert all(env[k].ready and env[k].key == KEYS[k] for k in SERVICES)
        assert not os.environ
        safe(env)
        with patch.dict(g._ENV, env, clear=True), patch.dict(g._session, {}, clear=True):
            assert all(v['source'] == 'environment' for v in g.status()['providers'].values())
            cn = g._ENV['claude']
            assert g.build_request('claude', cn, cn.model, g.RUBRIC, '{}', {})[0]['anthropic-workspace-id'] == 'wrkspc_test'
            g.set_key(configure('gemini', model='sample'))
            assert g.status()['providers']['gemini']['source'] == 'memory'
            assert g.status()['providers']['openrouter']['source'] == 'environment'
            g.set_key(dict(provider='gemini', revision=ask('gemini')['revision'], key=''))
            assert g.status()['providers']['gemini']['source'] == 'environment'
    with patch.dict(os.environ, {'GUANLAN_COMPAT_NO_KEY': '1', 'GUANLAN_COMPAT_BASE_URL': 'https://example.com',
                                 'GUANLAN_COMPAT_MODEL': 'x'}, clear=True):
        assert read_environment()['compatible'] is None
    with patch.dict(os.environ, {'OPENROUTER_API_KEY': KEYS['openrouter']}, clear=True):
        partial = read_environment()
        with patch.dict(g._ENV, partial, clear=True):
            assert not g.status()['providers']['openrouter']['configured']
            result = g.set_key(configure('openrouter', reuse=True, key=''))
            assert result['providers']['openrouter']['configured']
            safe(result)
            g.set_key({'key': '', 'revision': ask('openrouter')['revision'], 'provider': 'openrouter'})
    print('Environment-provided credentials and temporary overrides passed.')


if __name__ == '__main__':
    check_environment()
    with serving(server.Handler) as here:
        exercise(here)
    direct_gateway()
