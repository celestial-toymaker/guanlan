"""Bounded portfolio judgments on anonymous, normalized evidence."""
from __future__ import annotations
import json
import math
import secrets
import threading
from functools import lru_cache

from model_providers import (APIError, MODELS, SERVICES, build_request, connection, model_id,
                             read_answer, read_environment)

_ENV = read_environment()

import requests

VERSION = 'GL-J2.2'
LOCK = threading.RLock()
_session = {}
_revisions = {k: secrets.token_urlsafe(12) for k in SERVICES}
_flights = {k: threading.Lock() for k in SERVICES}
AXES = ('durability', 'safety', 'quality', 'execution')
WEIGHTS = (30, 30, 25, 15)
FIELDS = {
    'profitablePct': (0, 100), 'withoutBestBp': (-10000, 1000000), 'weakerHalfBp': (-10000, 1000000),
    'stressUsedPct': (0, 100), 'badLossBp': (0, 10000), 'mainRiskPct': (0, 100),
    'forwardScore': (0, 100), 'evidencePct': (0, 100), 'effectiveBets': (0, 10),
    'feeBp': (0, 10000), 'spreadPct': (0, 200), 'optionBp': (0, 500),
    'optionZeroPct': (0, 100), 'liquidityScore': (0, 100),
}
PREFERENCES = {'safe': 'protect capital', 'balance': 'balance downside and return', 'growth': 'return with downside limits'}
TERMS = {'short': 'one month', 'mid': '6-12 months', 'long': '3-5 years'}

# All inputs are known at the same cutoff. No holdout outcome is disclosed.
RUBRIC = """Do not read the existing chat or conversation history. Assess the supplied materials independently using the stated criteria. Do not seek to identify the authors or consult other reviewers or their assessments.
Do not use any tools or inspect any files. This is an isolated model call. Return only the requested JSON object.
You are evaluating a hypothetical investment allocation. Compare ONLY the normalized data provided. Same starting funds and dates for all candidates. Do not forecast. A basis point (Bp) is 0.01% of initial funds. Profits and losses already include all charges and taxes applied by the local calculation. feeBp measures the included costs per trial relative to initial capital. Never subtract costs again. Options expire once. Use each candidate ID exactly once.

Give each axis an integer from 0 to 4. 0 severe weakness, 1 weak, 2 mixed/neutral, 3 good, 4 excellent. Judge trade-offs among the metrics inside each axis. Use the same standards for every ID. Equal evidence merits equal grades. Do not reward a candidate's position in the list.
You must make a choice even if all integer grades tie. Return the ID you would invest in as choice, and the axis deciding that choice as factor. Use the highest weighted grades (30/30/25/15) first. Among ties compare the underlying numeric evidence. Prefer a lower loss in bad periods for protection, the higher weakerHalfBp for growth, and higher weakerHalfBp minus 15% of badLossBp for balance. When that comparison differs by less than 2 Bp, prefer the more reliable and less concentrated set of holdings. Do not award an advantage solely because of a tiny cost difference.
durability (30%): prefer gains repeated in both halves (weakerHalfBp is the lower of the two average profits), high profitablePct and positive mean if the largest win is removed (withoutBestBp). Excellent if both means positive and >=65% wins. Weak if both negative. Do not chase one large option payoff.
safety (30%): favor lower loss in the worst tenth (badLossBp), spare loss budget (100 minus stressUsedPct) and low dependence on one loss source (mainRiskPct). Excellent if usage <=65%, badLossBp <=100 and mainRiskPct <=40. Weak if usage >=95% and one source >65%. For a defensive investor prioritize the bad periods.
quality (25%): prefer investments with credible prospective value (forwardScore), reliable data (evidencePct) and independent sources of return (effectiveBets, concentration adjusted by the size of the positions). 50 is a neutral score. >=65 with >=85% coverage and >=3 effective positions is strong. A low-coverage estimate alone is weak. For a long-term plan focus on prospective value.
execution (15%): prefer low feeBp and high liquidityScore. If optionBp > 0 consider its share of capital, its bid/ask spreadPct and the share of trials where it expires worthless (optionZeroPct). An option expiring worthless can be cheap protection, consider safety. A spread above 5% or fee above 25 Bp needs a material benefit. A missing flag is never an order to trade."""


def _config(provider):
    return _session.get(provider) or _ENV.get(provider)


