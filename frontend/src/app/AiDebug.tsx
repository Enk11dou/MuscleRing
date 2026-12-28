import {debugMode} from './ai-fetch.ts';
import {browserDebugRequest} from './browser-debug.ts';
import {useEffect,useRef,useState} from 'react';
import {download} from './ui.tsx';
interface Summary {id:string;created:number;path:string;httpStatus:number;durationMs:number;attemptCount:number;errorCount:number;truncated:boolean;requestId:string|null;clientFailed?:boolean}
interface Settings {enabled:boolean;retentionDays:1|7|30;maxRecords:number;maxBytes:number}
interface Index {scope?:'browser';settings:Settings;records:Summary[]}
interface Attempt {number:number;request:{instructions?:string;input?:unknown;model?:string;[key:string]:unknown};rawResponse?:string;httpStatus?:number;durationMs?:number;usage?:unknown;promptHash?:string}
interface Detail {id:string;created:number;request:unknown;result?:unknown;attempts:Attempt[];errors:unknown[];httpStatus:number;durationMs:number;truncated:boolean;promptVersion?:string;candidateTable?:unknown;aiReview?:unknown;parseAttempts?:number}
const headers={'X-MuscleRing-Debug':'1','Content-Type':'application/json'};
async function request<T>(path:string,body?:unknown):Promise<T>{
 if(await debugMode()==='browser')return await browserDebugRequest(path,body) as T;
 const response=await fetch('/api/v1/debug/'+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const value:unknown=await response.json();
 if(!response.ok)throw new Error(value&&typeof value==='object'&&'detail' in value&&typeof value.detail==='string'?value.detail:'调试记录读取失败');
 return value as T;
}
const format=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value,null,2);
function Field({name,value}:{name:string;value:unknown}){return <label className="field">{name}<textarea aria-label={name} readOnly value={format(value)??'未返回'}/></label>;}
export function AiDebug(){
 const [index,setIndex]=useState<Index|null>(null),[detail,setDetail]=useState<Detail|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false);
 const generation=useRef(0);
 useEffect(()=>{let active=true;void request<Index>('records').then(v=>{if(active)setIndex(v);}).catch(e=>{if(active&&!String(e).includes('未开放')&&!String(e).includes('仅限'))setError('调试记录暂不可用');});return()=>{active=false;generation.current++;};},[]);
 if(!index)return error?<details className="card"><summary>AI 调试记录 · 本机</summary><p role="alert">{error}</p></details>:null;
 async function run(work:()=>Promise<void>){setBusy(true);setError('');try{await work();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}}
 return <details className="card"><summary>AI 调试记录 · {index.scope==='browser'?'当前浏览器':'本机'}</summary><p className="muted">{index.scope==='browser'?'仅保存此浏览器发起的调用，含训练原文、完整指令、回复和报错，不包含密钥和认证请求头。其他浏览器无法读取；清除浏览器数据后会丢失，可先导出。未收到响应的调用仅保留连接诊断。':'保存本服务的训练识别和训练建议调用，含训练原文、完整指令及回复。仅服务器本机可查看，不包含密钥和认证请求头。'}开启前的调用无法追溯。</p>
  <label className="check-line"><input type="checkbox" aria-label="记录AI调试信息" checked={index.settings.enabled} disabled={busy} onChange={e=>{const enabled=e.target.checked,previous=index.settings;setIndex({...index,settings:{...previous,enabled}});void run(async()=>{try{const settings=await request<Settings>('settings',{enabled,retentionDays:previous.retentionDays});setIndex(value=>value?{...value,settings}:value);}catch(error){setIndex(value=>value?{...value,settings:previous}:value);throw error;}});}}/>记录后续调用</label>
  <label className="field">保留时间<select aria-label="调试记录保留时间" value={index.settings.retentionDays} disabled={busy} onChange={e=>{const retentionDays=Number(e.target.value);void run(async()=>{await request<Settings>('settings',{enabled:index.settings.enabled,retentionDays});generation.current++;setDetail(null);setIndex(await request<Index>('records'));});}}><option value="1">1天</option><option value="7">7天</option><option value="30">30天</option></select></label>
  <p className="muted">最多{index.settings.maxRecords}条 / {Math.round(index.settings.maxBytes/1024/1024)}MB，超限自动删除最早记录。过长回复的调试副本会标明截断。</p>
  <div className="actions"><button className="secondary" disabled={busy} onClick={()=>void run(async()=>{generation.current++;setDetail(null);setIndex(await request<Index>('records'));})}>刷新调试记录</button><button className="secondary" disabled={busy||!index.records.length} onClick={()=>void run(async()=>download('MuscleRing-AI-debug.json',await request<unknown>('export')))}>导出调试记录</button><button className="action-delete" disabled={busy||!index.records.length} onClick={()=>setConfirm(true)}>清空调试记录</button></div>
  {confirm&&<div role="group" aria-label="确认清空调试记录"><p>只清除调试记录，不删除训练。</p><div className="actions"><button className="secondary" onClick={()=>setConfirm(false)}>取消清空</button><button className="action-delete" disabled={busy} onClick={()=>void run(async()=>{await request('clear',{confirm:'clear-debug-records'});generation.current++;setDetail(null);setConfirm(false);setIndex(await request<Index>('records'));})}>确认清空调试记录</button></div></div>}
  {error&&<p role="alert" className="alert error">{error}</p>}
  {!index.records.length&&<p>暂无调试记录。发起一次训练识别或建议后刷新。</p>}
  {index.records.map(r=><button className="training-row" key={r.id} disabled={busy} onClick={()=>void run(async()=>{const token=++generation.current;const value=await request<Detail>('records/'+r.id);if(generation.current===token)setDetail(value);})}><span className="row-title"><strong>{new Date(r.created*1000).toLocaleString('zh-CN')} · {r.path.endsWith('workout-agent')?'训练助手':r.path.endsWith('agent-lab')?'训练助手验证':r.path.endsWith('workout-sheet')?'训练单整理与修改':r.path.endsWith('parse-workout')?'训练识别':'训练建议'}</strong><small>{r.clientFailed?'前端校验失败':r.httpStatus===200?'成功':'失败 '+r.httpStatus} · {r.attemptCount}次调用 · {r.errorCount}条诊断 · {r.durationMs}ms{r.truncated?' · 副本有截断':''}</small></span><span>详情 ›</span></button>)}
  {detail&&<section aria-label="AI调试详情"><h3>调用详情</h3><p>记录编号：{detail.id}</p><p>HTTP {detail.httpStatus} · {detail.durationMs}ms · {detail.promptVersion}</p>{detail.truncated&&<p className="warning-text">此调试副本过长，部分响应被截断；实际AI解析输入输出未因此截断。</p>}<Field name="原始请求" value={detail.request}/>{detail.candidateTable!==undefined&&<Field name="程序候选表" value={detail.candidateTable}/>}{detail.attempts.map(a=><section key={a.number}><h3>第{a.number}次调用 · {a.request.model} · HTTP {a.httpStatus??'未完成'}</h3>{a.promptHash&&<small>指令校验码：{a.promptHash.slice(0,12)}</small>}<Field name={'第'+a.number+'次完整指令'} value={a.request.instructions}/><Field name={'第'+a.number+'次发送输入'} value={a.request.input}/><details><summary>完整参数（含返回结构约束）</summary><Field name={'第'+a.number+'次参数'} value={a.request}/></details><Field name={'第'+a.number+'次原始回复'} value={a.rawResponse}/>{a.usage!==undefined&&<Field name={'第'+a.number+'次用量'} value={a.usage}/>}</section>)}{detail.aiReview!==undefined&&<Field name="AI核对与纠正" value={detail.aiReview}/>}<Field name="错误与校验详情" value={detail.errors}/><Field name="程序整理结果" value={detail.result}/><button className="secondary" onClick={()=>download('MuscleRing-AI-debug-'+detail.id+'.json',detail)}>导出本条</button></section>}
 </details>;
}
