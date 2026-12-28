import copy,json
import httpx,pytest
from fastapi.testclient import TestClient
from backend.app import create_app
from backend.workout_candidates import extract_candidates
from backend.tests.test_ai_debug import reply,D

def pairs(c):return [[(s['load']['value'],s['load']['unit'],s['reps']) for s in e['sets']] for e in c['entries']]
@pytest.mark.parametrize('text,expected',[
 ('飞鸟4组10kg开始',[[(10,'kg',None),(None,None,None),(None,None,None),(None,None,None)]]),
 ('卧推40kg3组每组10次',[[(40,'kg',10)]*3]),
 ('深蹲三组，每组十次，40公斤',[[(40,'kg',10)]*3]),
 ('面拉0kg两组，每组10次',[[(0,'kg',10)]*2]),
 ('面拉20kg10次，空重量3次',[[(20,'kg',10),(None,None,3)]]),
 ('平板支撑3组，每组30秒',[[(None,None,None)]*3]),
 ('卧推100lb2组每组6次',[[(100,'lb',6)]*2]),
])
def test_literal_candidates_keep_counts_units_and_unknowns(text,expected):
 c=extract_candidates(text);assert pairs(c)==expected
 for entry in c['entries']:
  assert entry['sourceText'] in text
  assert text[entry['sourceStart']:entry['sourceEnd']].strip(' \n，,；;。')==entry['sourceText']

def test_unknown_custom_clauses_remain_visible_not_silently_dropped():
 c=extract_candidates('卧推40kg10次；某个特殊动作做了几下，没记清')
 assert c['coverage']=='partial' and any('特殊动作' in s for s in c['unparsed'])

def test_mixed_plan_and_actual_do_not_lock_a_guessed_count():
 c=extract_candidates('卧推计划4组，实际完成2组')
 assert not c['entries'][0]['complete'] and c['entries'][0]['explicitCount'] is None

def result(text,n=4,weight=10,unit='kg',reps=None):
 return {'exercises':[{'rawName':'飞鸟','exerciseId':None,'regionIds':['chest'],'sets':[{'position':i+1,'kind':'unknown','status':'completed','load':{'value':weight if i==0 else None,'unit':unit if i==0 else None,'basis':'unknown','implementCount':None},'reps':reps,'sourceText':text} for i in range(n)]}],'unresolved':[],'warnings':[],'corrections':[]}

def test_underexpanded_table_is_repaired_once_and_diagnostic_shows_three_stages(tmp_path):
 text='飞鸟4组10kg开始';requests=[]
 def handler(req):
  body=json.loads(req.content);data=json.loads(body['input']);requests.append(data)
  assert data['rawText']==text and 'candidateTable' not in data
  if len(requests)==1:return httpx.Response(200,json=reply(result(text,n=1)))
  assert data['validationIssues'][0]['expected']==4 and 'previousResult' not in data
  return httpx.Response(200,json=reply(result(text)))
 app=create_app(key='fake',model='test',transport=httpx.MockTransport(handler),debug_path=tmp_path/'debug.sqlite3')
 with TestClient(app,client=('127.0.0.1',1)) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'hybrid-repair','text':text});assert r.status_code==200
  assert len(r.json()['exercises'][0]['sets'])==4 and len(requests)==2
  row=c.get('/api/v1/debug/export',headers=D).json()['records'][0]
  assert row['candidateTable'] and row['aiReview'] and row['result'] and row['parseAttempts']==2
  assert row['errors'][0]['code']=='candidate_mismatch'

@pytest.mark.parametrize('mutation',['count','unit','invented_weight'])
def test_two_bad_reviews_never_silently_override_explicit_facts(mutation):
 text='飞鸟4组10kg开始';d=result(text)
 if mutation=='count':d=result(text,n=1)
 if mutation=='unit':d['exercises'][0]['sets'][0]['load']['unit']='lb'
 if mutation=='invented_weight':d['exercises'][0]['sets'][1]['load'].update(value=12,unit='kg')
 calls=[]
 def handler(req):calls.append(req);return httpx.Response(200,json=reply(d))
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(handler))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'hybrid-guard','text':text})
  assert r.status_code==422 and len(calls)==2 and '原文已保留' in r.json()['detail']

def test_ai_can_correct_partial_candidate_with_source_evidence(monkeypatch):
 import backend.app as module
 text='飞鸟4组10kg开始';candidate=extract_candidates(text)
 candidate['entries'][0].update(complete=False,explicitCount=None)
 candidate['entries'][0]['sets']=candidate['entries'][0]['sets'][:1]
 monkeypatch.setattr(module,'extract_candidates',lambda _:candidate)
 d=result(text);d['corrections']=[{'field':'飞鸟.sets','sourceText':text,'reason':'原文明说4组，补齐未知的三组'}]
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(lambda req:httpx.Response(200,json=reply(d))))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'hybrid-correction','text':text});assert r.status_code==200 and len(r.json()['exercises'][0]['sets'])==4


