"""Conservative text-to-table extraction. Unknown clauses stay visible to the AI."""
import json,re
from pathlib import Path
NUM=r'(?:\d+(?:\.\d+)?|[一二两三四五六七八九十百]+)'
UNIT=r'(?:kg|公斤|千克|lb|磅)'
WEIGHT=re.compile(r'(?P<n>'+NUM+r')\s*(?P<u>'+UNIT+r')',re.I)
REPS=re.compile(r'(?P<n>'+NUM+r')\s*(?:次|下|个)')
COUNT=re.compile(r'(?<!第)(?P<n>'+NUM+r')\s*组')
ORDINAL=re.compile(r'第'+NUM+r'组')
NAMES=json.loads(Path(__file__).with_name('exercise_names.json').read_text())
NAME_RE=re.compile('|'.join(re.escape(n) for n in NAMES),re.I)
def number(s):
 try:return float(s) if '.' in s else int(s)
 except ValueError:
  digits={c:i for i,c in enumerate('零一二三四五六七八九')};digits['两']=2
  if s in digits:return digits[s]
  if '百' in s:return None
  if '十' in s:
   a,b=s.split('十',1);return (digits.get(a,1) if a else 1)*10+(digits.get(b,0) if b else 0)
  return None

def _set(w=None,u=None,r=None,status='completed',kind='unknown',basis='unknown',count=None):
 return {'load':{'value':w,'unit':u,'basis':basis,'implementCount':count},'reps':r,'status':status,'kind':kind}

def _parse(body,prefix,source):
 counts=[m for m in COUNT.finditer(body) if not any(o.start()<=m.start()<o.end() for o in ORDINAL.finditer(body))]
 count=number(counts[0]['n']) if len(counts)==1 else None
 if count is not None and (not isinstance(count,int) or count<1 or count>500):return [],False,None
 weights=[(number(m['n']),'kg' if m['u'].lower() in {'kg','公斤','千克'} else 'lb',m) for m in WEIGHT.finditer(body)]
 reps=[(number(m['n']),m) for m in REPS.finditer(body)]
 # Multiplication shorthand such as 6kg×12 has no explicit 次 suffix.
 if not reps:
  reps=[(number(m['n']),m) for m in re.finditer(UNIT+r'\s*[×x*]\s*(?P<n>'+NUM+r')(?!\s*组)',body,re.I)]
 if any(v is None for v,_,_ in weights) or any(not isinstance(v,int) or v<1 for v,_ in reps):return [],False,None
 future=bool(re.search(r'明天|下次|计划|准备|打算',prefix+body))
 mixed=bool(re.search(r'实际|跳过|没做|未做|没完成|只完成|原计划',body))
 status='planned' if future else 'completed'
 start=bool(re.search(UNIT+r'\s*(?:开始|起)|(?:起始|初始)重量',body,re.I))
 basis='assisted' if re.search('辅助|助力',prefix+body) else 'per_implement' if re.search('每只|单只',body) else 'total_external' if re.search('总重量|总重',body) else 'bodyweight' if '自重' in prefix+body else 'unknown'
 implement=re.search('('+NUM+r')只(?:哑铃|壶铃|器械)',body)
 implements=number(implement[1]) if implement and basis=='per_implement' else None
 n=count or max(len(weights),len(reps),0)
 if n<1:return [],False,None
 if n>500:return [],False,None
 ambiguous=len(counts)>1 or mixed or bool(re.search(r'-\s*\d|大约|左右|到|至|或者|还是|分别.*(?:重量|kg).*不确定',body))
 rows=[]
 for i in range(n):
  w,u=None,None
  if len(weights)==n:w,u,_=weights[i]
  elif len(weights)==1 and (not start or i==0):w,u,_=weights[0]
  r=reps[i][0] if len(reps)==n else reps[0][0] if len(reps)==1 else None
  if len(reps)==n:
   pos=reps[i][1].start()
   last_weight=max((m.start() for _,_,m in weights if m.start()<pos),default=-1)
   last_unknown=max((m.start() for m in re.finditer('空重量|重量空着|重量没记|重量没写',body) if m.start()<pos),default=-1)
   if last_unknown>last_weight:w,u=None,None
  if basis=='bodyweight':w,u=None,None
  rows.append(_set(w,u,r,status,basis=basis,count=implements))
 # Strip only understood role tokens. Any remaining words/numbers make this
 # a partial candidate rather than authoritative data.
 rest=body
 for pattern in [WEIGHT,REPS,COUNT,ORDINAL]:rest=pattern.sub('',rest)
 rest=re.sub(r'[×x*]\s*'+NUM,'',rest,flags=re.I)
 rest=re.sub(NUM+r'\s*秒','',rest)
 rest=re.sub(r'(?:每只|单只|两只哑铃|两只壶铃|做了|做|完成|每组|每|各|一共|总共|共|从|开始|起始重量|初始重量|起|重量没记|次数没记|次数没写|重量没写|没有重量|空重量|没记|未知|重量|次数|自重|总重量|总重|今天|明天|计划|准备|打算|下次|先|用|是|分别|热身|正式|递减|组)','',rest)
 rest=re.sub(r'[\s，,、；;。:：()（）×*]','',rest)
 complete=not rest and not ambiguous and len(weights) in {0,1,n} and len(reps) in {0,1,n}
 # Explicit ordinal lists and warmup/working annotations need AI assignment.
 if ORDINAL.search(body) or re.search('热身|正式|递减',body):complete=False
 # A count may still be certain when other details/notes are unparsed.
 count_fact=count if len(counts)==1 and not ambiguous and not rest else None
 for i,row in enumerate(rows):row.update(position=i+1,sourceText=source)
 return rows,complete,count_fact

