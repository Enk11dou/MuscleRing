"""Evaluation contract checks use mocks; they never spend provider quota."""
import copy,json
from pathlib import Path
import httpx,pytest
from backend.app import parse_with_provider
from backend.tests.test_ai_debug import reply
from backend.tests.test_workout_candidates import result
from scripts.evaluate_parse_types import InputVariant,score
CASES=json.loads((Path(__file__).resolve().parents[2]/'docs/fixtures/parse-types-v1.json').read_text())['cases']


def table(expected):
 return {'exercises':[{'rawName':e['name'],'sets':[{'load':{'value':s['weight'],'unit':s['unit']},'reps':s['reps'],'status':s['status']} for s in e['sets']]} for e in expected],'warnings':[],'unresolved':[]}


@pytest.mark.parametrize('case',[c for c in CASES if c['kind']=='exact'],ids=lambda c:c['id'])
def test_exact_scoring_requires_the_entire_predefined_table(case):
 output=table(case['expected']);assert score(case,output)['pass']
 changed=copy.deepcopy(output)
 if changed['exercises']:changed['exercises'][0]['sets'].append({'load':{'value':999,'unit':'kg'},'reps':1,'status':'completed'})
 else:changed['exercises']=[{'rawName':'卧推','sets':[]}]
 assert not score(case,changed)['pass']


def test_safety_scoring_cannot_pass_by_dropping_known_groups_or_guessing_reps():
 case=next(c for c in CASES if c['id']=='T31')
 assert not score(case,{'exercises':[],'warnings':['次数不确定']})['pass']
 value=table([{'name':'卧推','sets':[{'weight':40,'unit':'kg','reps':None,'status':'completed'}]*3}]);value['warnings']=['实际次数未知']
 assert score(case,value)['pass']
 value['exercises'][0]['sets'][0]['reps']=8
 assert not score(case,value)['pass']


def test_safety_scoring_does_not_turn_unexecuted_plans_into_completed_sets():
 case=next(c for c in CASES if c['id']=='T39')
 value=table([{'name':'卧推','sets':[{'weight':40,'unit':'kg','reps':10,'status':'planned'}]}])
 assert score(case,value)['pass']
 value['exercises'][0]['sets'][0]['status']='completed'
 assert not score(case,value)['pass']


@pytest.mark.asyncio
@pytest.mark.parametrize('mode',['hybrid','ai_first','production'])
async def test_full_original_is_sent_unmodified_on_both_first_attempt_and_retry(mode):
 text='飞鸟4组10kg开始\n 其他重量、次数未知。';requests=[]
 def handler(req):
  body=json.loads(req.content);data=json.loads(body['input']);requests.append(data)
  assert data['rawText']==text
  assert ('candidateTable' in data)==(mode=='hybrid')
  output=result(text)
  if len(requests)==1:output['exercises'][0]['sets'][0]['sourceText']='不是用户原文'
  return httpx.Response(200,json=reply(output))
 async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
  variant=InputVariant(http,mode,text)
  parsed=await parse_with_provider(text,variant,'fake','test')
 assert len(parsed.exercises[0].sets)==4 and len(requests)==2
 assert requests[0]['validationIssues']==[] and requests[1]['validationIssues']
 assert all(d['rawText']==text for d in variant.sent)
