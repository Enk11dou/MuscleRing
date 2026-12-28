import type { WorkoutRecord, ExerciseEntry, SetRecord } from './model.ts';
import { commonExercise } from './exercises.ts';
export interface StatisticsEntry { record: WorkoutRecord; exercise: ExerciseEntry; sets: readonly SetRecord[] }
export interface ActionSummary { key:string; name:string; linked:boolean; trainingCount:number; completed:number; latestDate:string; latest:StatisticsEntry[]; entries:StatisticsEntry[] }
/** Same raw labels are grouped for bookkeeping only, never for strength comparisons. */
export function actionStatistics(records:readonly WorkoutRecord[],start:string,end:string):ActionSummary[]{
 const groups=new Map<string,StatisticsEntry[]>();
 for(const record of records.filter(r=>r.session.localDate>=start&&r.session.localDate<=end))for(const exercise of record.exercises){
  const key=exercise.exerciseId?'id:'+exercise.exerciseId:'raw:'+exercise.rawName;
  const entries=groups.get(key)??[];entries.push({record,exercise,sets:record.sets.filter(s=>s.exerciseEntryId===exercise.id)});groups.set(key,entries);
 }
 return [...groups].map(([key,entries])=>{
  entries.sort((a,b)=>b.record.session.localDate.localeCompare(a.record.session.localDate)||a.exercise.position-b.exercise.position);
  const first=entries[0]!; const latestDate=first.record.session.localDate;
  return {key,name:commonExercise(first.exercise.exerciseId)?.name??first.exercise.rawName,linked:!!first.exercise.exerciseId,
   trainingCount:new Set(entries.filter(e=>e.sets.some(s=>s.status==='completed')).map(e=>e.record.session.id)).size,
   completed:entries.reduce((n,e)=>n+e.sets.filter(s=>s.status==='completed').length,0),latestDate,
   latest:entries.filter(e=>e.record.session.localDate===latestDate),entries};
 }).sort((a,b)=>b.latestDate.localeCompare(a.latestDate)||a.name.localeCompare(b.name,'zh-CN'));
}
/** Limit network context deterministically; original records remain complete and local. */
export function adviceEvidence(records:readonly WorkoutRecord[],start:string,end:string){
 const sorted=records.filter(r=>r.session.localDate>=start&&r.session.localDate<=end).toSorted((a,b)=>b.session.localDate.localeCompare(a.session.localDate)||a.session.id.localeCompare(b.session.id));
 const items:{ref:string;date:string;name:string;exerciseId:string|null;sets:Pick<SetRecord,'position'|'kind'|'status'|'load'|'reps'>[]}[]=[];let count=0;
 for(const r of sorted)for(const e of r.exercises){
  const sets=r.sets.filter(s=>s.exerciseEntryId===e.id);if(!sets.some(s=>s.status==='completed'))continue;
  const next={ref:'r'+items.length,date:r.session.localDate,name:e.rawName,exerciseId:e.exerciseId,sets:sets.map(s=>({position:s.position,kind:s.kind,status:s.status,load:s.load,reps:s.reps}))};
  if(count+sets.length>120||items.length>=30)continue;
  if(new TextEncoder().encode(JSON.stringify([...items,next])).length>20000)continue;
  items.push(next);count+=sets.length;
 }
 const eligible=sorted.flatMap(r=>r.exercises.filter(e=>r.sets.some(s=>s.exerciseEntryId===e.id&&s.status==='completed'))).length;
 return {items,truncated:items.length<eligible,setCount:count};
}
