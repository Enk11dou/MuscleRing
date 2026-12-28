import copy
import json
import httpx
import pytest
from fastapi.testclient import TestClient
from backend.app import create_app
from backend.sheet import SheetRequest,Command,Operation,Change,patches,SheetError,Ambiguous


def table():
    return [{'id':'bench','rawName':'卧推','sets':[{'id':f'b{i}','weight':'40','unit':'kg','reps':'10','rpe':'','notes':'保留原备注','status':'completed'} for i in range(1,4)]},{'id':'row','rawName':'划船','sets':[{'id':'r1','weight':'50','unit':'kg','reps':'12','rpe':'8','notes':'','status':'completed'}]}]
def req(text='卧推第一组改为20kg',exercises=None):return SheetRequest(requestId='test',text=text,mode='record',exercises=table() if exercises is None else exercises)
def operation(**extra):
    return {'kind':'update','exerciseName':'卧推','occurrence':None,'positions':[1],'changes':[{'field':'weight','value':'20','evidence':'卧推第一组改为20kg'}],'text':None,'evidence':'卧推第一组改为20kg',**extra}
def command(op=None):return Command(operations=[Operation(**(op or operation()))],unresolved=[])
def envelope(value):return {'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':json.dumps(value,ensure_ascii=False)}]}]}
def parsed(text='引体向上3组每组12次'):
    return {'exercises':[{'rawName':'引体向上','exerciseId':None,'regionIds':['lats'],'sets':[{'position':i+1,'kind':'unknown','status':'completed','load':{'value':None,'unit':None,'basis':'bodyweight','implementCount':None},'reps':12,'sourceText':text} for i in range(3)]}],'unresolved':[],'warnings':[],'corrections':[]}

def test_exact_patch_preserves_snapshot():
    data=req();before=data.model_dump();p,a=patches(data,command());assert a==[]
    assert p==[{'kind':'update','exerciseId':'bench','setId':'b1','field':'weight','before':'40','value':'20'}]
    assert data.model_dump()==before

@pytest.mark.parametrize('field,value,evidence', [('rpe','11','卧推第一组RPE改11'),('reps','8.5','卧推第一组改8.5次'),('weight','99','卧推第一组改20kg'),('reps','20','卧推第一组改20kg'),('weight',None,'卧推第一组改20kg')])
def test_bad_values_cannot_patch(field,value,evidence):
    with pytest.raises(SheetError):patches(req(evidence),command(operation(evidence=evidence,changes=[{'field':field,'value':value,'evidence':evidence}])))

def test_wrong_position_blocked():
    with pytest.raises(SheetError):patches(req(),command(operation(positions=[2])))
def test_duplicate_name_requires_selection():
    data=req();data.exercises.append(data.exercises[0].model_copy(update={'id':'bench2','sets':[data.exercises[0].sets[0].model_copy(update={'id':'b4'})]}))
    with pytest.raises(Ambiguous):patches(data,command())
    data.selectedExerciseId='bench2';p,_=patches(data,command());assert p[0]['setId']=='b4'
def test_vague_target_does_not_pick_first():
    with pytest.raises(Ambiguous):patches(req(),command(operation(exerciseName=None)))
def test_last_group_reps_and_note():
    text='卧推最后一组改8次，备注很吃力'
    p,_=patches(req(text),command(operation(positions=[-1],evidence=text,changes=[{'field':'reps','value':'8','evidence':text},{'field':'notes','value':'很吃力','evidence':text}])))
    assert [x['field'] for x in p]==['reps','notes'];assert all(x['setId']=='b3' for x in p)
def test_delete_is_explicit_and_no_overlap():
    text='删除卧推第一组';op=operation(kind='delete_set',evidence=text,changes=[])
    p,_=patches(req(text),command(op));assert p[0]['kind']=='delete_set'
    with pytest.raises(SheetError):patches(req(),command(operation(kind='delete_set',changes=[])))
def test_new_action_source_cannot_be_invented():
    with pytest.raises(SheetError):patches(req(),command(operation(kind='append',text='深蹲100kg10次')))

def events(client,data):
    r=client.post('/api/v1/workout-sheet',json=data.model_dump(),headers={'X-MuscleRing-Browser-Debug':'1'})
    assert r.status_code==200,r.text
    return [json.loads(line) for line in r.text.splitlines()]
def test_stream_edit_and_request_owned_debug():
    seen=[]
    def handle(r):seen.append(json.loads(r.content));return httpx.Response(200,json=envelope(command().model_dump()))
    with TestClient(create_app(key='secret-key',model='fixture',transport=httpx.MockTransport(handle),allow_setup=False,browser_debug=True)) as c:
        ev=events(c,req());assert [e['type'] for e in ev]==['phase','phase','result','debug']
        assert len(ev[2]['patches'])==1;assert 'secret-key' not in json.dumps(ev)
        assert json.loads(seen[0]['input'])['text']==req().text
        assert c.get('/api/v1/debug/records').status_code==404

def test_record_partial_information_and_retired_plan_rejection():
    text='引体向上3组每组12次'
    with TestClient(create_app(key='test',model='fixture',transport=httpx.MockTransport(lambda r:httpx.Response(200,json=envelope(parsed(text)))))) as c:
        data=req(text,[])
        retired=data.model_copy(update={'mode':'plan'})
        assert c.post('/api/v1/workout-sheet',json=retired.model_dump()).status_code==422
        ev=events(c,data)
        final=next(e for e in ev if e['type']=='result');assert len(final['additions'])==1
        assert all(s['status']=='completed' and s['load']['value'] is None for s in final['additions'][0]['exercise']['sets'])
        assert any(e['type']=='preview' for e in ev)

def test_stream_ambiguous_has_no_result():
    data=req();data.exercises.append(data.exercises[0].model_copy(update={'id':'bench2','sets':[data.exercises[0].sets[0].model_copy(update={'id':'b4'})]}))
    with TestClient(create_app(key='x',model='fixture',transport=httpx.MockTransport(lambda r:httpx.Response(200,json=envelope(command().model_dump()))))) as c:
        ev=events(c,data);assert any(e['type']=='clarification' for e in ev);assert not any(e['type']=='result' for e in ev)

def test_retry_invalid_value_then_error_no_patch():
    calls=[];bad=command(operation(changes=[{'field':'weight','value':'200','evidence':req().text}])).model_dump()
    def handle(r):calls.append(r);return httpx.Response(200,json=envelope(bad))
    with TestClient(create_app(key='x',model='fixture',transport=httpx.MockTransport(handle))) as c:
        ev=events(c,req());assert len(calls)==2;assert ev[-1]['type']=='error';assert not any(e['type']=='result' for e in ev)

def test_local_diagnostics_capture_stream(tmp_path):
    with TestClient(create_app(key='x',model='fixture',debug_path=tmp_path/'debug.sqlite',transport=httpx.MockTransport(lambda r:httpx.Response(200,json=envelope(command().model_dump())))),client=('127.0.0.1',50000)) as c:
        events(c,req());logs=c.get('/api/v1/debug/records',headers={'X-MuscleRing-Debug':'1'}).json();assert len(logs['records'])==1

def test_model_invented_target_name_without_user_name_requires_selection():
    data=req("第一组改成20kg")
    with pytest.raises(Ambiguous):patches(data,command(operation(evidence=data.text,changes=[{"field":"weight","value":"20","evidence":data.text}])))
