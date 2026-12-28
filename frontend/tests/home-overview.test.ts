import test from 'node:test';
import assert from 'node:assert/strict';
import type {WorkoutRecord,SetRecord} from '../src/domain/model.ts';
import {weeklyRegionOverview,lifetimeOverview} from '../src/domain/home-overview.ts';
import {personalRecords,mergePersonal,emptyPersonalExercises} from '../src/domain/personal-exercises.ts';
function record(id:string,date:string,weight:number|null=40,reps=10,name='卧推'):WorkoutRecord{return {schemaVersion:1,session:{id,localDate:date,timeZone:'Asia/Shanghai',revision:0},exercises:[{id:id+'-e',sessionId:id,position:1,rawName:name,exerciseId:null,regionMapping:{source:'user_confirmed',version:'body-regions-v1',regionIds:['chest','triceps']}}],sets:[{id:id+'-s',exerciseEntryId:id+'-e',position:1,kind:'unknown',status:'completed',load:{value:weight,unit:'kg',basis:'unknown',implementCount:null},reps}]};}
const end='2026-11-25';const days=['2026-11-23','2026-11-24','2026-11-25','2026-11-26','2026-11-27','2026-11-28','2026-11-29'];
const run=(r:WorkoutRecord[])=>lifetimeOverview(personalRecords(r,emptyPersonalExercises()),end);
const change=(r:WorkoutRecord,edit:(s:SetRecord)=>SetRecord):WorkoutRecord=>({...r,sets:r.sets.map(edit)});
test('weekly region counts include low/unknown weights and all completed kinds, separate unmapped from zero',()=>{
 const a=record('a','2026-11-24',0),b=record('b','2026-11-25',null);const unmarked={...b,exercises:b.exercises.map(e=>({...e,regionMapping:{...e.regionMapping!,regionIds:[]}}))};const planned=change(record('p','2026-11-24'),s=>({...s,status:'planned'}));const old=record('old','2026-11-20');const before=structuredClone([a,unmarked,planned,old]);const result=weeklyRegionOverview(before,days);
 assert.deepEqual(result.regions.map(r=>[r.region,r.completed]),[['chest',1],['triceps',1]]);assert.equal(result.unmapped,1);assert.deepEqual(before,[a,unmarked,planned,old]);
});
test('all history distinguishes most recent estimate, earliest baseline and historical best',()=>{
 const records=[record('early','2026-08-01',40),record('peak','2026-09-01',80),record('recent','2026-11-25',45)];const before=structuredClone(records);const result=run(records);assert.equal(result.sessions,3);const a=result.actions[0]!;assert.equal(a.count,3);assert.equal(a.latest!.valueKg,60);assert.equal(a.best!.date,'2026-09-01');assert.equal(a.first!.date,'2026-08-01');assert.ok(Math.abs(a.deltaKg!-6.66666667)<1e-6);assert.deepEqual(records,before);
});
test('invalid most recent data is not replaced by older peak; plans, future and unsupported loads excluded from scoring',()=>{
 const a=record('old','2026-10-01',80),bad=record('bad',end,null);const future=record('future','2027-01-01',200);const plan=change(record('plan','2026-11-24'),s=>({...s,status:'planned'}));const result=run([a,bad,future,plan]);assert.equal(result.sessions,2);assert.equal(result.actions[0]!.latest,null);assert.equal(result.actions[0]!.best,null);assert.match(result.actions[0]!.reason,/重量/);
 for(const reps of [1,11])assert.equal(run([record('r',end,40,reps)]).actions[0]!.latest,null);
 assert.equal(run([change(record('bw',end),s=>({...s,load:{...s.load,basis:'bodyweight'}}))]).actions[0]!.latest,null);
});
test('same-day sessions count separately but never create an early-to-latest improvement',()=>{
 const result=run([record('a',end,40),record('b',end,45)]);assert.equal(result.sessions,2);assert.equal(result.actions[0]!.count,2);assert.equal(result.actions[0]!.deltaKg,null);assert.equal(result.actions[0]!.latest!.valueKg,60);
});
test('personal aliases consolidate, variants stay separate, pounds convert without doubling',()=>{
 const a=record('a','2026-09-01',40,10,'卧推'),b=record('b',end,45/0.45359237,10,'胸推'),c=record('c',end,30,10,'上斜卧推');const lb=change(b,s=>({...s,load:{...s.load,unit:'lb'}}));const state=mergePersonal(emptyPersonalExercises(),'胸推','卧推','alias');const result=lifetimeOverview(personalRecords([a,lb,c],state),end);assert.equal(result.actions.length,2);assert.ok(Math.abs(result.actions.find(a=>a.name==='卧推')!.latest!.valueKg-60)<1e-6);
});
test('explicit incompatible weight bases never pool into a current ability record',()=>{
 const a=change(record('a','2026-08-01'),s=>({...s,load:{...s.load,basis:'total_external'}}));const b=change(record('b','2026-09-01',60),s=>({...s,load:{...s.load,basis:'per_implement'}}));const c=record('c',end,50);const x=run([a,b,c]).actions[0]!;assert.equal(x.deltaKg,null);assert.equal(x.best!.date,end);
 const mixed={...a,session:{...a.session,localDate:end},sets:[...a.sets,{...b.sets[0]!,exerciseEntryId:a.exercises[0]!.id}]};assert.equal(run([mixed]).actions[0]!.latest,null);
});
