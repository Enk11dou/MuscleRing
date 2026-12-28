import {COMMON_EXERCISES} from '../domain/exercises.ts';
import {REGION_LABELS,validRoles,validRegions,regionEntries} from '../domain/regions.ts';
import type {RegionId} from '../domain/regions.ts';
import type {WorkoutRecord} from '../domain/model.ts';
import {shiftDate} from './model.ts';
import type {FormExercise} from './model.ts';

export type Roles = {regionIds:RegionId[]; secondaryIds:RegionId[]};
export function roles(primary:unknown,secondary:unknown):Roles|null {
  if(!validRegions(primary)||!validRegions(secondary))return null;
  const regionIds=[...primary,...secondary];
  return validRoles(regionIds,secondary)?{regionIds,secondaryIds:secondary}:null;
}
export function roleText(value:Roles) {
  return value.regionIds.map(id=>REGION_LABELS[id]+(value.secondaryIds.includes(id)?' ×½':' ×1')).join(' · ');
}
const key=(s:string)=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
// Exact names only. Aliases that point to conflicting roles are left for review.
const catalog=new Map<string,Roles|null>();
function register(ids:string,primary:RegionId[],secondary:RegionId[]=[]){
  const value=roles(primary,secondary)!;
  for(const id of ids.split(' ')){
    const ex=COMMON_EXERCISES.find(x=>x.id==='common-v1:'+id)!;
    for(const name of [ex.name,...ex.aliases]){
      const k=key(name);
      catalog.set(k,catalog.has(k)&&JSON.stringify(catalog.get(k))!==JSON.stringify(value)?null:value);
    }
  }
}
register('barbell-bench dumbbell-bench smith-bench incline-barbell-bench incline-dumbbell-bench machine-chest-press push-up',['chest'],['triceps','shoulder_front']);
register('cable-fly pec-deck',['chest']);
register('lat-pulldown pull-up assisted-pull-up',['lats'],['biceps']);
register('barbell-row dumbbell-row seated-cable-row machine-row',['upper_back'],['lats','biceps','shoulder_rear']);
register('cable-face-pull reverse-pec-deck',['shoulder_rear'],['upper_back']);
register('barbell-squat smith-squat goblet-squat leg-press',['quads','glutes']);
register('leg-extension',['quads']);
register('seated-leg-curl lying-leg-curl',['hamstrings']);
register('barbell-rdl',['hamstrings','glutes'],['lower_back']);
catalog.delete('硬拉');
register('barbell-hip-thrust',['glutes']);
register('standing-calf-raise',['calves']);
register('barbell-overhead-press dumbbell-shoulder-press machine-shoulder-press',['shoulder_front'],['shoulder_side','triceps']);
register('dumbbell-lateral-raise cable-lateral-raise',['shoulder_side']);
register('barbell-curl dumbbell-curl cable-curl',['biceps']);
register('hammer-curl',['biceps'],['forearms']);
register('cable-triceps-pushdown cable-overhead-extension',['triceps']);
register('crunch hanging-knee-raise',['abs']);
export function roleMemory(records:readonly WorkoutRecord[]){
  const result=new Map<string,Roles>(),manual=new Set<string>();
  for(const r of [...records].sort((a,b)=>a.session.localDate.localeCompare(b.session.localDate))){
    for(const e of r.exercises){
      const m=e.regionMapping;
      if(!m?.secondaryIds||!r.sets.some(s=>s.exerciseEntryId===e.id&&s.status==='completed'))continue;
      const name=key(e.rawName);
      if(m.source==='automatic'&&manual.has(name))continue;
      if(m.source==='user_confirmed')manual.add(name);
      result.set(name,{regionIds:[...m.regionIds],secondaryIds:[...m.secondaryIds]});
    }
  }
  return result;
}
export function proposal(e:FormExercise,memory:Map<string,Roles>){
  const name=key(e.rawName);
  if(e.regionIds&&e.secondaryIds)return {source:e.autoMapped?'自动匹配':'手动',value:{regionIds:e.regionIds,secondaryIds:e.secondaryIds}};
  if(e.regionIds&&e.suggestedSecondary===undefined)return null;
  const saved=memory.get(name),local=catalog.get(name);
  if(saved)return {source:'个人记录',value:saved};
  if(local)return {source:'动作库',value:local};
  if(e.regionIds&&e.suggestedSecondary&&validRoles(e.regionIds,e.suggestedSecondary))return {source:'AI 建议',value:{regionIds:e.regionIds,secondaryIds:e.suggestedSecondary}};
  return null;
}
export function rollingRange(today:string,period:string){
  const end=period==='previous'?shiftDate(today,-7):today;
  return {start:shiftDate(end,period==='four'?-27:-6),end};
}
export function regionVolume(records:readonly WorkoutRecord[],id:string){
  let weighted=0,pending=0,count=0;
  for(const {exercise,sets} of regionEntries(records,id)){
    const n=sets.filter(s=>s.status==='completed').length;
    const secondary=exercise.regionMapping?.secondaryIds;
    if(!secondary)pending+=n;
    else {count+=n;weighted+=n*(secondary.some(x=>x===id)?0.5:1);}
  }
  return {weighted:count?weighted:null,pending};
}
export function pendingSets(records:readonly WorkoutRecord[]){
  return records.reduce((sum,r)=>{
    const known=new Set(r.exercises.filter(e=>e.regionMapping?.secondaryIds).map(e=>e.id));
    return sum+r.sets.filter(s=>s.status==='completed'&&!known.has(s.exerciseEntryId)).length;
  },0);
}

// Fixed local training date. Do not retroactively classify the user's history.
export const TRACKING_START='2026-12-19';
export function autoAssign(item:FormExercise,memory:Map<string,Roles>):FormExercise{
  if(item.regionIds&&item.suggestedSecondary===undefined)return item;
  const pick=proposal(item,memory);
  if(!pick)return item;
  const {suggestedSecondary,...rest}=item;
  return {...rest,...pick.value,autoMapped:true};
}

export async function identifyRoles(name:string){
  const response=await fetch('/api/v1/exercise-roles',{method:'POST',headers:{
    'Content-Type':'application/json','X-MuscleRing-AI':'1'
  },body:JSON.stringify({name:name.trim()}),signal:AbortSignal.timeout(24000)});
  if(!response.ok)throw new Error('部位识别不可用');
  const data=await response.json();
  return roles(data.primary,data.secondary);
}

// Only fill empty associations for newly saved names. Callers commit by revision.
export async function classifyUnknown(record:WorkoutRecord,eligible:Set<string>):Promise<WorkoutRecord|null>{
  if(record.session.localDate<TRACKING_START)return null;
  const completed=new Set(record.sets.filter(s=>s.status==='completed').map(s=>s.exerciseEntryId));
  const names=new Map<string,Promise<Roles|null>>();
  const exercises=await Promise.all(record.exercises.map(async e=>{
    if(e.regionMapping||!eligible.has(e.id)||!completed.has(e.id))return e;
    const name=key(e.rawName);
    if(!names.has(name))names.set(name,identifyRoles(e.rawName).catch(()=>null));
    const result=await names.get(name);
    if(!result)return e;
    return {...e,regionMapping:{source:'automatic' as const,version:'body-regions-v2' as const,...result}};
  }));
  return exercises.some((e,i)=>e!==record.exercises[i])?{...record,exercises}:null;
}