def test_bodyweight_qualifier_is_not_cut_off_by_a_library_name_match():
 c=extract_candidates('自重俯卧撑3组，每组12次')
 assert c['entries'][0]['rawName']=='自重俯卧撑'
 assert len(c['entries'][0]['sets'])==3 and all(s['load']['value'] is None for s in c['entries'][0]['sets'])

BACK_WORKOUT='''引体向上4组12个
坐姿划船40kg 10个 45kg 8个 45kg 8个
山羊挺身3组12个
宽距坐姿划船 30kg 4组 12个
高位下拉40kg 12个 45kg 12个 50kg 12个 50kg 12个'''
BACK_NAMES=['引体向上','坐姿划船','山羊挺身','宽距坐姿划船','高位下拉']
BACK_PAIRS=[[(None,None,12)]*4,[(40,'kg',10),(45,'kg',8),(45,'kg',8)],[(None,None,12)]*3,[(30,'kg',12)]*4,[(40,'kg',12),(45,'kg',12),(50,'kg',12),(50,'kg',12)]]

@pytest.mark.parametrize('separator',['\n','\r\n','；'])
def test_unknown_actions_and_qualified_names_have_independent_boundaries(separator):
 text=BACK_WORKOUT.replace('\n',separator);c=extract_candidates(text)
 assert [e['rawName'] for e in c['entries']]==BACK_NAMES
 assert pairs(c)==BACK_PAIRS and c['coverage']=='full'
 for e in c['entries']:
  assert e['sourceText'] in text
  assert text[e['sourceStart']:e['sourceEnd']].strip(' \n，,；;。')==e['sourceText']


def back_review():
 return {'exercises':[{'rawName':name,'exerciseId':None,'regionIds':[],'sets':copy.deepcopy(entry['sets'])} for name,entry in zip(BACK_NAMES,extract_candidates(BACK_WORKOUT)['entries'])],'unresolved':[],'warnings':[],'corrections':[]}


def test_correct_five_action_review_passes_without_false_seven_set_retry():
 calls=[];d=back_review()
 def handler(req):
  calls.append(json.loads(json.loads(req.content)['input']))
  assert calls[-1]['rawText']==BACK_WORKOUT and 'candidateTable' not in calls[-1]
  return httpx.Response(200,json=reply(d))
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(handler))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'back-workout-boundary','text':BACK_WORKOUT})
  assert r.status_code==200 and len(calls)==1
  assert [e['rawName'] for e in r.json()['exercises']]==BACK_NAMES
  assert [len(e['sets']) for e in r.json()['exercises']]==[4,3,3,4,4]


@pytest.mark.parametrize('fault',['merged_variant','missing_set','changed_weight'])
def test_fixed_boundaries_still_reject_actual_data_errors(fault):
 d=back_review()
 if fault=='merged_variant':
  e=d['exercises'].pop(3);d['exercises'][1]['sets'].extend(e['sets'])
  for i,s in enumerate(d['exercises'][1]['sets']):s['position']=i+1
 elif fault=='missing_set':d['exercises'][4]['sets'].pop()
 else:d['exercises'][1]['sets'][0]['load']['value']=99
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(lambda req:httpx.Response(200,json=reply(d))))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'back-workout-guard','text':BACK_WORKOUT})
  assert r.status_code==422


def test_unrecognised_prose_does_not_lock_a_borrowed_set_count():
 c=extract_candidates('坐姿划船40kg10个，另一个陌生动作做3组')
 assert not c['entries'][0]['complete'] and c['entries'][0]['explicitCount'] is None
 assert c['unparsed']


def test_numeric_continuation_and_repeated_action_lines_preserve_source_and_sets():
 text='坐姿划船40kg10个\n45kg8个\n45kg8个\n山羊挺身3组12个\n坐姿划船50kg6个'
 c=extract_candidates(text)
 assert [e['rawName'] for e in c['entries']]==['坐姿划船','山羊挺身','坐姿划船']
 assert pairs(c)==[BACK_PAIRS[1],BACK_PAIRS[2],[(50,'kg',6)]]
 assert c['entries'][0]['sourceText']=='坐姿划船40kg10个\n45kg8个\n45kg8个'


def test_standalone_plan_header_applies_to_each_action_without_inventing_load():
 c=extract_candidates('明天计划：\n引体向上4组12个\n山羊挺身3组12个')
 assert len(c['entries'])==2
 assert all(s['status']=='planned' and s['load']['value'] is None for e in c['entries'] for s in e['sets'])

@pytest.mark.parametrize('text,names,status',[
 ('侧平举：6kg×12，8kg×10，8kg×9',['侧平举'],'completed'),
 ('硬拉热身40kg10次，正式60kg5次，共2组',['硬拉'],'completed'),
 ('明天计划肩推20kg，3组，每组8次；面拉15kg，2组，每组12次',['肩推','面拉'],'planned'),
])
def test_boundary_changes_preserve_colons_set_annotations_and_shared_plan_intent(text,names,status):
 c=extract_candidates(text)
 assert [e['rawName'] for e in c['entries']]==names
 assert all(s['status']==status for e in c['entries'] for s in e['sets'])
 if '热身' in text:assert not c['entries'][0]['complete']


