import type { WorkoutRecord, SetRecord } from './model.ts';
import { EPLEY_POLICY } from './strength.ts';
import { POUNDS_TO_KG } from './normalization.ts';
export interface ProgressSample {record:WorkoutRecord;set:SetRecord;entryId:string;valueKg:number}
export interface ExerciseProgress {key:string;status:'single'|'unavailable'|'estimated';reason:string;current?:ProgressSample;previous?:ProgressSample;percent?:number}
/** Formula applied to the number as logged, never an assertion of total external load or ability. */
export function recordedReference(set:SetRecord):{valueKg:number|null;reason:string} {
 const l=set.load;
 if(l.basis==='bodyweight'||l.basis==='assisted')return {valueKg:null,reason:'自重或辅助量不作本项负重记录估算'};
 if(l.value===null||!Number.isFinite(l.value)||l.value<=0)return {valueKg:null,reason:'重量缺失、为零或无效'};
 if(l.unit!=='kg'&&l.unit!=='lb')return {valueKg:null,reason:'重量单位未提供'};
 if(set.reps===null||!Number.isSafeInteger(set.reps)||set.reps<1)return {valueKg:null,reason:'次数未知或无效'};
 if(set.reps===1)return {valueKg:null,reason:'1次记录保留为实际完成重量，不作2–10次公式估算'};
 if(set.reps>EPLEY_POLICY.maxReps)return {valueKg:null,reason:'超过首版2–10次的展示范围'};
 const valueKg=l.value*(l.unit==='lb'?POUNDS_TO_KG:1)*(1+set.reps/30);
 return Number.isFinite(valueKg)?{valueKg,reason:''}:{valueKg:null,reason:'数值超出可计算范围'};
}
/** Compare latest recorded performance; unknown basis is not a user-facing prerequisite. */
export function exerciseProgress(records:readonly WorkoutRecord[],exerciseId:string|null,rawName:string,end:string):ExerciseProgress {
 const sessions=records.filter(r=>r.session.localDate<=end&&r.exercises.some(e=>(exerciseId?e.exerciseId===exerciseId:!e.exerciseId&&e.rawName===rawName)&&r.sets.some(s=>s.exerciseEntryId===e.id&&s.status==='completed'))).toSorted((a,b)=>b.session.localDate.localeCompare(a.session.localDate)||a.session.id.localeCompare(b.session.id));
 const pair=sessions.slice(0,2);const key=JSON.stringify([exerciseId,rawName,EPLEY_POLICY.formulaVersion+'-recorded-weight-v1',pair.map(r=>[r.session.id,r.session.revision])]);
 const fail=(reason:string):ExerciseProgress=>({key,status:'unavailable',reason});
 if(pair.length<2)return {key,status:'single',reason:'只有一次已完成训练'};
 if(!exerciseId)return fail('尚未确认标准动作，不能只凭同名判断可比。');
 if(pair[0]!.session.localDate===pair[1]!.session.localDate)return fail('最近两条记录在同一天，训练先后未记录。');
 // Refuse ambiguous ordering on the prior date, rather than choosing by ID.
 if(sessions.filter(r=>r.session.localDate===pair[1]!.session.localDate).length>1)return fail('上次日期有多条训练，无法确定比较对象。');
 const best=(record:WorkoutRecord):{sample:ProgressSample|null;reason:string}=>{
  const candidates=record.exercises.filter(e=>e.exerciseId===exerciseId).flatMap(e=>record.sets.filter(s=>s.exerciseEntryId===e.id&&s.status==='completed').map(set=>({set,entryId:e.id,ref:recordedReference(set)})));
  const valid=candidates.filter(c=>c.ref.valueKg!==null);
  const signatures=new Set(valid.map(c=>c.set.load.basis).filter(b=>b!=='unknown'));
  if(!valid.length)return {sample:null,reason:candidates.length?[...new Set(candidates.flatMap(c=>[c.ref.reason]))].join('；'):'没有可用的已完成组'};
  if(signatures.size>1)return {sample:null,reason:'旧记录中明确存在不同的重量记法，暂不比较'};
  valid.sort((a,b)=>b.ref.valueKg!-a.ref.valueKg!||a.set.position-b.set.position||a.set.id.localeCompare(b.set.id));
  const c=valid[0]!;return {sample:{record,set:c.set,entryId:c.entryId,valueKg:c.ref.valueKg!},reason:''};
 };
 const a=best(pair[0]!),b=best(pair[1]!);
 if(!a.sample||!b.sample)return fail([!a.sample?pair[0]!.session.localDate+'：'+a.reason:'',!b.sample?pair[1]!.session.localDate+'：'+b.reason:''].filter(Boolean).join('。'));
 const current=a.sample,previous=b.sample;
 if(current.set.load.basis!=='unknown'&&previous.set.load.basis!=='unknown'&&current.set.load.basis!==previous.set.load.basis)return fail('旧记录中明确存在不同的重量记法，暂不比较。');
 const percent=(current.valueKg/previous.valueKg-1)*100;
 if(!Number.isFinite(percent))return fail('数值超出可计算范围。');
 return {key,status:'estimated',reason:'按记录重量数值计算的实验性参考；同名动作应保持一致记法，不代表真实极限能力。',current,previous,percent};
}
