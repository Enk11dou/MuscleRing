import {debugMode} from './ai-fetch.ts';
import {browserDebugSettings,saveBrowserDebug} from './browser-debug.ts';
import {reportDebugFailure} from './ai-debug-report.ts';
import {decodeExercises} from './ai.ts';
import {parseForm,uid} from './model.ts';
import type {WorkoutForm,FormExercise} from './model.ts';
export type Marks=Record<string,string[]>;
export interface SheetResult {form:WorkoutForm;marks:Marks;messages:string[];count:number}
export interface Choice {id:string;name:string;index:number}
export type SheetEvent={type:'phase';message:string}|{type:'preview';exercise:FormExercise}|{type:'clarification';message:string;choices:Choice[]};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string');
export const hasExercises=(f:WorkoutForm)=>f.exercises.some(e=>e.rawName.trim());
export function sheetSnapshot(form:WorkoutForm){
 return form.exercises.filter(e=>e.rawName.trim()).map(e=>({id:e.id,rawName:e.rawName,sets:e.sets.map(s=>({id:s.id,weight:s.weight,reps:s.reps,unit:s.unit,rpe:s.rpe??'',notes:s.notes,status:s.status}))}));
}
const fields=['weight','reps','unit','rpe','notes','status'] as const;
type CellField=typeof fields[number];
function validValue(field:CellField,value:unknown):boolean {
 if(field==='unit')return value===null||value==='kg'||value==='lb';
 if(typeof value!=='string')return false;
 if(field==='status')return ['completed','planned','skipped'].includes(value);
 if(field==='notes')return value.length<=20000;
 if(value==='')return true;
 if(!/^\d+(?:\.\d+)?$/.test(value))return false;
 const n=Number(value);return Number.isFinite(n)&&n>=0&&n<=10000&&(field!=='rpe'||n<=10)&&(field!=='reps'||Number.isInteger(n)&&n>=1);
}
/** Validate and apply to a cloned snapshot. Never accept an AI-generated replacement table. */
export function applySheetResult(form:WorkoutForm,text:string,data:unknown):SheetResult {
 if(!object(data)||!Array.isArray(data.patches)||!Array.isArray(data.additions)||!strings(data.unresolved)||!strings(data.warnings))throw new Error('修改结果格式无效，训练单未改动');
 let next=structuredClone(form);const marks:Marks={};let count=0;const touched=new Set<string>();
 for(const p of data.patches){
  if(!object(p)||typeof p.exerciseId!=='string')throw new Error('修改目标无效');
  const e=next.exercises.find(e=>e.id===p.exerciseId);if(!e)throw new Error('动作已经变化，请重新发送');
  if(p.kind==='delete_exercise'){next.exercises=next.exercises.filter(x=>x.id!==e.id);count++;continue;}
  if(p.kind==='rename'){
   if(p.before!==e.rawName||typeof p.value!=='string'||!p.value.trim()||p.value.length>200||!text.includes(p.value))throw new Error('动作名修改无法核对');
   e.rawName=p.value;e.exerciseId=null;delete e.regionIds;delete e.secondaryIds;delete e.suggestedSecondary;delete e.autoMapped;marks[e.id]=['rawName'];count++;continue;
  }
  const s=e.sets.find(s=>s.id===p.setId);if(!s)throw new Error('组已经变化，请重新发送');
  if(p.kind==='delete_set'){e.sets=e.sets.filter(x=>x.id!==s.id);count++;continue;}
  if(p.kind!=='update'||!fields.includes(p.field as CellField))throw new Error('不支持的修改字段');
  const field=p.field as CellField;const key=s.id+':'+field;
  if(touched.has(key)||(s[field]??(field==='rpe'?'':null))!==p.before||!validValue(field,p.value))throw new Error('修改内容与当前训练单不一致');
  touched.add(key);Object.assign(s,{[field]:p.value});marks[s.id]=[...(marks[s.id]??[]),field];count++;
 }
 // An explicit last-set deletion removes only that now-empty exercise.
 next.exercises=next.exercises.filter(e=>e.sets.length&&e.rawName.trim());
 for(const item of data.additions){
  if(!object(item)||typeof item.source!=='string'||!text.includes(item.source))throw new Error('新增内容缺少原文依据');
  const added=decodeExercises([item.exercise],item.source,{...form,intent:form.intent==='record'||!form.intent?'record':'plan'})[0]!;
  const matches=next.exercises.filter(e=>e.rawName.trim()===added.rawName.trim());
  if(matches.length===1){matches[0]!.sets.push(...added.sets);}
  else {next.exercises.push(added);marks[added.id]=['new'];}
  for(const s of added.sets)marks[s.id]=['new'];count+=added.sets.length;
 }
 if(next.exercises.length>100||next.exercises.reduce((n,e)=>n+e.sets.length,0)>500)throw new Error('训练单过长，请分开记录');
 if(count){
  const raw=form.rawText===text?text:[form.rawText,text].filter(Boolean).join('\n');if(raw.length>20000)throw new Error('这张训练单的原始描述已达上限，请保存后新建记录');
  next.rawText=raw;
  if(next.intent==='plan')next.intent='execute_plan';
  if(!hasExercises(form)&&next.exercises.length&&next.exercises.every(e=>e.sets.every(s=>s.status==='planned')))next.intent='execute_plan';
 }
 next=parseForm(next);
 return {form:next,marks,count,messages:[...data.unresolved,...data.warnings]};
}
export async function sendSheet(form:WorkoutForm,text:string,signal:AbortSignal,onEvent:(event:SheetEvent)=>void,selectedExerciseId?:string):Promise<SheetResult|null>{
 const requestId=uid();const mode=await debugMode();let capture=false;
 if(mode==='browser')try{capture=(await browserDebugSettings()).enabled;}catch{console.warn('调试存储不可用');}
 const headers:Record<string,string>={'Content-Type':'application/json'};if(capture)headers['X-MuscleRing-Browser-Debug']='1';
 const request={requestId,text,mode:form.intent??'record',exercises:sheetSnapshot(form),selectedExerciseId:selectedExerciseId??null};
 const started=performance.now();let traceSaved=false;
 async function logConnection(code:string,status=0){if(capture&&!traceSaved)try{await saveBrowserDebug({id:uid().replaceAll('-',''),created:Date.now()/1000,path:'/api/v1/workout-sheet',request,attempts:[],errors:[{code,stage:'connection',note:'未收到完整云端诊断；无法据此判断模型是否实际执行'}],httpStatus:status,durationMs:Math.round(performance.now()-started),truncated:false});}catch{console.warn('连接诊断未能保存');}}
 let response:Response;
 try{response=await fetch('/api/v1/workout-sheet',{method:'POST',headers,signal,body:JSON.stringify(request)});}
 catch(error){await logConnection(error instanceof Error?error.name:'connection_error');throw error;}
 if(!response.ok){await logConnection('request_failed',response.status);const body:unknown=await response.json();throw new Error(object(body)&&typeof body.detail==='string'?body.detail:'操作失败，输入已保留');}
 if(!response.body)throw new Error('没有收到训练单结果');
 const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',total=0,pendingResult:unknown=null,terminal=false,failure='';
 try{
  async function consume(line:string){
   if(!line.trim())return;
   const e:unknown=JSON.parse(line);
   if(!object(e)||e.requestId!==requestId)throw new Error('训练单回复不匹配');
   if(e.type==='debug'){if(capture)try{await saveBrowserDebug(e.record);traceSaved=true;}catch{console.warn('本条调试记录未能保存');}return;}
   if(terminal)throw new Error('重复的训练单结果');
   if(e.type==='phase'&&typeof e.message==='string')onEvent({type:'phase',message:e.message});
   else if(e.type==='preview'){
    // Preview is display-only. It never enters the editable/durable draft before the final transaction.
    const value=object(e.exercise)&&Array.isArray(e.exercise.sets)?e.exercise:null;
    if(value){const preview=decodeExercises([value],text,{...form,intent:form.intent==='record'||!form.intent?'record':'plan'})[0]!;onEvent({type:'preview',exercise:preview});}
   } else if(e.type==='result'){pendingResult=e;terminal=true;}
   else if(e.type==='clarification'&&Array.isArray(e.choices)&&typeof e.message==='string'){
    const choices=e.choices.map(c=>{if(!object(c)||typeof c.id!=='string'||typeof c.name!=='string'||typeof c.index!=='number'||!form.exercises.some(x=>x.id===c.id))throw new Error('待选择动作无效');return c as unknown as Choice;});
    onEvent({type:'clarification',message:e.message,choices});terminal=true;
   }else if(e.type==='error'){failure=typeof e.message==='string'?e.message:'操作未完成';terminal=true;}
   else throw new Error('无法识别训练单回复');
  }
  while(true){const {value,done}=await reader.read();if(done){buffer+=decoder.decode();if(buffer.trim())await consume(buffer);break;}total+=value.length;if(total>4*1024*1024)throw new Error('回复过长');buffer+=decoder.decode(value,{stream:true});let end;while((end=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,end);buffer=buffer.slice(end+1);await consume(line);}}
  if(!terminal)throw new Error('连接提前结束，训练单未改动');
  if(failure)throw new Error(failure);
  return pendingResult?applySheetResult(form,text,pendingResult):null;
 }catch(error){
   if(!traceSaved)await logConnection('incomplete_or_invalid_response',response.status);
   const message=error instanceof Error?error.message:'';
   reportDebugFailure(response.headers.get('X-MuscleRing-Debug-ID'),message==='AI动作无法核对'?'exercise_source':'record_validation');throw error;
 }
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
