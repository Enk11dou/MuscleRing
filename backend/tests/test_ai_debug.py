import json,os,time,sqlite3
import httpx
from fastapi.testclient import TestClient
from backend.app import create_app
from backend.ai_debug import DebugStore
D={'x-musclering-debug':'1','origin':'http://127.0.0.1:8000'}
PARSE={'exercises':[{'rawName':'卧推','exerciseId':None,'regionIds':['chest'],'sets':[{'position':1,'kind':'unknown','status':'completed','load':{'value':40,'unit':'kg','basis':'unknown','implementCount':None},'reps':10,'sourceText':'卧推40kg10次'}]}],'unresolved':[],'warnings':[]}
def reply(value):return {'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':json.dumps(value,ensure_ascii=False)}]}],'usage':{'input_tokens':11,'output_tokens':22}}
def client(tmp_path,handler,**kwargs):return TestClient(create_app(key='fake-secret-key',model='synthetic',transport=httpx.MockTransport(handler),debug_path=tmp_path/'debug.sqlite3',**kwargs),client=('127.0.0.1',1234))
def records(c):return c.get('/api/v1/debug/records',headers=D).json()['records']
def detail(c):return c.get('/api/v1/debug/records/'+records(c)[0]['id'],headers=D).json()
def parse(c,text='卧推40kg10次'):return c.post('/api/v1/parse-workout',json={'requestId':'synthetic-debug','text':text})
def test_parse_roundtrip_headers_never_stored_and_result_survives_restart(tmp_path):
 def handler(req):assert req.headers['authorization']=='Bearer fake-secret-key';return httpx.Response(200,json=reply(PARSE),headers={'x-secret-header':'do-not-store'})
 with client(tmp_path,handler) as c:
  r=parse(c);assert r.status_code==200 and r.headers['x-musclering-debug-id']
  row=detail(c);a=row['attempts'][0]
  assert json.loads(a['request']['input'])['rawText']=='卧推40kg10次' and '训练记录解析器' in a['request']['instructions']
  assert a['request']['text']['format']['type']=='json_schema' and a['usage']['input_tokens']==11
  assert row['result']==PARSE and row['promptVersion']=='parse-v6-original' and len(a['promptHash'])==64
  dump=c.get('/api/v1/debug/export',headers=D).text
  assert 'fake-secret-key' not in dump and 'do-not-store' not in dump and 'Bearer' not in dump
 assert os.stat(tmp_path/'debug.sqlite3').st_mode&0o777==0o600
 with client(tmp_path,handler) as c:assert len(records(c))==1

def test_failure_has_exact_schema_field_and_original_response(tmp_path):
 value=json.loads(json.dumps(PARSE));value['exercises'][0]['sets'][0]['reps']='十次'
 with client(tmp_path,lambda req:httpx.Response(200,json=reply(value))) as c:
  assert parse(c).status_code==422
  row=detail(c);assert row['httpStatus']==422 and row['errors']
  assert any(x['code']=='schema_fields' and x['details'][0]['field']=='exercises.0.sets.0.reps' for x in row['errors'])
  assert '十次' in row['attempts'][0]['rawResponse'] and 'result' not in row

def test_retired_advice_endpoints_never_forward_or_log_history(tmp_path):
 def unexpected_request(req):
  raise AssertionError('retired endpoint called the provider')
 with client(tmp_path,unexpected_request) as c:
  for path in ('/api/v1/suggest-next','/api/v1/training-advice'):
   response=c.post(path,headers={'origin':D['origin'],'x-musclering-ai':'1'},
                   json={'entries':[{'name':'synthetic-history'}]})
   assert response.status_code in {404,405}
  assert records(c)==[]

def test_pause_retention_clear_and_export_never_changes_training(tmp_path):
 with client(tmp_path,lambda req:httpx.Response(200,json=reply(PARSE))) as c:
  parse(c)
  assert c.post('/api/v1/debug/settings',headers=D,json={'enabled':False,'retentionDays':1}).status_code==200
  parse(c);assert len(records(c))==1
  assert c.get('/api/v1/debug/export',headers=D).json()['format']=='musclering-ai-debug-v1'
  assert c.post('/api/v1/debug/clear',headers=D,json={'confirm':'no'}).status_code==422
  assert len(records(c))==1
  assert c.post('/api/v1/debug/clear',headers=D,json={'confirm':'clear-debug-records'}).status_code==200
  assert records(c)==[]

