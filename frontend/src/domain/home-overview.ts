import type {WorkoutRecord,SetRecord} from './model.ts';
import {REGION_LABELS,regionActivities} from './regions.ts';
import {recordedReference} from './progress.ts';

export function weeklyRegionOverview(records:readonly WorkoutRecord[],days:readonly string[]){
 const dates=new Set(days);const week=records.filter(r=>dates.has(r.session.localDate));
 const regions=regionActivities(week).filter(r=>r.completed>0).map(r=>({...r,label:REGION_LABELS[r.region]})).sort((a,b)=>b.completed-a.completed||a.region.localeCompare(b.region));
 const unmapped=week.reduce((n,r)=>n+r.sets.filter(s=>s.status==='completed'&&!r.exercises.find(e=>e.id===s.exerciseEntryId)?.regionMapping?.regionIds.length).length,0);
 return {regions,unmapped};
}
interface Sample {date:string;valueKg:number;basis:SetRecord['load']['basis']}
export interface LifetimeAction {name:string;count:number;lastDate:string;latest:Sample|null;first:Sample|null;best:Sample|null;deltaKg:number|null;reason:string}
/** Identity must be assigned by the user's existing personal-name grouping. No network or writes. */
export function lifetimeOverview(records:readonly WorkoutRecord[],today:string){
 const completed=records.filter(r=>r.session.localDate<=today&&r.sets.some(s=>s.status==='completed'));
 const groups=new Map<string,{name:string;records:Map<string,WorkoutRecord>;entries:{date:string;set:SetRecord}[]}>();
 for(const r of completed)for(const e of r.exercises){
  const sets=r.sets.filter(s=>s.exerciseEntryId===e.id&&s.status==='completed');if(!sets.length)continue;
  const key=e.exerciseId??'raw:'+e.rawName.trim();let g=groups.get(key);
  if(!g){g={name:e.exerciseId?.startsWith('personal:')?e.exerciseId.slice(9):e.rawName.trim(),records:new Map(),entries:[]};groups.set(key,g);}
  g.records.set(r.session.id,r);g.entries.push(...sets.map(set=>({date:r.session.localDate,set})));
 }
 const actions:LifetimeAction[]=[...groups.values()].map(g=>{
  const dates=[...new Set(g.entries.map(e=>e.date))].sort();const lastDate=dates.at(-1)!;const samples:Sample[]=[];let reason='';
  for(const date of dates){
   const entries=g.entries.filter(e=>e.date===date).map(e=>({set:e.set,ref:recordedReference(e.set)}));
   const valid=entries.filter(e=>e.ref.valueKg!==null);const bases=new Set(valid.map(e=>e.set.load.basis).filter(b=>b!=='unknown'));
   if(!valid.length||bases.size>1){if(date===lastDate)reason=bases.size>1?'最近记录包含不同重量记法':entries[0]?.ref.reason??'没有可估算的组';continue;}
   const best=valid.toSorted((a,b)=>b.ref.valueKg!-a.ref.valueKg!)[0]!;
   samples.push({date,valueKg:best.ref.valueKg!,basis:best.set.load.basis});
  }
  // A latest invalid day stays unknown: never substitute an older best as current ability.
  const latest=samples.find(s=>s.date===lastDate)??null;
  const historicalBases=new Set(samples.map(s=>s.basis).filter(b=>b!=='unknown'));
  const compatible=latest?(latest.basis==='unknown'&&historicalBases.size>1?[latest]:samples.filter(s=>s.basis===latest.basis||s.basis==='unknown'||latest.basis==='unknown')):[];
  const first=compatible[0]??null;const best=compatible.toSorted((a,b)=>b.valueKg-a.valueKg||a.date.localeCompare(b.date))[0]??null;
  const deltaKg=latest&&first&&first.date<latest.date?latest.valueKg-first.valueKg:null;
  return {name:g.name,count:g.records.size,lastDate,latest,first,best,deltaKg,reason};
 }).sort((a,b)=>b.count-a.count||b.lastDate.localeCompare(a.lastDate)||a.name.localeCompare(b.name,'zh-CN'));
 return {sessions:completed.length,actions};
}
