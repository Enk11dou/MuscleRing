import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic_ai.models.test import TestModel as AgentTestModel

from backend.agent_lab import build_agent, LabState, LabDeps, NewExercise, SetValues, Sheet
from backend.app import create_app


def test_agent_append_roles_and_rename():
    agent = build_agent(AgentTestModel(), integrated=True)
    tools = {name: tool.function for name, tool in agent._function_toolset.tools.items()}
    deps = LabDeps(LabState(sheet=Sheet(mode='record')), record_only=True)
    ctx = SimpleNamespace(deps=deps)
    ex = NewExercise(name='单臂下拉', region_ids=['lats','biceps'], secondary_ids=['biceps'], sets=[SetValues(reps=8)])
    tools['add_exercise'](ctx,ex)
    item = deps.state.sheet.exercises[0]
    assert item.secondary_ids == ['biceps']
    tools['rename_exercise'](ctx,item.id,'腿举')
    assert deps.state.sheet.exercises[0].secondary_ids is None


@pytest.mark.parametrize('primary,secondary,expected', [
    (['lats'],['biceps'],200), ([],[],200), (['chest'],['chest'],502),
    (['shoulders'],['shoulder_side'],502), ([],['abs'],502), (['invented'],[],502)])
def test_roles_only_send_name_and_validate(primary,secondary,expected):
    def provider(request):
        assert json.loads(json.loads(request.content)['input']) == {'name':'单臂下拉'}
        text=json.dumps({'primary':primary,'secondary':secondary})
        return httpx.Response(200,json={'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':text}]}]})
    headers={'origin':'http://localhost:8000','x-musclering-ai':'1'}
    with TestClient(create_app(key='mock',model='mock',transport=httpx.MockTransport(provider))) as c:
        path='/api/v1/exercise-roles'
        assert c.post(path,json={'name':'单臂下拉'}).status_code==403
        assert c.post(path,json={'name':'单臂下拉','history':[]},headers=headers).status_code==422
        assert c.post(path,json={'name':'单臂下拉'},headers=headers).status_code==expected
