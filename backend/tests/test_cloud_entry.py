import base64

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.cloud_entry import create_cloud_app
from backend.tests.test_api import TEXT, response

PASSWORD = 'synthetic-trial-password-123'
KEY = 'synthetic-provider-secret'
ORIGIN = 'https://musclering.example.test'
SETTINGS = {'MUSCLERING_PUBLIC_ORIGIN': ORIGIN, 'MUSCLERING_TRIAL_PASSWORD': PASSWORD,
            'DEEPSEEK_API_KEY': KEY, 'DEEPSEEK_MODEL': 'deepseek-flash'}
AUTH = {'Authorization': 'Basic ' + base64.b64encode(f'musclering:{PASSWORD}'.encode()).decode()}


def client(settings=None, transport=None):
    return TestClient(create_cloud_app(settings=SETTINGS if settings is None else settings, transport=transport), base_url=ORIGIN)


@pytest.mark.parametrize('change', [{ 'MUSCLERING_TRIAL_PASSWORD': '' },
    {'MUSCLERING_TRIAL_PASSWORD': 'short'}, {'MUSCLERING_PUBLIC_ORIGIN': ''},
    {'MUSCLERING_PUBLIC_ORIGIN': 'http://example.test'}, {'MUSCLERING_PUBLIC_ORIGIN': 'https://*.test'},
    {'MUSCLERING_PUBLIC_ORIGIN': 'https://example.test/path'},
    {'MUSCLERING_PUBLIC_ORIGIN': 'https://username:password@example.test'}])
def test_cloud_settings_fail_closed(change):
    with pytest.raises(ValueError):
        create_cloud_app(settings={**SETTINGS, **change})


def test_cloud_password_protects_shell_assets_and_apis_without_echoing_secrets():
    c = client()
    for path in ['/', '/assets/example.js', '/api/v1/health', '/api/docs', '/.env', '/backend/app.py']:
        r = c.get(path, headers={'x-cloudbase-context': 'synthetic-cloud-credential'})
        assert r.status_code == 401
        assert 'Basic' in r.headers['www-authenticate']
        assert r.headers['cache-control'] == 'no-store'
        for secret in [PASSWORD, KEY, 'synthetic-cloud-credential']:
            assert secret not in r.text
    for auth in ['Basic !!!', 'Basic ' + base64.b64encode(b'no-colon').decode(), 'Bearer secret',
                 'Basic ' + base64.b64encode(b'musclering:wrong').decode()]:
        assert c.get('/api/v1/health', headers={'Authorization': auth}).status_code == 401
    assert c.get('/healthz').json() == {'ok': True}
    assert c.get('/healthz', headers={'x-cloudbase-context': 'never-echo'}).json() == {'ok': True}
    assert c.post('/healthz').status_code == 401
    assert c.get('/api/v1/health', headers=AUTH).json()['setupAllowed'] is False
    assert c.get('/api/v1/health', headers={**AUTH, 'Host': 'evil.test'}).status_code == 400


def test_cloud_setup_and_unlisted_origins_blocked_even_with_correct_password():
    c = client()
    r = c.post('/api/v1/ai/connect', headers={**AUTH, 'Origin': ORIGIN, 'X-MuscleRing-Setup': '1'},
               json={'apiKey': 'fake-key', 'model': 'deepseek-flash'})
    assert r.status_code == 403
    r = c.post('/api/v1/parse-workout', headers={**AUTH, 'Origin': 'https://evil.test', 'X-MuscleRing-AI': '1'},
               json={'requestId': 'trial', 'text': TEXT})
    assert r.status_code == 403
    assert c.get('/api/docs', headers=AUTH).status_code == 404
    assert c.get('/openapi.json', headers=AUTH).status_code == 404
    for path in ['/.env', '/backend/app.py', '/requirements-cloud.txt']:
        assert c.get(path, headers=AUTH).status_code == 404


def test_cloud_parse_keeps_all_groups_and_does_not_forward_credentials():
    def provider(request):
        assert request.headers['authorization'] == 'Bearer ' + KEY
        assert 'x-cloudbase-context' not in request.headers
        assert PASSWORD not in request.content.decode()
        return httpx.Response(200, json=response())
    c = client(transport=httpx.MockTransport(provider))
    r = c.post('/api/v1/parse-workout', headers={**AUTH, 'Origin': ORIGIN, 'X-MuscleRing-AI': '1',
               'x-cloudbase-context': 'synthetic-platform-secret'}, json={'requestId': 'trial', 'text': TEXT})
    assert r.status_code == 200
    assert len(r.json()['exercises'][0]['sets']) == 4
    assert all(secret not in r.text for secret in [PASSWORD, KEY, 'synthetic-platform-secret'])


