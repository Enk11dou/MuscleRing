import {browserDebugSettings,saveBrowserDebug} from './browser-debug.ts';
import type {DebugRecord} from './browser-debug.ts';
type DebugMode='browser'|'local'|'off';
let modePromise:Promise<DebugMode>|undefined;
export function debugMode():Promise<DebugMode>{
 return modePromise??=fetch('/api/v1/health').then(async r=>{
  const data:unknown=await r.json();
  const mode:DebugMode=data&&typeof data==='object'&&'debugMode' in data&&data.debugMode==='browser'?'browser':data&&typeof data==='object'&&'setupAllowed' in data&&data.setupAllowed===false?'off':'local';
  try{sessionStorage.setItem('musclering-debug-mode',mode);}catch{console.warn('调试模式仅在本页保留');}
  return mode;
 }).catch(()=>{try{return sessionStorage.getItem('musclering-debug-mode')==='browser'?'browser':'off';}catch{return 'off';}});
}
function failureRecord(path:string,init:RequestInit,status:number,code:string,duration:number):DebugRecord{
 let request:Record<string,unknown>={};try{const raw:unknown=JSON.parse(typeof init.body==='string'?init.body:'{}');if(raw&&typeof raw==='object'&&!Array.isArray(raw))request=raw as Record<string,unknown>;}catch{request={unreadable:true};}
 return {id:crypto.randomUUID().replaceAll('-',''),created:Date.now()/1000,path,request,attempts:[],errors:[{stage:'connection',code,note:'未收到完整云端诊断；无法据此判断模型是否实际执行'}],httpStatus:status,durationMs:duration,truncated:false};
}
export async function aiFetch(path:string,init:RequestInit):Promise<Response>{
 const mode=await debugMode();let capture=false;
 if(mode==='browser')try{capture=(await browserDebugSettings()).enabled;}catch{console.warn('浏览器调试存储不可用，本次AI请求继续');}
 const headers=new Headers(init.headers);if(capture)headers.set('X-MuscleRing-Browser-Debug','1');const started=performance.now();
 let response:Response;
 try{response=await fetch(path,{...init,headers});}
 catch(error){
  if(capture)try{await saveBrowserDebug(failureRecord(path,init,0,error instanceof Error?error.name:'connection_error',Math.round(performance.now()-started)));}catch{console.warn('连接失败的调试副本未能保存');}
  throw error;
 }
 if(!capture)return response;
 let body:Record<string,unknown>;
 try{const value:unknown=await response.clone().json();if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('not_json_object');body=value as Record<string,unknown>;}
 catch{try{await saveBrowserDebug(failureRecord(path,init,response.status,'invalid_response',Math.round(performance.now()-started)));}catch{console.warn('错误响应的调试副本未能保存');}return response;}
 try{await saveBrowserDebug(body.debugTrace??failureRecord(path,init,response.status,'missing_server_trace',Math.round(performance.now()-started)));}catch{console.warn('本条AI调试副本未能保存，训练结果仍保留');}
 if(!('debugTrace' in body))return response;
 delete body.debugTrace;const cleanHeaders=new Headers(response.headers);cleanHeaders.delete('Content-Length');cleanHeaders.delete('Content-Encoding');
 return new Response(JSON.stringify(body),{status:response.status,statusText:response.statusText,headers:cleanHeaders});
}
