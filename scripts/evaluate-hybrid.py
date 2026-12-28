import asyncio,json,os,sys,time,hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
import httpx
from backend.app import parse_with_provider,PROMPT
from backend.ai_debug import Capture,CURRENT,hooks
OUT=ROOT/'.local'/'evaluations'/time.strftime('%Y%m%d-%H%M%S',time.gmtime());OUT.mkdir(parents=True,exist_ok=True,mode=0o700)
FIXTURE=ROOT/'docs'/'fixtures'/'hybrid-accuracy-v1.json'
CASES=json.loads(FIXTURE.read_text())['cases']
MODE=sys.argv[1] if len(sys.argv)>1 else 'final'
if MODE in {'development','holdout'}:CASES=[c for c in CASES if c['split']==MODE]
elif MODE=='final':pass
elif MODE=='repeat':CASES=[dict(CASES[0],id=f'R{i+1:02}') for i in range(10)]
else:raise ValueError('Unknown evaluation mode')
async def main():
 key=os.environ.get('DEEPSEEK_API_KEY','');model=os.environ.get('DEEPSEEK_MODEL','deepseek-flash')
 if not key:raise RuntimeError('服务端密钥未配置')
 sem=asyncio.Semaphore(2);results=[]
 async def run(case):
  async with sem:
   started=time.perf_counter();cap=Capture('/evaluation/parse-workout',{'requestId':case['id'],'text':case['text']},(key,));token=CURRENT.set(cap);status=200;output=None;errors=[]
   try:
    async with httpx.AsyncClient(timeout=25,trust_env=False,event_hooks=hooks()) as client:
     parsed=await asyncio.wait_for(parse_with_provider(case['text'],client,key,model),timeout=50)
    output=parsed.model_dump()
    got=[{'name':e.rawName,'sets':[{'weight':s.load.value,'unit':s.load.unit,'reps':s.reps,'status':s.status} for s in e.sets]} for e in parsed.exercises]
    if got!=case['expected']:errors.append('核心记录与预先固定的期望不符')
   except Exception as exc:
    status=422;errors.append(getattr(exc,'reason',type(exc).__name__))
   finally:CURRENT.reset(token)
   record={'id':case['id'],'split':case['split'],'text':case['text'],'expected':case['expected'],'output':output,'pass':not errors,'errors':errors,'elapsedMs':round((time.perf_counter()-started)*1000),'diagnostic':cap.finish(status)}
   results.append(record)
   (OUT/f'{MODE}-results.json').write_text(json.dumps({'mode':MODE,'model':model,'promptSha256':hashlib.sha256(PROMPT.encode()).hexdigest(),'codeSha256':hashlib.sha256((ROOT/'backend/app.py').read_bytes()+(ROOT/'backend/workout_candidates.py').read_bytes()).hexdigest(),'fixtureSha256':hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),'cases':results},ensure_ascii=False,indent=2))
   print(json.dumps({'id':case['id'],'pass':record['pass'],'calls':len(record['diagnostic']['attempts']),'errors':errors},ensure_ascii=False),flush=True)
 await asyncio.gather(*(run(c) for c in CASES))
 print(json.dumps({'mode':MODE,'passed':sum(r['pass'] for r in results),'total':len(results),'providerCalls':sum(len(r['diagnostic']['attempts']) for r in results)}),flush=True)
asyncio.run(main())
