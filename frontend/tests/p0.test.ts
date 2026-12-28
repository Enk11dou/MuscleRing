import test from 'node:test';
import assert from 'node:assert/strict';
import type { Planning } from '../src/domain/planning.ts';
import { emptyPlanning, parsePlanning } from '../src/domain/planning.ts';
import { recommendation, parseAccepted } from '../src/domain/recommendation.ts';
import { weeklyVolume, targetProgress } from '../src/domain/volume.ts';
import { fromCase } from './helpers.ts';
import type { WorkoutRecord } from '../src/domain/model.ts';
type Mutable<T> = { -readonly [P in keyof T]: T[P] extends object ? Mutable<T[P]> : T[P] };
const id='common-v1:barbell-bench';
export function record(date='2026-11-24',reps=10):Mutable<WorkoutRecord> {
 const r=fromCase(); const entry=date+'-entry';return {...r,session:{...r.session,id:date,localDate:date,rawText:'合成样例',notes:''},exercises:[{id:entry,sessionId:date,exerciseId:id,rawName:'卧推',position:1,regionMapping:{regionIds:['chest'],source:'user_confirmed',version:'body-regions-v1'}}],sets:[{id:date+'-set',exerciseEntryId:entry,position:1,status:'completed',kind:'working',load:{value:40,unit:'kg',basis:'total_external',implementCount:null},reps}]};
}
const plan=():Planning=>({...emptyPlanning(),goalText:'记录渐进表现',preferenceText:'按可用步长递增',limitationsText:'',exercisePlans:[{exerciseId:id,sets:1,minReps:8,maxReps:12,weightStep:2.5,unit:'kg' as const,basis:'total_external' as const,implementCount:null}]});
const scope='2026-11-24|1|Asia/Shanghai';
test('V11-11–14: weekly totals retain all types, statuses, unknowns and separated capacity',()=>{
 const r=record();r.sets=[...r.sets,{...r.sets[0]!,id:'warm',position:2,kind:'warmup',load:{...r.sets[0]!.load,value:20}}, {...r.sets[0]!,id:'unknown',position:3,kind:'unknown',load:{...r.sets[0]!.load,basis:'unknown'}},{...r.sets[0]!,id:'planned',position:4,status:'planned'},{...r.sets[0]!,id:'skip',position:5,status:'skipped'}];
 const v=weeklyVolume([r,record('2026-11-15')],'2026-11-23','2026-11-29');assert.equal(v.completed,3);assert.equal(v.planned,1);assert.equal(v.skipped,1);assert.equal(v.kinds.warmup,1);assert.equal(v.groups.length,2);assert.equal(v.groups[0]!.subtotalKgReps,600);assert.equal(v.groups[1]!.subtotalKgReps,null);assert.equal(v.groups[1]!.skipped.length,1);assert.equal(r.sets.length,5);
});
test('V11-13/14: no targets means unknown; all completed types; target is not physiology',()=>{
 const r=record();const before=structuredClone(r);let p=plan();assert.equal(targetProgress([r],null,'2026-11-23','2026-11-29')[3]?.goal,null);
 p.regionGoals=[{regionId:'chest',start:'2026-11-23',end:'2026-11-29',targetSets:1,includedKinds:['working']}];
 let t=targetProgress([r],p,'2026-11-23','2026-11-29').find(t=>t.regionId==='chest')!;assert.equal(t.reached,true);assert.equal(t.eligibleSets,1);
 r.sets[0]!.kind='warmup';t=targetProgress([r],p,'2026-11-23','2026-11-29').find(t=>t.regionId==='chest')!;assert.equal(t.reached,true);assert.equal(t.associatedSets,1);
 assert.equal(targetProgress([before],p,'2026-11-30','2026-12-06').find(t=>t.regionId==='chest')!.goal,null);
 delete r.exercises[0]!.regionMapping;assert.equal(targetProgress([r],p,'2026-11-23','2026-11-29')[0]!.partial,true);
});
test('planning strict validation rejects overlap, unknown fields, bad steps and forged dates',()=>{
 assert.deepEqual(parsePlanning(plan()),plan());
 for(const change of [{...plan(),extra:true},{...plan(),limitationsText:undefined},{...plan(),exercisePlans:[{...plan().exercisePlans[0],weightStep:0}]},{...plan(),regionGoals:[{regionId:'chest',start:'2026-02-30',end:'2026-03-08',targetSets:1,includedKinds:['working']}]}])assert.throws(()=>parsePlanning(change));
 const g={regionId:'chest' as const,start:'2026-11-23',end:'2026-11-29',targetSets:1,includedKinds:['working' as const]};assert.throws(()=>parsePlanning({...plan(),regionGoals:[g,g]}));
});
test('V11-15/16/20: known plan and comparable records generate bounded reps without effort or max tests',()=>{
 const data=[record(),record('2026-11-20')];const before=structuredClone(data);const c=recommendation(data,plan(),id,scope,true);assert.equal(c.action,'increase_reps');assert.equal(c.parameters![0]!.weight,40);assert.equal(c.parameters![0]!.reps,11);assert.deepEqual(data,before);
 assert.equal(recommendation(data,plan(),id,scope).action,'maintain');assert.equal(recommendation(data,null,id,scope,true).reasonCodes[0],'profile_missing');
 assert.equal(recommendation(data,{...plan(),limitationsText:null},id,scope,true).action,'maintain');assert.equal(recommendation(data,{...plan(),limitationsText:'肩部限制'},id,scope,true).action,'maintain');
 data[0]!.session.notes='肩痛';assert.equal(recommendation(data,plan(),id,scope,true).reasonCodes[0],'symptom_text');
});
test('V11-16: two upper-range sessions add only explicit user step; no step means no invented load',()=>{
 const data=[record('2026-11-24',12),record('2026-11-20',12)];const c=recommendation(data,plan(),id,scope,true);assert.equal(c.action,'increase_weight');assert.deepEqual(c.parameters,[{weight:42.5,reps:8,unit:'kg',basis:'total_external',implementCount:null}]);
 const p=plan();p.exercisePlans[0]!.weightStep=null;assert.equal(recommendation(data,p,id,scope,true).reasonCodes[0],'no_step');
 data[0]!.sets[0]!.reps=15;assert.equal(recommendation(data,plan(),id,scope,true).action,'maintain');
});
test('V11-15–18: drop, ambiguity, changed basis, unknown count and missing history conservatively maintain',()=>{
 for(const mutation of ['decline','same-day','unknown','structure']){const data=[record(),record('2026-11-20')];if(mutation==='decline')data[0]!.sets[0]!.reps=9;if(mutation==='same-day')data.push({...record(),session:{...record().session,id:'duplicate'}});if(mutation==='unknown')data[0]!.sets[0]!.load.basis='unknown';if(mutation==='structure')data[0]!.sets.push({...data[0]!.sets[0]!,id:'extra',position:2});assert.equal(recommendation(data,plan(),id,scope,true).action,'maintain');}
 assert.equal(recommendation([],plan(),id,scope,true).reasonCodes[0],'no_history');
});
test('V11-17/18: accepted intent has source revisions; edits/new date/plan revision invalidate evidence',()=>{
 const data=[record(),record('2026-11-20')];const candidate=recommendation(data,plan(),id,scope,true);const intent={schemaVersion:1,id:'intent',createdAt:'2026-11-24T00:00:00Z',scope,contextConfirmed:true,candidate};assert.deepEqual(parseAccepted(intent),intent);
 assert.throws(()=>parseAccepted({...intent,candidate:{...candidate,parameters:[{...candidate.parameters![0],weight:-1}]}}));
 data[0]!.session.revision++;assert.notEqual(recommendation(data,plan(),id,scope,true).evidenceKey,candidate.evidenceKey);
 assert.notEqual(recommendation([],plan(),id,scope,true).evidenceKey,candidate.evidenceKey);
 assert.notEqual(recommendation(data,{...plan(),revision:1},id,scope,true).evidenceKey,candidate.evidenceKey);
});
test('V11-12/14: below/at/above user goal; multi-region mapping never inflates total training sets',()=>{
 const p=plan();p.regionGoals=[{regionId:'chest',start:'2026-11-23',end:'2026-11-29',targetSets:4,includedKinds:['working']}];
 for(const count of [3,4,5]){const r=record();r.exercises[0]!.regionMapping={version:'body-regions-v1',source:'user_confirmed',regionIds:['chest','triceps']};r.sets=Array.from({length:count},(_,i)=>({...r.sets[0]!,id:'s'+i,position:i+1}));const t=targetProgress([r],p,'2026-11-23','2026-11-29');assert.equal(t.find(x=>x.regionId==='chest')!.reached,count>=4);assert.equal(weeklyVolume([r],'2026-11-23','2026-11-29').completed,count);assert.equal(t.find(x=>x.regionId==='triceps')!.associatedSets,count);assert.equal(t.find(x=>x.regionId==='triceps')!.reached,false);}
});
test('V11-20: calendar boundaries, empty week, date edit and deletion recompute without retaining stale goals',()=>{
 const first=record('2026-11-23'),last=record('2026-11-29');const records=[record('2026-11-22'),first,last,record('2026-11-30')];assert.equal(weeklyVolume(records,'2026-11-23','2026-11-29').completed,2);assert.equal(weeklyVolume([],'2026-11-23','2026-11-29').completed,0);first.session.localDate='2026-11-30';assert.equal(weeklyVolume(records,'2026-11-23','2026-11-29').completed,1);assert.equal(weeklyVolume(records.filter(r=>r!==last),'2026-11-23','2026-11-29').completed,0);
});
