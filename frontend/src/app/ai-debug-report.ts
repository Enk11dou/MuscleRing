import {debugMode} from './ai-fetch.ts';
import {browserDebugRequest} from './browser-debug.ts';
export function reportDebugFailure(id:string|null|undefined,code:'response_contract'|'exercise_source'|'region_mapping'|'set_source'|'record_validation'|'advice_contract'|'advice_apply'){
 if(!id)return;
 void debugMode().then(async mode=>{if(mode==='browser'){await browserDebugRequest('records/'+id+'/client-error',{code});return;}
 void fetch('/api/v1/debug/records/'+encodeURIComponent(id)+'/client-error',{method:'POST',headers:{'Content-Type':'application/json','X-MuscleRing-Debug':'1'},body:JSON.stringify({code})}).then(response=>{if(!response.ok)console.warn('AI前端校验诊断未能写入');}).catch(()=>console.warn('AI前端校验诊断未能写入'));
 }).catch(()=>console.warn('AI前端校验诊断未能写入'));
}
