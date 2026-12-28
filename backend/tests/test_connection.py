import json
import os
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import ParseOutput, create_app
from backend.configuration import persist_config

SECRET = "test-key-not-a-real-credential"
HEADERS = {"origin": "http://127.0.0.1:8000", "x-musclering-setup": "1"}


def transport(code=200, transform=None):
    def handle(request):
        assert request.url == "https://api.deepseek.com/responses"
        body = json.loads(request.content)
        assert SECRET not in json.dumps(body)
        text = json.loads(body["input"])["rawText"]
        assert text == "卧推20kg×12、30kg×8、40kg×5、50kg×3，总重量"
        value = {"exercises": [{"rawName": "卧推", "exerciseId": None, "regionIds": ["chest", "triceps"],
                   "sets": [{"position": i + 1, "kind": "unknown", "status": "completed", "load": {
                     "value": w, "unit": "kg", "basis": "total_external", "implementCount": None},
                     "reps": r, "sourceText": text} for i, (w, r) in enumerate([(20, 12), (30, 8), (40, 5), (50, 3)])]}],
                 "unresolved": [], "warnings": []}
        if transform: transform(value)
        return httpx.Response(code, json={"status": "completed", "output": [{"type": "message", "content": [
          {"type": "output_text", "text": json.dumps(value)}]}]})
    return httpx.MockTransport(handle)


def connect(client, **kwargs):
    return client.post('/api/v1/ai/connect', json={"apiKey": SECRET, "model": "test-model"}, **kwargs)


def test_connection_verifies_four_sets_then_persists_secret_only_server_side(tmp_path):
    path = tmp_path / '.env'
    path.write_text('# User comment\nOTHER_OPTION=keep\nOPENAI_API_KEY="old"\nOPENAI_MODEL="old"\n')
    with TestClient(create_app(key='', model='', transport=transport(), config_path=path)) as client:
        result = connect(client, headers=HEADERS)
        assert result.status_code == 200 and result.json()['sampleSetCount'] == 4
        assert SECRET not in result.text
        health = client.get('/api/v1/health')
        assert health.json()['aiVerified'] is True and SECRET not in health.text
        assert 'OTHER_OPTION=keep' in path.read_text() and '# User comment' in path.read_text()
        assert path.read_text().count('DEEPSEEK_API_KEY=') == 1
        assert 'OPENAI_API_KEY="old"' in path.read_text()
        assert 'OPENAI_MODEL="old"' in path.read_text()
        assert SECRET in path.read_text()
        assert path.stat().st_mode & 0o777 == 0o600
        # Live service state updates immediately, without a process restart.
        parse = client.post('/api/v1/parse-workout', json={'requestId': 'probe', 'text': '卧推20kg×12、30kg×8、40kg×5、50kg×3，总重量'})
        assert parse.status_code == 200
        assert parse.json()['exercises'][0]['regionIds'] == ['chest', 'triceps']


def test_failed_connection_preserves_previous_configuration_and_does_not_echo_key(tmp_path):
    path = tmp_path / '.env'; path.write_text('unchanged')
    with TestClient(create_app(key='previous-key', model='previous-model', transport=transport(401), config_path=path)) as client:
        response = connect(client, headers=HEADERS)
        assert response.status_code == 400 and SECRET not in response.text
        assert path.read_text() == 'unchanged'
        assert client.get('/api/v1/health').json()['model'] == 'previous-model'


@pytest.mark.parametrize('headers', [{}, {'origin': 'https://evil.example', 'x-musclering-setup': '1'}, {'origin': 'http://127.0.0.1:8000'}])
def test_setup_requires_allowed_origin_and_custom_header(tmp_path, headers):
    path = tmp_path / '.env'
    with TestClient(create_app(key='', model='', transport=transport(), config_path=path)) as client:
        assert connect(client, headers=headers).status_code == 403
    assert not path.exists()


def test_atomic_config_write_failure_keeps_original_and_cleans_temporary(tmp_path, monkeypatch):
    path = tmp_path / '.env'; path.write_text('original')
    def fail(*args): raise OSError('injected failure')
    monkeypatch.setattr(os, 'replace', fail)
    with pytest.raises(OSError): persist_config(path, SECRET, 'model')
    assert path.read_text() == 'original' and list(tmp_path.iterdir()) == [path]


def test_schema_requires_every_field_and_rejects_fake_regions():
    schema = ParseOutput.model_json_schema()
    for value in [schema, *schema['$defs'].values()]:
        if value.get('type') == 'object':
            assert value['additionalProperties'] is False
            assert set(value['required']) == set(value['properties'])
    assert 'front_delt' not in schema['$defs']['DraftExercise']['properties']['regionIds']['items']['enum']


@pytest.mark.parametrize('case', ['missing_set', 'wrong_unit', 'wrong_reps'])
def test_probe_checks_real_four_group_contract_before_persisting(tmp_path, case):
    def transform(value):
        groups = value['exercises'][0]['sets']
        if case == 'missing_set': groups.pop()
        elif case == 'wrong_unit': groups[0]['load']['unit'] = 'lb'
        else: groups[0]['reps'] = 99
    path = tmp_path / '.env'
    with TestClient(create_app(key='', model='', transport=transport(transform=transform), config_path=path)) as client:
        response = connect(client, headers=HEADERS)
        assert response.status_code == 422 and SECRET not in response.text
        assert client.get('/api/v1/health').json()['aiConfigured'] is False
    assert not path.exists()
