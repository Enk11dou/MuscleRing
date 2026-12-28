import asyncio,copy,json
import httpx,pytest
from fastapi.testclient import TestClient
from backend.cloud_entry import create_cloud_app
from backend.tests.test_cloud_entry import SETTINGS,ORIGIN,KEY
from backend.tests.test_ai_debug import reply,PARSE
from backend.ai_debug import browser_trace
PUBLIC={**SETTINGS,'MUSCLERING_PUBLIC_ACCESS':'true'}
H={'Origin':ORIGIN,'X-MuscleRing-Browser-Debug':'1','X-CloudBase-Context':'sensitive-platform-header'}

def app(transport):return create_cloud_app(settings=PUBLIC,transport=transport)
def good(req):return httpx.Response(200,json=reply(PARSE),headers={'X-Provider-Private':'private-provider-header'})


def test_cloud_trace_is_opt_in_request_owned_and_global_endpoints_stay_closed():
 with TestClient(app(httpx.MockTransport(good)),base_url=ORIGIN) as c:
  assert c.get('/api/v1/health').json()['debugMode']=='browser'
  plain=c.post('/api/v1/parse-workout',json={'requestId':'plain','text':'卧推40kg10次'})
  assert plain.status_code==200 and 'debugTrace' not in plain.json()
  r=c.post('/api/v1/parse-workout',headers=H,json={'requestId':'owned','text':'卧推40kg10次'})
  assert r.status_code==200
  trace=r.json()['debugTrace'];assert trace['request']['requestId']=='owned'
  assert trace['promptVersion']=='parse-v6-original' and len(trace['attempts'])==1
  assert json.loads(trace['attempts'][0]['request']['input'])['rawText']=='卧推40kg10次'
  assert trace['result']['exercises'][0]['rawName']=='卧推'
  assert trace['id']==r.headers['X-MuscleRing-Debug-ID']
  for secret in [KEY,'sensitive-platform-header','private-provider-header']:assert secret not in json.dumps(trace)
  for path in ['/api/v1/debug/records','/api/v1/debug/export','/api/v1/debug/records/'+trace['id']]:assert c.get(path,headers=H).status_code==404
  assert c.post('/api/v1/ai/connect',headers=H,json={'apiKey':'fake','model':'test'}).status_code==403


def test_failed_provider_reply_and_retry_have_diagnostics_in_error_response():
 invalid=copy.deepcopy(PARSE);invalid['exercises'][0]['sets'][0]['reps']=1.5
 with TestClient(app(httpx.MockTransport(lambda req:httpx.Response(200,json=reply(invalid)))),base_url=ORIGIN) as c:
  r=c.post('/api/v1/parse-workout',headers=H,json={'requestId':'bad','text':'卧推40kg10次'})
  assert r.status_code==422
  trace=r.json()['debugTrace'];assert len(trace['attempts'])==2
  assert any(e['code']=='schema_fields' for e in trace['errors'])
  assert all(json.loads(a['request']['input'])['rawText']=='卧推40kg10次' for a in trace['attempts'])


def test_request_validation_failure_is_returned_only_to_its_requester():
 with TestClient(app(httpx.MockTransport(good)),base_url=ORIGIN) as c:
  r=c.post('/api/v1/parse-workout',headers=H,json={'requestId':'missing-text'})
  assert r.status_code==422 and r.json()['debugTrace']['attempts']==[]
  assert r.json()['debugTrace']['request']=={'requestId':'missing-text'}
  assert any(e['code']=='request_schema' for e in r.json()['debugTrace']['errors'])


@pytest.mark.asyncio
async def test_parallel_cloud_callers_never_receive_each_others_trace():
 async def provider(req):
  text=json.loads(json.loads(req.content)['input'])['rawText'];await asyncio.sleep(0.01)
  result=copy.deepcopy(PARSE);e=result['exercises'][0];e['rawName']='卧推' if '卧推' in text else '硬拉'
  e['sets'][0]['sourceText']=text;e['sets'][0]['load']['value']=40 if '卧推' in text else 50;e['sets'][0]['reps']=10 if '卧推' in text else 5
  return httpx.Response(200,json=reply(result))
 async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app(httpx.MockTransport(provider))),base_url=ORIGIN) as c:
  texts=['卧推40kg10次','硬拉50kg5次']
  responses=await asyncio.gather(*(c.post('/api/v1/parse-workout',headers=H,json={'requestId':str(i),'text':text}) for i,text in enumerate(texts)))
  for i,r in enumerate(responses):
   assert r.status_code==200;trace=r.json()['debugTrace']
   assert trace['request']['text']==texts[i] and texts[1-i] not in json.dumps(trace,ensure_ascii=False)


def test_debug_copy_truncation_is_marked_and_bounded():
 value={'request':{'text':'x'*3000000},'attempts':[{'request':{'input':'z'*3000000},'rawResponse':'y'*3000000}],'errors':[],'truncated':False}
 trace=browser_trace(value)
 assert trace['truncated'] and len(json.dumps(trace).encode())<2*1024*1024


def test_actual_server_secrets_are_redacted_even_if_echoed_in_diagnostic_strings(monkeypatch):
 from backend.tests.test_cloud_entry import PASSWORD
 monkeypatch.setenv('MUSCLERING_TRIAL_PASSWORD',PASSWORD)
 text='卧推40kg10次 '+KEY+' '+PASSWORD
 with TestClient(app(httpx.MockTransport(good)),base_url=ORIGIN) as c:
  r=c.post('/api/v1/parse-workout',headers=H,json={'requestId':'redaction','text':text})
  assert r.status_code==200
  trace=json.dumps(r.json()['debugTrace'])
  assert KEY not in trace and PASSWORD not in trace and '[REDACTED]' in trace