def _segment_candidates(text,offset,context):
 matches=[(m.start(),m.end(),m.group()) for m in NAME_RE.finditer(text)]
 # A leading literal name may be a custom exercise or a qualified library name.
 # Do not turn sentence instructions or performance commentary into a name.
 leading=re.match(r'\s*(?:(?:今天|刚才|明天|下次|我)\s*)?([^\d，,；;\n]{1,30}?)\s*(?='+NUM+r'\s*(?:组|'+UNIT+r'))',text,re.I)
 if leading:
  name=leading.group(1).strip(' ：:')
  if not re.search(r'练|做|了|计划|准备|打算|每|第|共|重量|次数|完成|跳过|没|热身|正式|递减',name):
   first=leading.start(1);last=leading.end(1)
   matches=[(first,last,name)]+[m for m in matches if m[0]>=last]
 entries=[];unparsed=[]
 for i,(start,name_end,name) in enumerate(matches):
  if text[max(0,start-2):start]=='自重':
   start-=2;name=text[start:name_end]
  end=matches[i+1][0] if i+1<len(matches) else len(text)
  if i+1<len(matches) and text[max(0,end-2):end]=='自重':end-=2
  source=text[start:end].strip(' \n，,；;。')
  body=text[name_end:end];prefix=context+(text[:start] if i==0 else text[:matches[0][0]])
  rows,complete,count=_parse(body,prefix+name,source)
  entries.append({'rawName':name,'sourceText':source,'sourceStart':offset+start,'sourceEnd':offset+end,'complete':complete,'explicitCount':count,'sets':rows})
  if not complete:unparsed.append(source)
 if not matches:unparsed=[text] if text.strip() else []
 elif text[:matches[0][0]].strip():unparsed.insert(0,text[:matches[0][0]])
 return entries,unparsed


def extract_candidates(text):
 # New lines and semicolons fence off actions, including unfamiliar ones.
 # Numeric-only continuation lines belong to the preceding action; arbitrary
 # prose is kept unparsed instead of borrowing its numbers for a known action.
 segments=[]
 for m in re.finditer(r'[^\n；;]+',text):
  chunk=m.group()
  continuation=re.match(r'\s*(?:(?:每组|第'+NUM+r'组)\s*)?'+NUM+r'\s*(?:组|次|下|个|'+UNIT+r')',chunk,re.I)
  if segments and continuation and not NAME_RE.search(chunk):segments[-1][1]=m.end()
  else:segments.append([m.start(),m.end()])
 entries=[];unparsed=[]
 context=''
 for start,end in segments:
  segment=text[start:end]
  found,remaining=_segment_candidates(segment,start,context)
  # Detached commentary can qualify the previous action (e.g. 第一组热身).
  # Keep it visible to AI and do not hard-lock that action's interpretation.
  if not found and remaining and entries:
   entries[-1].update(complete=False,explicitCount=None)
  if found and not entries and not context:
   context=segment[:found[0]['sourceStart']-start]
  entries.extend(found);unparsed.extend(remaining)
  # Only standalone intent headers propagate to later action lines.
  if not found and re.fullmatch(r'\s*(?:今天|明天|下次|计划|准备|打算|训练|[：: ])+\s*',segment):context+=segment
 return {'entries':entries,'unparsed':unparsed,'coverage':'full' if entries and not unparsed and all(e['complete'] for e in entries) else 'partial'}

