import httpx
import pytest
from fastapi.testclient import TestClient
from backend.app import compact_workout, consolidate_exercises, create_app
from backend.tests.test_api import response

TEXT = '''我输入数字的格式默认是组次数重量，重量单位是kg，你自己识别
硬拉1*3*176
硬拉4*5*146
暂停卧推4*5*113
潘德雷划船4*8*110
高位下拉4*8*85
水平拉4*9*80
山羊挺身4*8*70'''


def test_expands_all_sets_and_merges_exact_names_without_mutation():
    raw = compact_workout(TEXT)
    merged = consolidate_exercises(raw)
    assert len(raw) == 7 and len(merged) == 6
    assert sum(len(e.sets) for e in merged) == 25
    assert [(s.load.value, s.reps, s.position) for s in merged[0].sets] == [(176, 3, 1), *[(146, 5, i) for i in range(2, 6)]]
    assert all(s.sourceText in TEXT and s.load.unit == 'kg' for e in merged for s in e.sets)
    assert len(raw[0].sets) == 1


@pytest.mark.parametrize('separator', ['*', '×', 'x', 'X'])
def test_separators_decimal_zero_and_explicit_unit(separator):
    raw = compact_workout('组数×次数×重量，单位kg\n面拉2'+separator+'10'+separator+'12.5lb\n面拉1'+separator+'3'+separator+'0')
    merged = consolidate_exercises(raw)
    assert [(s.load.value, s.load.unit, s.reps) for s in merged[0].sets] == [(12.5, 'lb', 10), (12.5, 'lb', 10), (0, 'kg', 3)]


@pytest.mark.parametrize('text', [
    '硬拉4*5*146', '组数×次数×重量\n硬拉4*5*146', '重量×次数×组数，kg\n硬拉146*5*4',
    '组数×次数×重量，kg\n硬拉0*5*146', '组数×次数×重量，kg\n硬拉501*5*146',
    '组数×次数×重量，kg\n硬拉4*0*146', '组数×次数×重量，kg\n硬拉4*5*146\n另外有一组不记得重量',
    '组数×次数×重量，kg或lb\n硬拉4*5*146',
])
def test_ambiguous_or_partial_blocks_fall_back_to_existing_ai(text):
    assert compact_workout(text) is None


def test_api_repairs_underexpanded_duplicate_actions_from_explicit_source():
    raw = compact_workout(TEXT)
    value = {'exercises': [e.model_dump() for e in raw], 'unresolved': ['组数不确定'], 'warnings': []}
    for e in value['exercises']:
        e['sets'] = e['sets'][:1]
        e['regionIds'] = ['lower_back']
    with TestClient(create_app(key='synthetic-key', model='test', transport=httpx.MockTransport(lambda r: httpx.Response(200, json=response(value))))) as c:
        r = c.post('/api/v1/parse-workout', json={'requestId': 'compact-fixture', 'text': TEXT})
        assert r.status_code == 200
        data = r.json()
        assert data['promptVersion'] == 'parse-v6-original'
        assert len(data['exercises']) == 6
        assert sum(len(e['sets']) for e in data['exercises']) == 25
        assert len(data['exercises'][0]['sets']) == 5
        assert data['exercises'][0]['regionIds'] == ['lower_back']
        assert data['unresolved'] == []


def test_merge_preserves_kinds_statuses_regions_and_separate_variants():
    raw = compact_workout('组数次数重量 kg\n硬拉1*3*176\n硬拉1*5*146\n罗马尼亚硬拉1*8*60')
    raw[0].sets[0].kind = 'warmup'
    raw[1].sets[0].status = 'skipped'
    raw[0].regionIds = ['lower_back']
    raw[1].regionIds = ['glutes']
    merged = consolidate_exercises(raw)
    assert len(merged) == 2
    assert merged[0].regionIds == ['lower_back', 'glutes']
    assert merged[0].sets[0].kind == 'warmup'
    assert merged[0].sets[1].status == 'skipped'


@pytest.mark.parametrize('status', ['planned', 'skipped'])
def test_compact_block_does_not_turn_noncompleted_groups_into_completed(status):
    raw = compact_workout(TEXT)
    for e in raw:
        for s in e.sets:
            s.status = status
    value = {'exercises': [e.model_dump() for e in raw], 'unresolved': [], 'warnings': []}
    with TestClient(create_app(key='synthetic-key', model='test', transport=httpx.MockTransport(lambda r: httpx.Response(200, json=response(value))))) as c:
        data = c.post('/api/v1/parse-workout', json={'requestId': 'status-check', 'text': TEXT}).json()
        assert len(data['exercises']) == 6
        assert all(s['status'] == status for e in data['exercises'] for s in e['sets'])
