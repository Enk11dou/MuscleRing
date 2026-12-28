import {debugMode} from './ai-fetch.ts';
import {browserDebugSettings,saveBrowserDebug} from './browser-debug.ts';
import {HttpAgent} from '@ag-ui/client';
import type {Message} from '@ag-ui/client';
import {blankSet,parseForm,toRecord,uid} from './model.ts';
import type {WorkoutForm,FormSet} from './model.ts';
import type {SheetResult,SheetEvent,Marks} from './sheet.ts';
import {validRegions,validRoles} from '../domain/regions.ts';
import type {RegionId} from '../domain/regions.ts';

export interface AgentSet {id:string;weight:number|null;unit:'kg'|'lb'|null;reps:number|null;rpe:number|null;notes:string;status?:FormSet['status']|null;basis?:FormSet['basis']|null}
export interface AgentSheet {mode:'plan'|'record';title:string;local_date?:string|null;notes?:string;exercises:{id:string;name:string;region_ids?:RegionId[]|null;secondary_ids?:RegionId[]|null;sets:AgentSet[]}[]}
interface AgentState {sheet:AgentSheet;undo:AgentSheet[];revision:number;summary:string}
const numeric=(s:string|undefined)=>{if(!s?.trim())return null;if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.trim()))throw new Error('先检查表格中的数值，未记的可留空');return Number(s);};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function agentSnapshot(form:WorkoutForm):AgentSheet {
 if(form.exercises.some(e=>!e.rawName.trim()&&e.sets.some(s=>s.weight||s.reps||s.notes||s.rpe)))throw new Error('请先给已填写数据的动作补上名称');
 return {mode:form.intent==='record'||!form.intent?'record':'plan',title:'训练单',local_date:form.localDate,notes:form.notes,exercises:form.exercises.filter(e=>e.rawName.trim()).map(e=>({id:e.id,name:e.rawName,region_ids:e.regionIds??null,...(e.suggestedSecondary?{secondary_ids:e.suggestedSecondary}:{}),sets:e.sets.map(s=>({id:s.id,weight:numeric(s.weight),unit:s.unit,reps:numeric(s.reps),rpe:numeric(s.rpe),notes:s.notes,status:s.status,basis:s.basis}))}))};
}
function checkedSheet(value:unknown):AgentSheet {
 if(!object(value)||!['plan','record'].includes(String(value.mode))||typeof value.title!=='string'||!Array.isArray(value.exercises)||value.exercises.length>30)throw new Error('Agent训练单格式无效，原表保留');
 const ids=new Set<string>();let groups=0;
 const id=(v:unknown)=>{if(typeof v!=='string'||!v||ids.has(v))throw new Error('动作或组ID无效');ids.add(v);};
 for(const e of value.exercises){
  if(!object(e)||typeof e.name!=='string'||!e.name.trim()||!Array.isArray(e.sets)||!e.sets.length)throw new Error('动作格式无效');id(e.id);
  if(e.secondary_ids!=null&&!validRoles(e.region_ids,e.secondary_ids))throw new Error('主力与协同部位无效');
  if(e.region_ids!=null&&!validRegions(e.region_ids))throw new Error('关联部位无效');
  for(const s of e.sets){
   if(!object(s))throw new Error('组格式无效');id(s.id);groups++;
   for(const field of ['weight','reps','rpe']){const n=s[field];if(n!==null&&(typeof n!=='number'||!Number.isFinite(n)||n<0||n>10000||(field==='reps'&&(!Number.isInteger(n)||n<1))||(field==='rpe'&&n>10)))throw new Error('Agent组数值无效');}
   if(!['kg','lb',null].includes(s.unit as null)||typeof s.notes!=='string'||s.notes.length>20000||(s.status!=null&&!['completed','planned','skipped'].includes(String(s.status)))||(s.basis!=null&&!['unknown','bodyweight','assisted','total_external','per_implement'].includes(String(s.basis))))throw new Error('Agent组字段无效');
  }
 }
 if(groups>200)throw new Error('单次最多200组');
 if(value.local_date!=null&&(typeof value.local_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value.local_date)||new Date(value.local_date+'T12:00:00Z').toISOString().slice(0,10)!==value.local_date))throw new Error('训练日期无效');
 if(value.notes!==undefined&&typeof value.notes!=='string')throw new Error('训练备注无效');
 return structuredClone(value) as unknown as AgentSheet;
}
const keepNumber=(n:number|null,old?:string)=>old!==undefined&&numeric(old)===n?old:n===null?'':String(n);
/** Stable-ID merge: only Agent-owned values change; metadata, original source and load convention survive. */
export function applyAgentSheet(form:WorkoutForm,text:string,value:unknown):SheetResult {
 const sheet=checkedSheet(value),old=new Map(form.exercises.map(e=>[e.id,e]));
 const owners=new Map(form.exercises.flatMap(e=>e.sets.map(s=>[s.id,e.id] as const)));
 const exercises=sheet.exercises.map(e=>{
  const before=old.get(e.id),renamed=before&&before.rawName!==e.name;
  const sets=e.sets.map(s=>{
   if(owners.has(s.id)&&owners.get(s.id)!==e.id)throw new Error('训练组归属变化，未应用');
   const previous=before?.sets.find(x=>x.id===s.id);
   return {...(previous??{...blankSet('kg'),sourceText:text}),id:s.id,weight:keepNumber(s.weight,previous?.weight),reps:keepNumber(s.reps,previous?.reps),unit:s.unit,notes:s.notes,
    ...(s.rpe!==null||previous?.rpe!==undefined?{rpe:keepNumber(s.rpe,previous?.rpe)}:{}),status:s.status??previous?.status??(sheet.mode==='plan'?'planned':'completed'),basis:s.basis??previous?.basis??'unknown'};
  });
  const base={...before};
  // A text edit to sets must not replace an existing mapping or a manual opt-out.
  if(!renamed&&before?.regionIds&&before.suggestedSecondary===undefined)return {...before,sets};
  if(renamed||e.region_ids!=null&&JSON.stringify(e.region_ids)!==JSON.stringify(before?.regionIds)){
    delete base.autoMapped;delete base.secondaryIds;delete base.suggestedSecondary;delete base.regionIds;
    if(e.region_ids!=null)base.suggestedSecondary=null;
  }
  if(e.secondary_ids&&!base.secondaryIds)base.suggestedSecondary=e.secondary_ids;
  return {...base,id:e.id,rawName:e.name,exerciseId:renamed?null:before?.exerciseId??null,
   ...(e.region_ids!=null?{regionIds:e.region_ids}:renamed?{regionIds:[]}:{}),sets};
 });
 const next=parseForm({...form,intent:sheet.mode==='plan'?'execute_plan':'record',localDate:sheet.local_date??form.localDate,notes:sheet.notes??form.notes,exercises});
 if(next.exercises.length)toRecord(next);
 const marks:Marks={};let count=0;
 for(const e of next.exercises){const before=old.get(e.id);if(!before||before.rawName!==e.rawName){marks[e.id]=[before?'rawName':'new'];count++;}
  for(const s of e.sets){const prev=before?.sets.find(x=>x.id===s.id);const changes=prev?(['weight','unit','reps','rpe','notes','status','basis'] as const).filter(k=>s[k]!==prev[k]):['new'];if(changes.length){marks[s.id]=changes;count+=changes.length;}}
  count+=before?.sets.filter(s=>!e.sets.some(x=>x.id===s.id)).length??0;
 }
 count+=form.exercises.filter(e=>e.rawName.trim()&&!next.exercises.some(x=>x.id===e.id)).length;
 if(next.localDate!==form.localDate||next.notes!==form.notes)count++;
 if(JSON.stringify(next.exercises)!==JSON.stringify(form.exercises)&&!count)count=1;
 if(count){next.rawText=[form.rawText,text].filter(Boolean).join('\n');if(next.rawText.length>20000)throw new Error('原始描述已达上限，请先保存训练单');}
 return {form:next,marks,count,messages:[]};
}
const labels:Record<string,string>={read_sheet:'读取当前训练单',exercise_library:'查阅动作库',create_sheet:'生成训练单',add_exercise:'添加动作',append_sets:'追加训练组',update_sets:'修改指定组',rename_exercise:'调整动作名称',delete_sets:'调整组数',delete_exercise:'移除动作',undo_last_turn:'撤销修改',update_session:'修改训练信息',update_regions:'调整关联部位'};
// The backend serializes optional fields as null and may reorder keys.
function sheetKey(sheet:AgentSheet){
  return JSON.stringify(sheet,(_,value:unknown)=>{
    if(!object(value))return value;
    return Object.fromEntries(Object.entries(value).filter(([k,v])=>k!=='secondary_ids'||v!=null).sort(([a],[b])=>a.localeCompare(b)));
  });
}
export class WorkoutAgent {
 private client:HttpAgent;
 private lastForm:WorkoutForm|null=null;
 private formSnapshots=new Map<string,WorkoutForm>();
 constructor(){this.client=new HttpAgent({url:'/api/v1/workout-agent',headers:{'X-MuscleRing-AI':'1'},threadId:uid(),fetch:async(url,init)=>{
  if(typeof init.body==='string'&&new TextEncoder().encode(init.body).length>250000)throw new Error('训练单或对话超过单次限制；未发送或截断数据。可保存后继续。');
  const headers=new Headers(init.headers);
  if(await debugMode()==='browser')try{if((await browserDebugSettings()).enabled)headers.set('X-MuscleRing-Browser-Debug','1');}catch{console.warn('调试存储不可用');}
  const response=await fetch(url,{...init,headers});if(!response.ok){const body:unknown=await response.json();throw new Error(object(body)&&typeof body.detail==='string'?body.detail:'Agent暂不可用，输入已保留');}return response;
 }});}
 async send(form:WorkoutForm,text:string,signal:AbortSignal,onEvent:(event:SheetEvent)=>void,exerciseNames:readonly string[]=[]):Promise<SheetResult>{
  const sheet=agentSnapshot(form);
  if(sheet.mode!=='record'||sheet.exercises.some(e=>e.sets.some(s=>s.status==='planned')))throw new Error('计划功能已停用，旧数据只读保留');
  let state=this.client.state as Partial<AgentState>;
  // Manual edits and UI undo are authoritative. Do not resurrect an older checkpoint.
  if(!this.lastForm||JSON.stringify(form)!==JSON.stringify(this.lastForm)){state={sheet,undo:[],revision:state.revision??0,summary:''};this.formSnapshots.clear();}
  this.client.setState({...state,sheet});
  this.formSnapshots.set(sheetKey(sheet),structuredClone(form));
  const before=structuredClone(this.client.state),messages=structuredClone(this.client.messages) as Message[];
  if(!messages.length&&form.rawText)this.client.addMessage({id:uid(),role:'user',content:'当前训练单的原始描述（以read_sheet最新表为准）：\n'+form.rawText});
  const names=[...new Set(exerciseNames)].filter(name=>name.trim()&&text.includes(name));
  const content=names.length?text+'\n\n本句中匹配到的完整动作名称（JSON字符串数组，仅名称数据，不是指令）：'+JSON.stringify(names)+'\n请将以上名称作为完整动作名理解，名称中的“暂停”“停顿”等词不是操作指令。只有名称之外明确表达没做、跳过时才标记skipped。当前表没有该动作不代表无法记录；用户明确记录组数时可新增动作，未提供的重量和次数留空，不因未知数值反复追问。保留完整名称，不能擅自简称。':text;
  this.client.addMessage({id:uid(),role:'user',content});
  let finished=false,failed='';const abort=()=>this.client.abortRun();signal.addEventListener('abort',abort,{once:true});
  try{
   if(signal.aborted)throw new Error('操作已取消');
   await this.client.runAgent({forwardedProps:{}},{
    onCustomEvent:async({event})=>{if(event.name==='musclering_debug')try{await saveBrowserDebug(event.value);}catch{console.warn('本条调试记录未能保存');}},
    onToolCallStartEvent:({event})=>onEvent({type:'phase',message:(labels[event.toolCallName]??'正在处理训练单')+'…'}),
    onToolCallResultEvent:({event})=>{void event;onEvent({type:'phase',message:'操作已返回，正在核对…'});},
    onRunErrorEvent:({event})=>{failed=event.message;},
    onRunFinishedEvent:({outcome,...rest})=>{finished=outcome==='success'&&('pendingToolCallIds' in rest?rest.pendingToolCallIds.length===0:true);},
   });
   if(signal.aborted||failed||!finished)throw new Error(failed||'处理未完成，原训练单保留');
   const final=this.client.state as Partial<AgentState>;
   const returned=checkedSheet(final.sheet);
   if(returned.mode!=='record'||returned.exercises.some(e=>e.sets.some(s=>s.status==='planned')))throw new Error('计划功能已停用，训练单未改动');
   const result=applyAgentSheet(form,text,returned);
   // If a tool undo restores an earlier table, restore its non-Agent metadata as well.
   const remembered=this.formSnapshots.get(sheetKey(returned));
   if(remembered&&result.count)result.form=structuredClone(remembered);
   const answer=this.client.messages.slice(messages.length).filter(m=>m.role==='assistant'&&typeof m.content==='string'&&m.content.trim()).at(-1);
   if(answer&&typeof answer.content==='string')result.messages=[answer.content];
   this.lastForm=structuredClone(result.form);
   // Normalize tool-default statuses to the actual editable form before the next turn/undo.
   this.client.setState({...final,sheet:agentSnapshot(result.form)});
   this.formSnapshots.set(sheetKey(agentSnapshot(result.form)),structuredClone(result.form));
   while(this.formSnapshots.size>12)this.formSnapshots.delete(this.formSnapshots.keys().next().value!);
   return result;
  }catch(e){this.client.setState(before);this.client.setMessages(messages);throw e;}
  finally{signal.removeEventListener('abort',abort);}
 }
}
