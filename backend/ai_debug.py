"""Local-only bounded diagnostics. Never store request/response headers."""
from __future__ import annotations
import contextvars
from contextlib import contextmanager
import json
import hashlib
import os
import sqlite3
import time
import uuid
from pathlib import Path

CURRENT=contextvars.ContextVar('ai_debug',default=None)
MAX_BYTES=20*1024*1024

def redact(value,secrets=()):
    if isinstance(value,dict):
        return {k:('[REDACTED]' if any(x in k.lower().replace('_','') for x in ('authorization','apikey','secretkey','password','cookie','cloudbasecontext')) else redact(v,secrets)) for k,v in value.items()}
    if isinstance(value,list):return [redact(v,secrets) for v in value]
    if isinstance(value,str):
        for secret in secrets:
            if secret:value=value.replace(secret,'[REDACTED]')
    return value

class DebugStore:
    def __init__(self,path:Path):self.path=path
    @contextmanager
    def connect(self):
        self.path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        db=sqlite3.connect(self.path)
        os.chmod(self.path,0o600)
        db.execute('CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY,created REAL NOT NULL,body TEXT NOT NULL,bytes INTEGER NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY,enabled INTEGER NOT NULL,days INTEGER NOT NULL)')
        db.execute('INSERT OR IGNORE INTO config VALUES(1,1,7)');db.commit()
        try:
            with db:yield db
        finally:db.close()
    def prune(self,db):
        days=db.execute('SELECT days FROM config WHERE id=1').fetchone()[0]
        db.execute('DELETE FROM records WHERE created<?',(time.time()-days*86400,))
        db.execute('DELETE FROM records WHERE id NOT IN (SELECT id FROM records ORDER BY created DESC LIMIT 100)')
        while db.execute('SELECT COALESCE(SUM(bytes),0) FROM records').fetchone()[0]>MAX_BYTES:
            db.execute('DELETE FROM records WHERE id=(SELECT id FROM records ORDER BY created LIMIT 1)')
    def settings(self):
        with self.connect() as db:
            self.prune(db);enabled,days=db.execute('SELECT enabled,days FROM config WHERE id=1').fetchone()
            return {'enabled':bool(enabled),'retentionDays':days,'maxRecords':100,'maxBytes':MAX_BYTES}
    def configure(self,enabled:bool,days:int):
        with self.connect() as db:
            db.execute('UPDATE config SET enabled=?,days=? WHERE id=1',(enabled,days));self.prune(db)
        return self.settings()
    def save(self,value):
        body=json.dumps(value,ensure_ascii=False,allow_nan=False)
        if len(body.encode())>2*1024*1024:
            value['truncated']=True
            for attempt in value['attempts']:
                if 'rawResponse' in attempt:attempt['rawResponse']=attempt['rawResponse'][:65536]+'\n[响应过长，调试副本已截断；实际解析未截断]'
            body=json.dumps(value,ensure_ascii=False,allow_nan=False)
        with self.connect() as db:
            db.execute('INSERT INTO records VALUES(?,?,?,?)',(value['id'],value['created'],body,len(body.encode())));self.prune(db)
    def all(self):
        with self.connect() as db:
            self.prune(db);return [json.loads(row[0]) for row in db.execute('SELECT body FROM records ORDER BY created DESC')]
    def get(self,id):
        with self.connect() as db:
            self.prune(db);row=db.execute('SELECT body FROM records WHERE id=?',(id,)).fetchone()
            return json.loads(row[0]) if row else None
    def client_error(self,id,code):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row=db.execute('SELECT body FROM records WHERE id=?',(id,)).fetchone()
            if row is None:return False
            value=json.loads(row[0]);value['clientFailed']=True
            if len(value['errors'])<100:value['errors'].append({'code':code,'stage':'frontend'})
            body=json.dumps(value,ensure_ascii=False)
            db.execute('UPDATE records SET body=?,bytes=? WHERE id=?',(body,len(body.encode()),id))
            return True

    def clear(self):
        with self.connect() as db:db.execute('DELETE FROM records')

class Capture:
    def __init__(self,path,request,secrets):
        self.secrets=secrets
        self.started=time.perf_counter()
        self.value={'id':uuid.uuid4().hex,'created':time.time(),'path':path,'request':request,'attempts':[],'errors':[],'truncated':False}
    async def outgoing(self,request):
        if request.url.host!='api.deepseek.com':return
        try:body=json.loads(request.content)
        except (ValueError,UnicodeError):body={'unreadable':True}
        self.value['attempts'].append({'number':len(self.value['attempts'])+1,'request':body,'promptHash':hashlib.sha256(str(body.get('instructions','')).encode()).hexdigest(),'started':time.perf_counter()})
    async def incoming(self,response):
        if response.request.url.host!='api.deepseek.com' or not self.value['attempts']:return
        await response.aread()
        attempt=self.value['attempts'][-1]
        attempt['durationMs']=round((time.perf_counter()-attempt.pop('started'))*1000)
        attempt['httpStatus']=response.status_code
        raw=response.text
        attempt['rawResponse']=raw[:1_000_000]
        if len(raw)>1_000_000:self.value['truncated']=True
        try:
            payload=response.json()
            attempt['usage']=payload.get('usage')
            attempt['providerStatus']=payload.get('status')
        except (ValueError,AttributeError):pass  # Raw response is still recorded.
    def finish(self,status):
        self.value['httpStatus']=status
        self.value['durationMs']=round((time.perf_counter()-self.started)*1000)
        for attempt in self.value['attempts']:
            if 'started' in attempt:
                attempt['durationMs']=round((time.perf_counter()-attempt.pop('started'))*1000)
                attempt['transportIncomplete']=True
        return redact(self.value,self.secrets)

def hooks():
    capture=CURRENT.get()
    return {'request':[capture.outgoing],'response':[capture.incoming]} if capture else None

def error(code,details=None):
    capture=CURRENT.get()
    if capture:
        capture.value['errors'].append({'code':code,'attempt':len(capture.value['attempts']),'details':details})

def validation_details(exception):
    return [{'field':'.'.join(map(str,e['loc'])),'rule':e['type']} for e in exception.errors()]

def result(value):
    capture=CURRENT.get()
    if capture:capture.value['result']=value


def stage(name,value):
    capture=CURRENT.get()
    if capture:capture.value[name]=value


def browser_trace(value):
    """Bound a request-owned diagnostic copy; never alter actual AI input/output."""
    maximum=2*1024*1024
    if len(json.dumps(value,ensure_ascii=False).encode())<=maximum:return value
    value['truncated']=True
    for attempt in value['attempts']:
        if 'rawResponse' in attempt:attempt['rawResponse']=attempt['rawResponse'][:65536]+'\n[调试副本截断]'
        request=attempt.get('request',{})
        if isinstance(request.get('input'),str):request['input']=request['input'][:65536]+'\n[调试副本截断]'
    if len(json.dumps(value,ensure_ascii=False).encode())>maximum:
        for field in ('request','candidateTable','aiReview','result'):
            if field in value:value[field]={'truncated':True,'note':'调试副本过长；实际请求和业务结果未截断'}
    return value
