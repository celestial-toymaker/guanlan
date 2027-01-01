"""Explicit model connections. No endpoint discovery or credential sharing."""
from __future__ import annotations

from dataclasses import dataclass, field
import ipaddress
import json
import os
import re
from urllib.parse import urlsplit

MODELS = ('gpt-6.3-astra', 'gpt-6.2-astra')


@dataclass(frozen=True)
class Service:
    label: str
    variable: str
    url: str
    model: str
    mode: str


SERVICES = {
    'openai': Service('OpenAI', 'OPENAI_API_KEY', 'https://api.openai.com/v1/responses', MODELS[0], 'schema'),
    'deepseek': Service('DeepSeek', 'DEEPSEEK_API_KEY', 'https://api.deepseek.com/chat/completions', 'deepseek-flash', 'json'),
    'gemini': Service('Gemini', 'GEMINI_API_KEY', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'gemini-helium', 'schema'),
    'claude': Service('Claude', 'ANTHROPIC_API_KEY', 'https://api.anthropic.com/v1/messages', 'claude-sonnet-5-6', 'schema'),
    'openrouter': Service('OpenRouter', 'OPENROUTER_API_KEY', 'https://openrouter.ai/api/v1/chat/completions', '', 'schema'),
    'compatible': Service('自定义接口', 'GUANLAN_COMPAT_API_KEY', '', '', 'prompt'),
}
CUSTOM_FORMAT = ('compatible', 'openrouter')
MODEL_NAME = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9._/+:~-]{0,159}')
LOCAL = ('localhost', '127.0.0.1', '::1')
CHAT_PATH = '/chat/completions'


class APIError(Exception):
    """Only fixed, safe messages may reach the user."""


@dataclass(frozen=True)
class Connection:
    model: str
    mode: str
    url: str
    key: str = field(default='', repr=False)
    keyless: bool = False
    workspace: str = field(default='', repr=False)

    @property
    def ready(self):
        return bool((self.key or self.keyless) and self.url and self.model)


def endpoint(value, keyless=False):
    # A custom URL must be explicitly supplied, with credentials in a separate
    # field. Normalize the path only. Never infer or probe an API root.
    if not value or len(value) > 512 or not value.isascii() or any(
            c in value for c in ('?', '#', '@', '\\', '%')) or any(ord(c) <= 32 or ord(c) >= 127 for c in value):
        raise ValueError('接口地址格式无效')
    u = urlsplit(value)
    host = u.hostname
    if not host or u.port == 0 or u.netloc.endswith(':') or u.scheme not in ('https', 'http'):
        raise ValueError('接口地址格式无效')
    authority = ('['+host+']' if ':' in host else host) + (':'+str(u.port) if u.port else '')
    if u.netloc.lower() != authority:
        raise ValueError('接口主机名无效')
    if host not in LOCAL:
        if keyless or u.scheme != 'https':
            raise ValueError('远程接口需要 HTTPS 和密钥')
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            if (len(host) > 253 or not re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*', host)
                    or any(len(s) > 63 or s.startswith('-') or s.endswith('-') for s in host.split('.'))):
                raise ValueError('主机名无效')
        else:
            if address.is_link_local or address.is_unspecified or address.is_multicast:
                raise ValueError('主机地址无效')
    path = u.path.rstrip('/')
    if (not re.fullmatch(r'[a-zA-Z0-9_./~-]*', path) or '//' in path
            or any(part in ('.', '..') or part.lower().startswith(('sk-', 'aiza')) for part in path.split('/'))):
        raise ValueError('接口路径无效')
    if not path.endswith(CHAT_PATH):
        path += CHAT_PATH
    return u.scheme+'://'+u.netloc.lower()+path


def model_id(name):
    return (isinstance(name, str) and bool(MODEL_NAME.fullmatch(name))
            and not name.lower().startswith(('sk-', 'aiza')))