def candidate_issues(candidate,exercises):
 issues=[];groups={}
 for e in candidate['entries']:groups.setdefault(e['rawName'],[]).append(e)
 actual={e.rawName.strip():e for e in exercises}
 for name,entries in groups.items():
  # Library membership alone is insufficient: only fully parsed literal action
  # clauses can constrain AI. Guessed custom/background labels never hard-lock.
  if name not in NAMES:continue
  e=actual.get(name);all_full=all(x['complete'] for x in entries)
  if not all_full:
   totals=[re.search(r'(?:一共|总共|共)\s*(?P<n>'+NUM+r')\s*组',x['sourceText']) for x in entries]
   safe=all(totals) and not any(re.search(r'计划|没做|未做|实际|只完成|到|至|或者|还是',x['sourceText']) for x in entries)
   values=[number(m['n']) for m in totals if m is not None]
   if safe and all(isinstance(n,int) and 1<=n<=500 for n in values):
    expected=sum(values)
    if e is None or len(e.sets)!=expected:issues.append({'field':name+'.sets','rule':'explicit_total_count','expected':expected,'actual':len(e.sets) if e else 0})
   continue
  counts=[x['explicitCount'] if x['explicitCount'] is not None else len(x['sets']) if x['complete'] else None for x in entries]
  if all(c is not None for c in counts):
   expected=sum(counts)
   if e is None or len(e.sets)!=expected:issues.append({'field':name+'.sets','rule':'count','expected':expected,'actual':len(e.sets) if e else 0,'sourceText':'\n'.join(x['sourceText'] for x in entries)})
  if e and all_full and len(e.sets)==sum(len(x['sets']) for x in entries):
   for i,(want,got) in enumerate(zip([s for x in entries for s in x['sets']],e.sets)):
    pairs=[('weight',want['load']['value'],got.load.value),('unit',want['load']['unit'],got.load.unit),('reps',want['reps'],got.reps),('status',want['status'],got.status)]
    for field,a,b in pairs:
     if a!=b:issues.append({'field':name+f'.sets.{i}.'+field,'rule':'explicit_fact','expected':a,'actual':b,'sourceText':want['sourceText']})
 return issues[:100]


def semantic_issues(text,exercises,declared_compact=False):
 """Reject explicit semantic contradictions; never substitute guessed records."""
 issues=[];candidate=extract_candidates(text)
 for e in exercises:
  sources=[x['sourceText'] for x in candidate['entries'] if x['rawName']==e.rawName]
  source='\n'.join(sources) or '\n'.join(s.sourceText for s in e.sets)
  rule=None
  if not declared_compact and re.search(NUM+r'\s*[×x*]\s*'+NUM+r'\s*[×x*]\s*'+NUM,source,re.I):rule='undeclared_numeric_order: 此项数字顺序未声明，留unresolved，不生成组'
  elif re.search(NUM+r'\s*(?:到|至|[-~～])\s*'+NUM+r'\s*组',source):rule='unknown_set_count: 实际组数为范围，留unresolved，不生成确定组'
  elif re.search(NUM+r'\s*(?:到|至|[-~～])\s*'+NUM+r'\s*(?:次|个|下)',source) and any(s.reps is not None for s in e.sets):rule='unknown_reps: 范围次数不是实际次数，保留组数但reps=null'
  elif re.search(r'两段.{0,12}(?:同一组|一组)',source):rule='unsupported_segments: 当前无法表达一组多段，留unresolved，不拆组'
  elif re.fullmatch(r'(?:练了|练|做了|做)?(?:胸|背|腿|肩|手臂|胸部|背部|腿部)',e.rawName) and re.search(r'动作.{0,8}(?:没记|未记|未知)',text):rule='missing_action: 部位不是明确动作，留unresolved，不编造动作'
  elif re.search(r'没有额外负重|无额外负重',text) and re.search(r'引体|俯卧撑',e.rawName) and any(s.load.value is not None for s in e.sets):rule='bodyweight_not_external: 体重不是额外负重，load.value=null'
  elif not WEIGHT.search(source) and not declared_compact and any(s.load.unit is not None for s in e.sets):rule='unknown_unit: 此项未声明重量单位，unit=null'
  if rule:issues.append({'field':e.rawName+'.sets','rule':rule})
 return issues
