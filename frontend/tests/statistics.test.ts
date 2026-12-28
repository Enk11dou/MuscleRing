import test from 'node:test';
import assert from 'node:assert/strict';
import { actionStatistics,adviceEvidence } from '../src/domain/statistics.ts';
import { fromCase } from './helpers.ts';
test('statistics groups exact unlinked labels without binding IDs; keeps all rows and same-day entries',()=>{
 const base=fromCase();const r={...base,exercises:base.exercises.map(e=>({...e,exerciseId:null}))};const data=[r,{...r,session:{...r.session,id:'second'},exercises:r.exercises.map(e=>({...e,sessionId:'second',id:'second-entry'})),sets:r.sets.map(s=>({...s,id:'second-'+s.id,exerciseEntryId:'second-entry'}))}];
 const before=structuredClone(data);const groups=actionStatistics(data,'2026-11-01','2026-11-24');assert.equal(groups.length,1);assert.equal(groups[0]!.trainingCount,2);assert.equal(groups[0]!.latest.length,2);assert.equal(groups[0]!.entries.flatMap(e=>e.sets).length,2*r.sets.length);assert.deepEqual(data,before);assert.equal(actionStatistics(data,'2026-11-25','2026-12-01').length,0);
});
test('network evidence retains per-group unknowns but excludes raw text, notes, future dates and limits context',()=>{
 const r=fromCase();const evidence=adviceEvidence([{...r,session:{...r.session,rawText:'private',notes:'not sent'},sets:r.sets.map(s=>({...s,notes:'private notes'}))}],'2026-11-01','2026-11-24');assert.equal(evidence.items.length,1);assert.equal(evidence.items[0]!.sets.length,r.sets.length);assert.ok(!JSON.stringify(evidence).includes('private'));assert.equal(adviceEvidence([r],'2026-11-01','2026-11-23').items.length,0);
 const many=Array.from({length:40},(_,i)=>({...r,session:{...r.session,id:'s'+i}}));const capped=adviceEvidence(many,'2026-11-01','2026-11-24');assert.ok(capped.truncated);assert.ok(capped.items.length<=30&&capped.setCount<=120);assert.ok(new TextEncoder().encode(JSON.stringify(capped.items)).length<=20000);
});