def test_explicit_public_access_keeps_private_paths_and_setup_closed():
    c = client(settings={**SETTINGS, 'MUSCLERING_PUBLIC_ACCESS': 'true', 'MUSCLERING_TRIAL_PASSWORD': ''})
    health = c.get('/api/v1/health')
    assert health.status_code == 200
    assert health.json()['aiConfigured'] is True
    assert health.json()['setupAllowed'] is False
    assert 'www-authenticate' not in health.headers
    assert c.get('/healthz').json() == {'ok': True}
    assert c.get('/', headers={'Host': 'evil.test'}).status_code == 400
    for path in ['/.env', '/backend/app.py', '/openapi.json']:
        assert c.get(path).status_code == 404
    assert c.post('/api/v1/ai/connect', headers={'Origin': ORIGIN, 'X-MuscleRing-Setup': '1'},
                  json={'apiKey': 'fake-key', 'model': 'deepseek-flash'}).status_code == 403
    assert c.post('/api/v1/parse-workout', headers={'Origin': 'https://evil.test', 'X-MuscleRing-AI': '1'},
                  json={'requestId': 'trial', 'text': TEXT}).status_code == 403


def test_public_access_parse_without_password_preserves_all_sets():
    c = client(settings={**SETTINGS, 'MUSCLERING_PUBLIC_ACCESS': 'true', 'MUSCLERING_TRIAL_PASSWORD': ''},
               transport=httpx.MockTransport(lambda request: httpx.Response(200, json=response())))
    r = c.post('/api/v1/parse-workout', headers={'Origin': ORIGIN, 'X-MuscleRing-AI': '1'},
               json={'requestId': 'public-trial', 'text': TEXT})
    assert r.status_code == 200
    assert len(r.json()['exercises'][0]['sets']) == 4


def test_cloud_agent_enabled_but_local_lab_and_setup_remain_closed():
    c = client(settings={**SETTINGS, 'MUSCLERING_PUBLIC_ACCESS': 'true', 'DEEPSEEK_API_KEY': ''})
    assert c.get('/api/v1/health').json()['workoutAgent'] is True
    assert c.get('/api/v1/workout-agent').json()['available'] is True
    assert c.get('/api/v1/agent-lab').status_code == 404
    assert c.post('/api/v1/workout-agent', headers={'Origin': 'https://evil.test', 'X-MuscleRing-AI': '1'}, json={}).status_code == 403
    assert c.post('/api/v1/workout-agent', headers={'Origin': ORIGIN, 'X-MuscleRing-AI': '1'}, json={}).status_code == 503


def test_cloud_agent_stream_contains_only_request_owned_sanitized_debug(monkeypatch):
    from ag_ui.core import RunStartedEvent, RunFinishedEvent, EventType
    from backend import agent_lab
    async def run_stream(self, **kwargs):
        yield RunStartedEvent(type=EventType.RUN_STARTED, thread_id='t', run_id='r')
        yield RunFinishedEvent(type=EventType.RUN_FINISHED, thread_id='t', run_id='r')
    monkeypatch.setattr(agent_lab.AGUIAdapter, 'run_stream', run_stream)
    c = client(settings={**SETTINGS, 'MUSCLERING_PUBLIC_ACCESS': 'true'})
    payload={'threadId':'t','runId':'r','state':{},'messages':[{'id':'m','role':'user','content':'卧推40kg10次'}], 'tools':[], 'context':[], 'forwardedProps':{}}
    headers={'Origin':ORIGIN,'X-MuscleRing-AI':'1','X-MuscleRing-Browser-Debug':'1','x-cloudbase-context':'platform-secret'}
    r=c.post('/api/v1/workout-agent',json=payload,headers=headers)
    assert r.status_code==200
    assert 'musclering_debug' in r.text
    assert r.text.index('musclering_debug') < r.text.index('RUN_FINISHED')
    for secret in [KEY,PASSWORD,'platform-secret']:
        assert secret not in r.text
    del headers['X-MuscleRing-Browser-Debug']
    assert 'musclering_debug' not in c.post('/api/v1/workout-agent',json=payload,headers=headers).text