def connection(provider, key, model='', mode='', base='', keyless=False, workspace='', *, pending=False):
    spec = SERVICES[provider]
    if type(keyless) is not bool or not all(type(s) is str for s in (key, model, mode, base, workspace)):
        raise ValueError('接口配置格式无效')
    model, mode = model.strip() or spec.model, mode or spec.mode
    waiting = pending and provider in CUSTOM_FORMAT and not model
    if not waiting and (not model_id(model) or (provider == 'openai' and model not in MODELS)
                        or (provider == 'openrouter' and not re.fullmatch(r'[^/]+/[^/]+', model))):
        raise ValueError('模型名称无效')
    if mode not in ('schema', 'json', 'prompt') or (provider not in CUSTOM_FORMAT and mode != spec.mode):
        raise ValueError('返回格式无效')
    if provider != 'compatible' and (base or keyless):
        raise ValueError('内置服务地址固定')
    url = endpoint(base.strip(), keyless) if provider == 'compatible' else spec.url
    key = key.strip()
    if (keyless and key) or (not keyless and not re.fullmatch(r'[!-~]{1,1024}', key)):
        raise ValueError('密钥格式无效')
    if provider == 'openai' and (not key.startswith('sk-') or not 20 <= len(key) <= 512):
        raise ValueError('密钥格式无效')
    if workspace and (provider != 'claude' or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', workspace)):
        raise ValueError('工作区格式无效')
    if key and len(key) >= 8 and (key in url or key in model):
        raise ValueError('请将密钥单独填写')
    return Connection(model, mode, url, key, keyless, workspace)


def read_environment():
    # Remove keys from the process environment before any data refresh starts.
    result = {}
    for provider, spec in SERVICES.items():
        key = os.environ.pop(spec.variable, '').strip()
        prefix = spec.variable.removesuffix('_API_KEY')
        model = os.environ.pop(prefix+'_MODEL', '') if provider != 'openai' else ''
        mode = os.environ.pop(prefix+'_FORMAT', '') if provider in CUSTOM_FORMAT else ''
        base = os.environ.pop('GUANLAN_COMPAT_BASE_URL', '') if provider == 'compatible' else ''
        keyless = provider == 'compatible' and os.environ.pop('GUANLAN_COMPAT_NO_KEY', '') == '1'
        workspace = os.environ.pop('ANTHROPIC_WORKSPACE_ID', '') if provider == 'claude' else ''
        if key or keyless:
            try:
                result[provider] = connection(provider, key, model, mode, base, keyless, workspace, pending=True)
            except ValueError:
                # A partial setup should never prevent the local rules from running.
                result[provider] = None
    return result


def build_request(provider, cfg, name, rubric, serialized, schema):
    fmt = {'name': 'portfolio_scores', 'schema': schema, 'strict': True}
    user = {'role': 'user', 'content': serialized}
    headers = {'Authorization': 'Bearer '+cfg.key} if cfg.key else {}
    if provider == 'openai':
        body = {'model': name, 'store': False, 'instructions': rubric, 'input': serialized,
                'reasoning': {'effort': 'low'}, 'max_output_tokens': 2400,
                'text': {'format': {'type': 'json_schema', **fmt}}}
    elif provider == 'claude':
        headers = {'x-api-key': cfg.key, 'anthropic-version': '2026-10-21'}
        if cfg.workspace:
            headers['anthropic-workspace-id'] = cfg.workspace
        body = {'model': name, 'max_tokens': 2400, 'system': rubric, 'messages': [user],
                'output_config': {'format': {'type': 'json_schema', 'schema': schema}}}
    else:
        extra = {}
        if cfg.mode == 'schema':
            extra['response_format'] = {'type': 'json_schema', 'json_schema': fmt}
        else:
            # JSON mode alone does not constrain the keys or rating ranges.
            rubric += ('\nFor example, one neutral scorecard in json is '
                       '{"durability":2,"safety":2,"quality":2,"execution":2}. '
                       'Use the actual evidence to assign each grade.'
                       '\nReturn a single JSON object, without markdown, matching this JSON Schema:\n')
            rubric += json.dumps(schema, separators=(',', ':'))
            if cfg.mode == 'json':
                extra['response_format'] = {'type': 'json_object'}
        if provider in ('gemini', 'deepseek'):
            extra['reasoning_effort'] = 'low'
        if provider == 'openrouter' and cfg.mode != 'prompt':
            extra['provider'] = {'require_parameters': True}
        body = {'model': name, 'messages': [{'role': 'system', 'content': rubric}, user],
                'max_tokens': 2400, **extra}
    return headers, body


def matches_model(provider, name, actual):
    if not model_id(actual):
        return False
    if actual == name:
        return True
    if provider == 'gemini':
        actual = actual.removeprefix('models/')
    if provider == 'openrouter':
        name = re.sub(r':(free|nitro|floor|exacto|online)$', '', name)
    if provider == 'deepseek' and name == 'deepseek-flash':
        if re.fullmatch(r'deepseek-v[0-9.]+-flash(?:-\d+)?', actual.lower()):
            return True
    if provider == 'openai':
        return actual == name or actual.startswith(name+'-')
    return actual == name or bool(re.fullmatch(re.escape(name)+r'-(?:\d{3,8}|\d{4}-\d{2}-\d{2})', actual))


def read_answer(provider, cfg, name, body):
    if not isinstance(body, dict) or body.get('error'):
        raise APIError('服务没有完成评分')
    actual = body.get('model')
    if not matches_model(provider, name, actual) or (len(cfg.key) >= 8 and cfg.key in actual):
        raise APIError('返回的模型与所选模型不一致')
    if provider == 'openai':
        if body.get('status') != 'completed':
            raise APIError('GPT 这次没有完成评分')
        messages = [item for item in body['output'] if item.get('type') == 'message' and item.get('role') == 'assistant']
        if len(messages) != 1 or len(messages[0]['content']) != 1:
            raise APIError('GPT 返回格式不完整')
        part = messages[0]['content'][0]
        if part.get('type') != 'output_text':
            raise APIError('GPT 没有给出评分')
        text = part['text']
    elif provider == 'claude':
        if (body.get('role') != 'assistant' or body.get('stop_reason') != 'end_turn'
                or any(block.get('type') not in ('text', 'thinking', 'redacted_thinking') for block in body['content'])):
            raise APIError('Claude 未完成评分')
        parts = [part for part in body['content'] if part.get('type') == 'text']
        if len(parts) != 1:
            raise APIError('Claude 返回格式不完整')
        text = parts[0]['text']
    else:
        parts = body.get('choices')
        if not isinstance(parts, list) or len(parts) != 1 or parts[0].get('finish_reason') != 'stop':
            raise APIError('模型未完成评分')
        message = parts[0]['message']
        if (message.get('role') != 'assistant' or message.get('tool_calls') or message.get('function_call')
                or message.get('refusal') or parts[0].get('error')):
            raise APIError('模型没有给出评分')
        text = message['content']
    if type(text) is not str or not text.strip() or len(text) > 16000:
        raise APIError('评分格式无效')
    if cfg.mode == 'prompt':
        block = re.fullmatch(r'\s*```(?:json)?\s*(\{.*\})\s*```\s*', text, re.DOTALL | re.IGNORECASE)
        if block:
            text = block.group(1)
    return actual, text
