"""Local spike contract tests: real Pydantic AI tools, no paid model requests."""
import json
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
pytest.importorskip('pydantic_ai')
from pydantic_ai import ModelRetry
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.models.test import TestModel
from pydantic_ai.messages import ModelResponse, ToolCallPart, TextPart
from backend.agent_lab import build_agent, LabState, LabDeps, SetValues, SetEdit, NewExercise
from backend.app import create_app


def tools():
    agent=build_agent(TestModel())
    return {name:tool.function for name,tool in agent._function_toolset.tools.items()}


def setup():
    funcs=tools();deps=LabDeps(LabState());ctx=SimpleNamespace(deps=deps)
    funcs['create_sheet'](ctx,'plan','测试',[NewExercise(name='卧推',sets=[SetValues(weight=40,unit='kg',reps=10,notes='保留备注') for _ in range(4)]),NewExercise(name='划船',sets=[SetValues(weight=30,unit='kg',reps=8)])])
    return funcs,LabDeps(deps.state)


def test_exact_field_and_turn_undo():
    f,d=setup();ctx=SimpleNamespace(deps=d);before=d.state.sheet.model_dump();id=d.state.sheet.exercises[0].sets[0].id
    f['update_sets'](ctx,[SetEdit(set_id=id,values=SetValues(weight=20))])
    changed=d.state.sheet.model_dump();assert changed['exercises'][0]['sets'][0]=={**before['exercises'][0]['sets'][0],'weight':20}
    assert changed['exercises'][1]==before['exercises'][1]
    f['rename_exercise'](ctx,d.state.sheet.exercises[0].id,'哑铃卧推')
    # Two tool calls in a single turn undo as one operation.
    f['undo_last_turn'](SimpleNamespace(deps=LabDeps(d.state)))
    assert d.state.sheet.model_dump()==before


def test_append_and_delete_preserve_remaining_ids():
    f,d=setup();ctx=SimpleNamespace(deps=d);e=d.state.sheet.exercises[0];ids=[s.id for s in e.sets]
    f['append_sets'](ctx,e.id,[SetValues(weight=40,unit='kg',reps=3),SetValues(weight=50,unit='kg',reps=10)])
    assert [s.id for s in d.state.sheet.exercises[0].sets[:4]]==ids
    f['delete_sets'](ctx,[s.id for s in d.state.sheet.exercises[0].sets[-2:]])
    assert [s.id for s in d.state.sheet.exercises[0].sets]==ids


def test_invalid_targets_atomic_and_replace_forbidden():
    f,d=setup();ctx=SimpleNamespace(deps=d);before=d.state.model_dump()
    with pytest.raises(ModelRetry):f['update_sets'](ctx,[SetEdit(set_id=d.state.sheet.exercises[0].sets[0].id,values=SetValues(reps=8)),SetEdit(set_id='missing',values=SetValues(reps=8))])
    assert d.state.model_dump()==before
    with pytest.raises(ModelRetry):f['create_sheet'](ctx,'record','覆盖',[])
    with pytest.raises(ModelRetry):f['delete_sets'](ctx,['missing'])
    assert d.state.model_dump()==before


@pytest.mark.asyncio
async def test_framework_tool_loop_recovers_from_invalid_id():
    f,d=setup();id=d.state.sheet.exercises[0].sets[0].id;calls=0
    def model(messages,info):
        nonlocal calls
        calls+=1
        if calls==1:return ModelResponse(parts=[ToolCallPart('update_sets',{'edits':[{'set_id':'missing','values':{'weight':20}}]},tool_call_id='bad')])
        if calls==2:
            assert '不存在' in str(messages[-1])
            return ModelResponse(parts=[ToolCallPart('update_sets',{'edits':[{'set_id':id,'values':{'weight':20}}]},tool_call_id='good')])
        return ModelResponse(parts=[TextPart('已修改')])
    agent=build_agent(FunctionModel(model));out=await agent.run('第一组改20kg',deps=d)
    assert out.output=='已修改' and calls==3
    assert d.state.sheet.exercises[0].sets[0].weight==20
    assert d.state.sheet.exercises[0].sets[1].weight==40