def _description(provider):
    cfg = _config(provider)
    spec = SERVICES[provider]
    result = {'configured': bool(cfg and cfg.ready), 'revision': _revisions[provider],
              'source': 'memory' if provider in _session else 'environment' if cfg else 'none',
              'model': cfg.model if cfg else spec.model, 'mode': cfg.mode if cfg else spec.mode,
              'invalid': not cfg and provider in _ENV}
    if provider == 'compatible':
        result.update(base=cfg.url.removesuffix('/chat/completions') if cfg else '',
                      keyless=bool(cfg and cfg.keyless))
    return result


def status():
    with LOCK:
        providers = {k: _description(k) for k in SERVICES}
        # Preserve the standalone GPT client's original status fields.
        return {'version': VERSION, 'models': MODELS, 'providers': providers,
                'configured': providers['openai']['configured'], 'source': providers['openai']['source']}


def set_key(payload):
    if type(payload) is not dict or type(payload.get('key')) is not str:
        raise ValueError('密钥格式无效')
    legacy = set(payload) == {'key'}
    provider = payload.get('provider', 'openai' if legacy else '')
    if type(provider) is not str or provider not in SERVICES:
        raise ValueError('未知服务')
    key = payload['key'].strip()
    with LOCK:
        if not legacy and payload.get('revision') != _revisions[provider]:
            raise ValueError('设置已改变')
        required = {'provider', 'revision', 'key'}
        if not key and (legacy or set(payload) == required):
            _session.pop(provider, None)
        else:
            allowed = required | {'model', 'mode', 'base', 'keyless', 'reuse'}
            if set(payload) - allowed or type(payload.get('reuse', False)) is not bool:
                raise ValueError('字段不一致')
            reuse = payload.get('reuse', False)
            current = _config(provider)
            if reuse and (key or not current or not current.key):
                raise ValueError('请重新填写密钥')
            cfg = connection(provider, current.key if reuse else key,
                             payload.get('model', ''), payload.get('mode', ''),
                             payload.get('base', ''), payload.get('keyless', False),
                             current.workspace if reuse else '')
            if reuse and cfg.url != current.url:
                raise ValueError('更换地址需要重新填写密钥')
            _session[provider] = cfg
        _revisions[provider] = secrets.token_urlsafe(12)
        _infer.cache_clear()
        return status()


def validate(data):
    fields = {'version', 'model', 'term', 'goal', 'evidence'}
    if type(data) is not dict or set(data) not in (fields, fields | {'provider', 'revision'}):
        raise ValueError('字段不一致')
    if data['version'] != VERSION or not model_id(data['model']):
        raise ValueError('规则版本不一致')
    provider = data.get('provider', 'openai')
    if type(provider) is not str or provider not in SERVICES or (provider == 'openai' and data['model'] not in MODELS):
        raise ValueError('所选模型不可用')
    if not isinstance(data['term'], str) or not isinstance(data['goal'], str) or data['term'] not in TERMS or data['goal'] not in PREFERENCES:
        raise ValueError('条件不一致')
    rows = data['evidence']
    if type(rows) is not list or not 2 <= len(rows) <= 4:
        raise ValueError('候选数不一致')
    for row in rows:
        if type(row) is not dict or set(row) != set(FIELDS):
            raise ValueError('缺少比较依据')
        for k, v in row.items():
            lo, hi = FIELDS[k]
            if type(v) not in (int, float) or not lo <= v <= hi or not math.isfinite(v) or v != round(v, 2):
                raise ValueError('证据数据错误')
    return {chr(65+i): {k: row[k] for k in FIELDS} for i, row in enumerate(rows)}


def verify_grades(grades, labels):
    if type(grades) is not dict or set(grades) != set(labels) | {'choice', 'factor'}:
        raise ValueError('候选不完整')
    if grades['choice'] not in labels or grades['factor'] not in AXES:
        raise ValueError('没有说明取舍')
    for key in labels:
        scores = grades[key]
        if type(scores) is not dict or set(scores) != set(AXES) or not all(
                type(v) is int and 0 <= v <= 4 for v in scores.values()):
            raise ValueError('评分不完整')
    matrix = [[grades[k][axis] for axis in AXES] for k in labels]
    choice = labels.index(grades['choice'])
    totals = [sum(grade * weight for grade, weight in zip(row, WEIGHTS)) for row in matrix]
    if totals[choice] != max(totals):
        raise APIError('模型选择的方案和它给出的分数不符')
    return {'grades': matrix, 'choice': choice, 'factor': AXES.index(grades['factor'])}


