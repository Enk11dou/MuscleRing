/** Request-owned cloud diagnostics; never shares a store with training records. */
export interface DebugSettings {enabled:boolean;retentionDays:1|7|30;maxRecords:number;maxBytes:number}
export interface DebugAttempt {number:number;request:{instructions?:string;input?:unknown;model?:string;[key:string]:unknown};rawResponse?:string;httpStatus?:number;durationMs?:number;usage?:unknown;promptHash?:string}
export interface DebugRecord {id:string;created:number;path:string;request:Record<string,unknown>;attempts:DebugAttempt[];errors:unknown[];httpStatus:number;durationMs:number;truncated:boolean;clientFailed?:boolean;promptVersion?:string;candidateTable?:unknown;aiReview?:unknown;parseAttempts?:number;result?:unknown}
const defaults:DebugSettings={enabled:true,retentionDays:7,maxRecords:100,maxBytes:20*1024*1024};
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function validDebugRecord(value:unknown):value is DebugRecord {
 if(!object(value)||typeof value.id!=='string'||!/^[a-f0-9]{32}$/.test(value.id)||typeof value.created!=='number'||!Number.isFinite(value.created)||typeof value.path!=='string'||!['/api/v1/parse-workout','/api/v1/training-advice','/api/v1/suggest-next','/api/v1/workout-sheet','/api/v1/workout-agent'].includes(value.path)||!object(value.request)||!Array.isArray(value.attempts)||!Array.isArray(value.errors)||typeof value.httpStatus!=='number'||typeof value.durationMs!=='number'||typeof value.truncated!=='boolean')return false;
 return value.attempts.every(a=>object(a)&&Number.isInteger(a.number)&&object(a.request)&&(a.rawResponse===undefined||typeof a.rawResponse==='string')&&(a.request.instructions===undefined||typeof a.request.instructions==='string')&&(a.request.model===undefined||typeof a.request.model==='string')&&(a.promptHash===undefined||typeof a.promptHash==='string'));
}
function update<T>(work:(rows:DebugRecord[],settings:DebugSettings)=>T):Promise<T>{
 return new Promise((resolve,reject)=>{
  const opening=indexedDB.open('musclering-ai-debug',1);
  opening.onupgradeneeded=()=>{opening.result.createObjectStore('records',{keyPath:'id'});opening.result.createObjectStore('settings',{keyPath:'id'});};
  opening.onerror=()=>reject(new Error('浏览器调试记录无法打开；训练记录不受影响'));
  opening.onblocked=()=>reject(new Error('调试记录被另一页面占用，请关闭旧页面后重试'));
  opening.onsuccess=()=>{
   const db=opening.result;const tx=db.transaction(['records','settings'],'readwrite');let result:T;
   tx.oncomplete=()=>{db.close();resolve(result);};tx.onerror=()=>{db.close();reject(new Error('调试记录保存失败，可能空间不足；训练结果仍保留'));};tx.onabort=()=>{db.close();reject(new Error('调试记录操作中断，训练记录不受影响'));};
   const records=tx.objectStore('records'),config=tx.objectStore('settings');const all=records.getAll(),setting=config.get('settings');let pending=2;
   function ready(){
    if(--pending)return;
    try{
     const raw:unknown=setting.result;
     const settings:DebugSettings={...defaults,...(object(raw)?{enabled:raw.enabled!==false,retentionDays:[1,7,30].includes(Number(raw.retentionDays))?Number(raw.retentionDays) as 1|7|30:7}:{})};
     let rows=(all.result as unknown[]).filter(validDebugRecord).filter(r=>r.created>=Date.now()/1000-settings.retentionDays*86400).sort((a,b)=>b.created-a.created);
     result=work(rows,settings);
     rows=rows.filter(r=>r.created>=Date.now()/1000-settings.retentionDays*86400).slice(0,settings.maxRecords);
     let bytes=rows.reduce((total,r)=>total+new TextEncoder().encode(JSON.stringify(r)).length,0);
     while(bytes>settings.maxBytes&&rows.length){bytes-=new TextEncoder().encode(JSON.stringify(rows.pop())).length;}
     records.clear();for(const row of rows)records.put(row);config.put({id:'settings',...settings});
    }catch{tx.abort();}
   }
   all.onsuccess=ready;setting.onsuccess=ready;
  };
 });
}
export async function saveBrowserDebug(record:unknown){
 if(!validDebugRecord(record))throw new Error('云端调试记录格式不完整');
 if(new TextEncoder().encode(JSON.stringify(record)).length>2*1024*1024)throw new Error('本条调试副本过大，未保存；训练结果仍保留');
 return update((rows,settings)=>{if(settings.enabled&&!rows.some(r=>r.id===record.id))rows.push(record);rows.sort((a,b)=>b.created-a.created);});
}
export function browserDebugSettings(){return update((_rows,settings)=>({...settings}));}
export function browserDebugRequest(path:string,body?:unknown):Promise<unknown>{
 return update((rows,settings)=>{
  if(path==='records')return {scope:'browser',settings:{...settings},records:rows.map(r=>({id:r.id,created:r.created,path:r.path,httpStatus:r.httpStatus,durationMs:r.durationMs,truncated:r.truncated,clientFailed:r.clientFailed,requestId:typeof r.request.requestId==='string'?r.request.requestId:null,attemptCount:r.attempts.length,errorCount:r.errors.length}))};
  if(path==='export')return {format:'musclering-ai-debug-v1',scope:'browser',records:[...rows]};
  if(path==='settings'&&object(body)&&typeof body.enabled==='boolean'&&[1,7,30].includes(Number(body.retentionDays))){settings.enabled=body.enabled;settings.retentionDays=Number(body.retentionDays) as 1|7|30;return {...settings};}
  if(path==='clear'&&object(body)&&body.confirm==='clear-debug-records'){rows.splice(0);return {ok:true};}
  const match=/^records\/([a-f0-9]{32})(\/client-error)?$/.exec(path),record=rows.find(r=>r.id===match?.[1]);
  if(record&&match?.[2]&&object(body)&&typeof body.code==='string'){
   record.clientFailed=true;if(record.errors.length<100)record.errors.push({stage:'frontend',code:body.code});return {ok:true};
  }
  if(record&&!match?.[2])return record;
  throw new Error('调试记录不存在或已到期');
 });
}
