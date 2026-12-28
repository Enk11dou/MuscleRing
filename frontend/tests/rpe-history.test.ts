import test from 'node:test';
import assert from 'node:assert/strict';
import {blankForm,defaultPreferences,toRecord,fromRecord,parseForm} from '../src/app/model.ts';
import {parseWorkout} from '../src/domain/validation.ts';
import {fullAdviceHistory} from '../src/domain/advice-history.ts';
function form(){const f=blankForm(defaultPreferences());f.localDate='2026-11-25';f.rawText='原始合成训练描述';f.notes='整次训练备注';f.exercises[0]!.rawName='卧推';Object.assign(f.exercises[0]!.sets[0]!,{weight:'40',reps:'10',notes:'本组动作稳定'});return f;}
test('RPE is optional and round-trips with all independent values and notes',()=>{
 const old=toRecord(form());assert.equal(old.sets[0]!.rpe,undefined);assert.equal(fromRecord(old).exercises[0]!.sets[0]!.rpe,undefined);
 for(const rpe of ['','0','7.5','10']){const f=form();f.exercises[0]!.sets[0]!.rpe=rpe;const record=toRecord(f);assert.equal(record.sets[0]!.rpe,rpe===''?null:Number(rpe));assert.equal(fromRecord(record).exercises[0]!.sets[0]!.rpe,rpe);assert.equal(record.sets[0]!.notes,'本组动作稳定');assert.equal(record.sets[0]!.load.value,40);}
});
test('invalid in-progress RPE remains in draft but cannot save as a valid record',()=>{
 for(const value of ['11','-1','NaN','很累']){const f=form();f.exercises[0]!.sets[0]!.rpe=value;assert.equal(parseForm(f).exercises[0]!.sets[0]!.rpe,value);assert.throws(()=>toRecord(f));}
 const old=toRecord(form());assert.throws(()=>parseWorkout({...old,sets:old.sets.map(s=>({...s,rpe:Infinity}))}));
});
test('full-history evidence keeps dates older than a month, >120 sets, notes, raw text and RPE without mutation',()=>{
 const f=form();f.exercises[0]!.sets[0]!.rpe='8';const r=toRecord(f);const records=Array.from({length:140},(_,i)=>({...r,session:{...r.session,id:'session-'+i,localDate:i===0?'2025-01-01':'2026-11-25'}}));const before=structuredClone(records);const e=fullAdviceHistory(records);assert.equal(e.items.length,140);assert.equal(e.setCount,140);assert.equal(e.start,'2025-01-01');assert.equal(e.tooLarge,false);assert.equal(e.items[0]!.sets[0]!.rpe,8);assert.equal(e.items[0]!.sets[0]!.notes,'本组动作稳定');assert.equal(e.items[0]!.sessionNotes,'整次训练备注');assert.equal(e.items[0]!.rawText,'原始合成训练描述');assert.deepEqual(records,before);
});
test('oversize is explicit, keeps entire original evidence and does not silently truncate',()=>{
 const r=toRecord(form());const big={...r,session:{...r.session,rawText:'长'.repeat(100000)}};const e=fullAdviceHistory([big]);assert.equal(e.tooLarge,true);assert.equal(e.items[0]!.rawText.length,100000);assert.equal(e.setCount,1);
});
test('planned/skipped sets remain identifiable and missing RPE stays unknown',()=>{
 const r=toRecord(form());const plan={...r,sets:r.sets.map(s=>({...s,status:'planned' as const}))};const e=fullAdviceHistory([plan]);assert.equal(e.items[0]!.sets[0]!.status,'planned');assert.equal(e.items[0]!.sets[0]!.rpe,null);
});
