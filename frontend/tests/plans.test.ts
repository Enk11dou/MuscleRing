import test from 'node:test';
import assert from 'node:assert/strict';
import {newPlanForm,asPlanned,hasFormContent,executePlan,completeExercise,pendingPlans} from '../src/app/plans.ts';
import {defaultPreferences,parseForm,toRecord,localDate} from '../src/app/model.ts';
import {fromCase} from './helpers.ts';
import {weeklyVolume} from '../src/domain/volume.ts';
import {regionActivities} from '../src/domain/regions.ts';
test('new plan is fully planned, persists intent, retains every weight/rep and never contributes completed groups',()=>{
 const p=newPlanForm(defaultPreferences());p.exercises[0]!.rawName='卧推';p.exercises[0]!.sets[0]!.weight='40';p.exercises[0]!.sets[0]!.reps='10';
 assert.equal(p.intent,'plan');assert.equal(parseForm(p).intent,'plan');assert.equal(hasFormContent(p),true);assert.equal(hasFormContent(newPlanForm(defaultPreferences())),false);
 const r=toRecord(p);assert.ok(r.sets.every(s=>s.status==='planned'));assert.equal(weeklyVolume([r],'2000-01-01','2099-12-31').completed,0);assert.ok(regionActivities([r]).every(g=>g.completed===0));
 assert.throws(()=>parseForm({...p,intent:'arbitrary'}));const {intent:_,...old}=p;assert.doesNotThrow(()=>parseForm(old));
});
test('action check is explicit, immutable and keeps individual weight/reps; uncheck returns to pending',()=>{
 const f=executePlan({...fromCase(),sets:fromCase().sets.map(s=>({...s,status:'planned'}))},defaultPreferences());const before=structuredClone(f);
 const checked=completeExercise(f.exercises[0]!,true);assert.ok(checked.sets.every(s=>s.status==='completed'));assert.deepEqual(checked.sets.map(s=>[s.weight,s.reps]),before.exercises[0]!.sets.map(s=>[s.weight,s.reps]));assert.deepEqual(f,before);assert.ok(completeExercise(checked,false).sets.every(s=>s.status==='planned'));
});
test('execution uses today only before first completion; partial sessions keep original date/IDs/revision and pending groups',()=>{
 const r=fromCase();const plan={...r,session:{...r.session,localDate:'2026-12-31'},sets:r.sets.map(s=>({...s,status:'planned' as const}))};const p=defaultPreferences();const f=executePlan(plan,p);assert.equal(f.localDate,localDate(new Date(),p.timeZone));assert.equal(f.expectedRevision,plan.session.revision);assert.equal(f.id,plan.session.id);assert.equal(f.intent,'execute_plan');
 const partial={...plan,sets:plan.sets.map((s,i)=>({...s,status:i===0?'completed' as const:'planned' as const}))};assert.equal(executePlan(partial,p).localDate,'2026-12-31');assert.equal(pendingPlans([partial]).length,1);assert.equal(pendingPlans([r]).length,0);assert.ok(asPlanned(f.exercises).flatMap(e=>e.sets).every(s=>s.status==='planned'));
});