def test_local_gate_and_disabled_by_default(monkeypatch):
    monkeypatch.delenv('MUSCLERING_AGENT_LAB',raising=False)
    with TestClient(create_app(key='test')) as c:assert c.get('/api/v1/agent-lab').status_code==404
    monkeypatch.setenv('MUSCLERING_AGENT_LAB','1')
    with TestClient(create_app(key='test',allow_setup=False)) as c:assert c.get('/api/v1/agent-lab').status_code==404
    with TestClient(create_app(key='test')) as c:
        assert c.get('/api/v1/agent-lab').json()['storage']=='temporary'
        assert c.post('/api/v1/agent-lab',json={}).status_code==403
        r=c.post('/api/v1/agent-lab',headers={'origin':'http://127.0.0.1:8000','x-musclering-ai':'1'},json={})
        assert r.status_code==422


def test_integrated_endpoint_is_local_only_and_history_context_validated(monkeypatch):
    monkeypatch.setenv('MUSCLERING_WORKOUT_AGENT','1')
    with TestClient(create_app(key='test',allow_setup=False)) as c:
        assert c.get('/api/v1/workout-agent').status_code==404
        assert c.get('/api/v1/health').json()['workoutAgent'] is False
    with TestClient(create_app(key='test')) as c:
        assert c.get('/api/v1/health').json()['workoutAgent'] is True
        assert c.get('/api/v1/workout-agent').json()['storage']=='draft'
        assert c.post('/api/v1/workout-agent',json={}).status_code==403
        base={'threadId':'t','runId':'r','state':LabState().model_dump(),'messages':[{'id':'m','role':'user','content':'记录'}],'tools':[],'context':[],'forwardedProps':{'history':'invalid'}}
        assert c.post('/api/v1/workout-agent',json=base,headers={'origin':'http://127.0.0.1:8000','x-musclering-ai':'1'}).status_code==422


def test_integrated_record_only_tools_and_rename_boundaries():
    agent=build_agent(TestModel(),integrated=True)
    f={name:tool.function for name,tool in agent._function_toolset.tools.items()}
    from backend.agent_lab import Sheet
    d=LabDeps(LabState(sheet=Sheet(mode='record')),record_only=True);ctx=SimpleNamespace(deps=d)
    assert 'read_history' not in f
    before=d.state.model_dump()
    with pytest.raises(ModelRetry):
        f['create_sheet'](ctx,'plan','plan',[NewExercise(name='bench',sets=[SetValues(reps=10)])])
    assert d.state.model_dump()==before
    f['create_sheet'](ctx,'record','record',[NewExercise(name='bench',region_ids=['chest'],sets=[SetValues(weight=40,unit='kg',reps=10)])])
    e=d.state.sheet.exercises[0]
    assert e.sets[0].status=='completed'
    before=d.state.model_dump()
    with pytest.raises(ModelRetry):f['update_sets'](ctx,[SetEdit(set_id=e.sets[0].id,values=SetValues(status='planned'))])
    assert d.state.model_dump()==before
    f['rename_exercise'](ctx,e.id,'squat')
    assert d.state.sheet.exercises[0].region_ids==[]
    assert d.state.sheet.exercises[0].sets[0].weight==40
    before=d.state.model_dump()
    with pytest.raises(ModelRetry):f['update_session'](ctx,'2026-02-31',None)
    assert d.state.model_dump()==before


def test_retired_advice_routes_and_history_rejected(monkeypatch):
    from backend.agent_lab import Sheet
    monkeypatch.setenv('MUSCLERING_WORKOUT_AGENT','1')
    headers={'origin':'http://127.0.0.1:8000','x-musclering-ai':'1'}
    with TestClient(create_app(key='test')) as c:
        for path in ['/api/v1/training-advice','/api/v1/suggest-next']:
            assert path not in c.get('/openapi.json').json()['paths']
            assert c.post(path,json={},headers=headers).status_code in {404,405}
        base={'threadId':'t','runId':'r','state':LabState(sheet=Sheet(mode='record')).model_dump(),'messages':[{'id':'m','role':'user','content':'record'}],'tools':[],'context':[],'forwardedProps':{'history':[]}}
        assert c.post('/api/v1/workout-agent',json=base,headers=headers).status_code==422
        base['forwardedProps']={};base['state']=LabState().model_dump()
        assert c.post('/api/v1/workout-agent',json=base,headers=headers).status_code==422
