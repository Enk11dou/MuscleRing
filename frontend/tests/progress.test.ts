import test from 'node:test';
import assert from 'node:assert/strict';
import {exerciseProgress} from '../src/domain/progress.ts';
import type {WorkoutRecord} from '../src/domain/model.ts';
function record(id:string,date:string,reps:number,weight=40):WorkoutRecord {return {schemaVersion:1,session:{id,localDate:date,timeZone:'Asia/Shanghai',revision:0},exercises:[{id:id+'-e',sessionId:id,position:1,rawName:'卧推',exerciseId:'common-v1:barbell-bench'}],sets:[{id:id+'-s',exerciseEntryId:id+'-e',position:1,kind:'working',status:'completed',load:{value:weight,unit:'kg',basis:'total_external',implementCount:null},reps}]};}
const run=(r:WorkoutRecord[])=>exerciseProgress(r,'common-v1:barbell-bench','卧推','2026-11-25');
test('progress compares latest sessions, handles positive negative flat, preserves source',()=>{const a=record('a','2026-11-20',8),b=record('b','2026-11-24',10);const data=[a,b];const before=structuredClone(data);assert.ok(Math.abs(run(data).percent!-5.26315789)<1e-6);assert.deepEqual(data,before);assert.ok(run([a,record('c','2026-11-25',5)]).percent!<0);assert.equal(run([a,record('c','2026-11-25',8)]).percent,0);assert.equal(run([a]).status,'single');});
test('latest invalid session is not skipped; all completed kinds can become best; plans cannot',()=>{const a=record('a','2026-11-20',8),original=record('b','2026-11-24',10);const b={...original,sets:[...original.sets,{...original.sets[0]!,id:'warm',kind:'warmup',load:{...original.sets[0]!.load,value:500}},{...original.sets[0]!,id:'plan',status:'planned',load:{...original.sets[0]!.load,value:600}}] as WorkoutRecord['sets']};assert.equal(run([a,b]).current!.set.id,'warm');assert.equal(run([a,b,record('c','2026-11-25',15)]).status,'unavailable');});
test('unsupported context, unknown types, same dates and units are handled explicitly',()=>{
 const a=record('a','2026-11-20',8),b=record('b','2026-11-24',10);
 assert.equal(exerciseProgress([a,b],null,'卧推','2026-11-25').status,'single');
 assert.equal(run([a,{...b,session:{...b.session,localDate:'2026-11-20'}}]).status,'unavailable');
 const unknown={...b,sets:b.sets.map(s=>({...s,kind:'unknown' as const}))};assert.equal(run([a,unknown]).status,'estimated');assert.doesNotMatch(run([a,unknown]).reason,/未分类/);
 const perImplement={...b,sets:b.sets.map(s=>({...s,load:{...s.load,basis:'per_implement' as const,implementCount:2}}))};assert.equal(run([a,perImplement]).status,'unavailable');
 const pounds={...b,sets:b.sets.map(s=>({...s,load:{...s.load,value:40/0.45359237,unit:'lb' as const}}))};assert.ok(Math.abs(run([a,pounds]).percent!-5.26315789)<1e-6);
});

test('missing data reports the actual date and field rather than a generic unavailable message',()=>{const a=record('a','2026-11-20',8),b=record('b','2026-11-24',10);const incomplete={...b,sets:b.sets.map(s=>({...s,load:{...s.load,value:null}}))};assert.match(run([a,incomplete]).reason,/2026-11-24.*重量/);assert.match(run([a,record('single','2026-11-24',1)]).reason,/1次记录/);});


test('recorded-weight progress accepts unknown basis and absent implement counts without inferring or multiplying load',()=>{
 const a=record('a','2026-11-20',8),b=record('b','2026-11-24',10);
 const unknown={...b,sets:b.sets.map(s=>({...s,load:{...s.load,basis:'unknown' as const}}))};
 const per=(r:WorkoutRecord,n:number|null)=>({...r,sets:r.sets.map(s=>({...s,load:{...s.load,basis:'per_implement' as const,implementCount:n}}))});
 const before=structuredClone(unknown);assert.equal(run([a,unknown]).status,'estimated');assert.deepEqual(unknown,before);assert.ok(Math.abs(run([per(a,null),per(b,2)]).percent!-run([a,b]).percent!)<1e-9);
 assert.equal(run([a,{...b,sets:b.sets.map(s=>({...s,load:{...s.load,basis:'assisted' as const}}))}]).status,'unavailable');
});