def test_loopback_header_origin_and_cloud_boundaries(tmp_path):
 app=create_app(key='fake',model='synthetic',transport=httpx.MockTransport(lambda req:httpx.Response(500)),debug_path=tmp_path/'debug.sqlite3')
 with TestClient(app,client=('127.0.0.1',1)) as c:
  assert c.get('/api/v1/debug/export').status_code==403
  assert c.get('/api/v1/debug/export',headers={**D,'origin':'https://evil.example'}).status_code==403
 with TestClient(app,client=('192.168.1.5',1)) as c:
  assert c.get('/api/v1/debug/export',headers=D).status_code==403
 with client(tmp_path,lambda req:httpx.Response(500),allow_setup=False) as c:
  assert c.get('/api/v1/debug/export',headers=D).status_code==404


def test_secret_echo_redacted_even_in_raw_reply_and_request(tmp_path):
 value=json.loads(json.dumps(PARSE));value['warnings']=['fake-secret-key']
 with client(tmp_path,lambda req:httpx.Response(200,json=reply(value))) as c:
  parse(c,'卧推40kg10次 fake-secret-key')
  data=c.get('/api/v1/debug/export',headers=D).text
  assert 'fake-secret-key' not in data and '[REDACTED]' in data

def test_timeout_still_records_attempt_and_final_status(tmp_path):
 def handler(req):raise httpx.ReadTimeout('private-network-detail')
 with client(tmp_path,handler) as c:
  assert parse(c).status_code==504
  row=detail(c);assert row['attempts'][0]['transportIncomplete'] and row['httpStatus']==504
  assert 'private-network-detail' not in json.dumps(row)

def test_bounded_records_and_expiration(tmp_path):
 store=DebugStore(tmp_path/'bounded.sqlite3')
 for i in range(105):store.save({'id':str(i),'created':time.time()+i/10000,'request':{},'attempts':[],'errors':[]})
 assert len(store.all())==100 and store.get('0') is None
 with sqlite3.connect(store.path) as db:db.execute('UPDATE records SET created=?',(time.time()-31*86400,))
 assert store.all()==[]

def test_input_schema_failure_is_diagnostic_without_provider_call(tmp_path):
 def handler(req):raise AssertionError('must not call provider')
 with client(tmp_path,handler) as c:
  assert c.post('/api/v1/parse-workout',json={'requestId':'schema-invalid','text':123}).status_code==422
  row=detail(c);assert row['attempts']==[] and row['errors'][0]['code']=='request_schema'

def test_frontend_failure_is_linked_without_replacing_backend_result(tmp_path):
 with client(tmp_path,lambda req:httpx.Response(200,json=reply(PARSE))) as c:
  parse(c);id=records(c)[0]['id']
  assert c.post('/api/v1/debug/records/'+id+'/client-error',headers=D,json={'code':'record_validation'}).status_code==200
  row=detail(c);assert row['httpStatus']==200 and row['clientFailed'] and row['result']==PARSE
  assert row['errors'][-1]=={'code':'record_validation','stage':'frontend'}
  assert c.post('/api/v1/debug/records/'+id+'/client-error',headers=D,json={'code':'arbitrary private error'}).status_code==422

def test_debug_storage_failure_does_not_break_training_parse(tmp_path):
 blocked=tmp_path/'blocked';blocked.write_text('file')
 app=create_app(key='fake-secret-key',model='synthetic',transport=httpx.MockTransport(lambda req:httpx.Response(200,json=reply(PARSE))),debug_path=blocked/'debug.sqlite3')
 with TestClient(app,client=('127.0.0.1',1)) as c:
  response=parse(c);assert response.status_code==200 and response.headers['x-musclering-debug-status']=='unavailable'

def test_parallel_requests_have_separate_capture_contexts(tmp_path):
 from concurrent.futures import ThreadPoolExecutor
 with client(tmp_path,lambda req:httpx.Response(200,json=reply(PARSE))) as c:
  with ThreadPoolExecutor(max_workers=2) as pool:
   futures=[pool.submit(c.post,'/api/v1/parse-workout',json={'requestId':'parallel-'+str(i),'text':'卧推40kg10次 tag'+str(i)}) for i in range(2)]
   assert all(f.result().status_code==200 for f in futures)
  values=c.get('/api/v1/debug/export',headers=D).json()['records'];assert len(values)==2
  for row in values:
   assert len(row['attempts'])==1 and row['request']['text']==json.loads(row['attempts'][0]['request']['input'])['rawText']

def test_byte_budget_prunes_old_records(tmp_path,monkeypatch):
 import backend.ai_debug as module
 monkeypatch.setattr(module,'MAX_BYTES',1200)
 store=DebugStore(tmp_path/'bytes.sqlite3')
 for i in range(3):store.save({'id':str(i),'created':time.time()+i/1000,'request':{'text':'x'*800},'attempts':[],'errors':[]})
 assert len(store.all())==1 and store.get('2') is not None