def test_detached_set_comment_keeps_interpretation_open_to_ai():
 c=extract_candidates('卧推20kg×15、40kg×10；第一组热身')
 assert not c['entries'][0]['complete'] and c['entries'][0]['explicitCount'] is None
 assert '第一组热身' in c['unparsed']


def test_background_bodyweight_candidate_cannot_reject_correct_exercise():
 text='我体重70kg，引体向上3组每组8次，没有额外负重'
 d={'exercises':[{'rawName':'引体向上','exerciseId':None,'regionIds':[],'sets':[{'position':i+1,'kind':'unknown','status':'completed','load':{'value':None,'unit':None,'basis':'unknown','implementCount':None},'reps':8,'sourceText':text} for i in range(3)]}],'warnings':[],'unresolved':[]}
 calls=[]
 def handler(req):
  data=json.loads(json.loads(req.content)['input']);calls.append(data)
  assert data['rawText']==text and 'candidateTable' not in data
  return httpx.Response(200,json=reply(d))
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(handler))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'bodyweight-not-action','text':text})
  assert r.status_code==200 and len(calls)==1
  assert len(r.json()['exercises'])==1 and len(r.json()['exercises'][0]['sets'])==3


@pytest.mark.parametrize('text,name,weight,unit,reps,n',[
 ('卧推4×10×40','卧推',40,'kg',10,4),
 ('引体向上3到4组，每组8到12个，具体没记清','引体向上',None,None,None,4),
 ('卧推40kg3组每组8到12次，实际次数没记','卧推',40,'kg',8,3),
 ('弯举10kg8次，接着6kg6次，这两段算同一组，不是两组','弯举',10,'kg',8,2),
 ('练了胸，做了4组，动作重量次数都没记','练了胸',None,None,None,4),
 ('我体重70kg，引体向上3组每组8次，没有额外负重','引体向上',70,'kg',8,3),
 ('卧推40做了10个一组，单位没说','卧推',40,'kg',10,1),
])
def test_semantic_guesses_are_rejected_even_when_json_is_valid(text,name,weight,unit,reps,n):
 d=result(text,n=n,weight=weight,unit=unit,reps=reps);d['exercises'][0]['rawName']=name
 # result() leaves later weights unknown; make every generated set deterministic.
 for s in d['exercises'][0]['sets']:s['load'].update(value=weight,unit=unit)
 calls=[]
 def handler(req):calls.append(req);return httpx.Response(200,json=reply(d))
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(handler))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'semantic-guess','text':text})
  assert r.status_code==422 and len(calls)==2


def test_ambiguous_item_can_be_removed_with_notice_without_losing_clear_other_action():
 text='卧推4×10×40；面拉20kg10次'
 bad=result(text,n=4,weight=40,reps=10);bad['exercises'][0]['rawName']='卧推'
 good={'exercises':[{'rawName':'面拉','exerciseId':None,'regionIds':[],'sets':[{'position':1,'kind':'unknown','status':'completed','load':{'value':20,'unit':'kg','basis':'unknown','implementCount':None},'reps':10,'sourceText':'面拉20kg10次'}]}],'warnings':[],'unresolved':['卧推数字顺序未声明，原文保留待补充']}
 calls=[]
 def handler(req):
  data=json.loads(json.loads(req.content)['input']);calls.append(data)
  assert data['rawText']==text
  return httpx.Response(200,json=reply(bad if len(calls)==1 else good))
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(handler))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'mixed-uncertainty','text':text})
  assert r.status_code==200 and len(calls)==2
  assert r.json()['exercises'][0]['rawName']=='面拉' and r.json()['unresolved']


def test_explicit_total_count_including_warmup_does_not_become_extra_work_sets():
 text='硬拉热身40kg10次，正式60kg5次，共2组';d=result(text,n=3,weight=40,reps=10);d['exercises'][0]['rawName']='硬拉';calls=[]
 def handler(req):calls.append(req);return httpx.Response(200,json=reply(d))
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(handler))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'warmup-total','text':text})
  assert r.status_code==422 and len(calls)==2


def test_side_suffixes_use_shared_original_name_and_keep_separate_source_and_loads():
 text='单臂哑铃划船左侧20kg10次，右侧18kg8次，各一组'
 entries=[]
 for side,w,reps in [('左侧',20,10),('右侧',18,8)]:
  e=result(text,n=1,weight=w,reps=reps)['exercises'][0];e['rawName']='单臂哑铃划船'+side;e['sets'][0]['sourceText']=side+str(w)+'kg'+str(reps)+'次';entries.append(e)
 d={'exercises':entries,'warnings':[],'unresolved':[]}
 with TestClient(create_app(key='fake',model='test',transport=httpx.MockTransport(lambda req:httpx.Response(200,json=reply(d))))) as c:
  r=c.post('/api/v1/parse-workout',json={'requestId':'side-source','text':text});assert r.status_code==200
  assert [e['rawName'] for e in r.json()['exercises']]==['单臂哑铃划船']
  assert [(s['load']['value'],s['reps'],s['sourceText']) for s in r.json()['exercises'][0]['sets']]==[(20,10,'左侧20kg10次'),(18,8,'右侧18kg8次')]