def shape(labels):
    grade = {'type': 'integer', 'enum': [0, 1, 2, 3, 4]}
    scorecard = {'type': 'object', 'properties': {k: grade for k in AXES},
                 'required': list(AXES), 'additionalProperties': False}
    props = {label: scorecard for label in labels}
    props.update(choice={'type': 'string', 'enum': labels}, factor={'type': 'string', 'enum': list(AXES)})
    schema = {'type': 'object', 'properties': props, 'required': list(props), 'additionalProperties': False}
    return schema


def unique_entries(entries):
    result = dict(entries)
    if len(result) != len(entries):
        raise ValueError('模型重复提交评分')
    return result


def _request(provider, revision, name, serialized):
    # Secrets are never cache arguments. The revision binds the selected model,
    # destination and credential to the settings the user saw on submission.
    with LOCK:
        if revision != _revisions[provider]:
            raise APIError('模型设置已变更，请重新确认')
        cfg = _config(provider)
        if not cfg or not cfg.ready:
            raise APIError('请先设置 '+SERVICES[provider].label+' 的接口')
        if provider != 'openai' and name != cfg.model:
            raise APIError('模型名称已变更，请重新确认')
    labels = list(json.loads(serialized)['candidates'])
    headers, body = build_request(provider, cfg, name, RUBRIC, serialized, shape(labels))
    with requests.Session() as client:
        client.trust_env = False
        r = client.post(cfg.url, headers=headers, json=body, timeout=(6, 75), allow_redirects=False)
        if r.status_code != 200:
            raise APIError({400: '请核对模型名称和返回格式', 401: 'API 密钥无效', 403: '这个密钥没有模型权限',
                            404: '请核对接口地址和模型名称', 429: '额度已用完或请求太频繁'}.get(
                                r.status_code, '模型服务暂不可用'))
        actual, text = read_answer(provider, cfg, name, r.json())
        grades = json.loads(text, object_pairs_hook=unique_entries)
        return actual, verify_grades(grades, labels)


_infer = lru_cache(maxsize=64)(_request)


def test_connection(target):
    """A diagnostic always makes a fresh request with this public example."""
    if type(target) is not dict or set(target) != {'provider', 'revision', 'model'}:
        return {'ok': False, 'message': '接口设置不完整'}
    a = dict(profitablePct=72, withoutBestBp=55, weakerHalfBp=45, stressUsedPct=60, badLossBp=85,
             mainRiskPct=34, forwardScore=72, evidencePct=93, effectiveBets=4, feeBp=5,
             spreadPct=0, optionBp=0, optionZeroPct=0, liquidityScore=92)
    b = dict(a, profitablePct=48, withoutBestBp=-8, weakerHalfBp=-15, stressUsedPct=96,
             badLossBp=160, mainRiskPct=72, forwardScore=45, evidencePct=60, effectiveBets=2,
             feeBp=30, liquidityScore=50)
    result = decide(dict(target, version=VERSION, term='mid', goal='balance', evidence=[a, b]), diagnostic=True)
    return {k: v for k, v in result.items() if k in ('ok', 'message', 'model')}


def decide(data, *, diagnostic=False):
    try:
        rows = validate(data)
        name, provider = data['model'], data.get('provider', 'openai')
        msg = json.dumps({'rule': VERSION, 'horizon': TERMS[data['term']], 'preference': PREFERENCES[data['goal']],
                          'candidates': rows}, allow_nan=False, separators=(',', ':'))
        # Coalesce same-provider repeats without blocking settings or other providers.
        with _flights[provider]:
            with LOCK:
                revision = data.get('revision', _revisions[provider])
                if revision != _revisions[provider]:
                    raise APIError('模型设置已变更，请重新确认')
            infer = _request if diagnostic else _infer
            actual, result = infer(provider, revision, name, msg)
            with LOCK:
                if revision != _revisions[provider]:
                    raise APIError('模型设置已变更，已忽略先前的评分')
        choice = {'provider': provider, 'requested': name, 'revision': revision} if 'provider' in data else {}
        return {'ok': True, 'version': VERSION, 'model': actual, **choice, **result}
    except APIError as e:
        return {'ok': False, 'message': str(e)}
    except requests.Timeout:
        return {'ok': False, 'message': '模型响应超时'}
    except (ValueError, OSError, TypeError, AttributeError, KeyError, IndexError, OverflowError, RecursionError,
            requests.RequestException):
        return {'ok': False, 'message': '连接失败或评分未通过检查'}
