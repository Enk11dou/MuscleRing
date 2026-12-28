import test from 'node:test';
import assert from 'node:assert/strict';
import {recordedTonnage} from '../src/domain/recorded-tonnage.ts';
import {fromCase} from './helpers.ts';
test('recorded tonnage counts all completed kinds, converts lb, never doubles per-implement values',()=>{
 const base=fromCase().sets[0]!;
 const sets=[{...base,kind:'warmup' as const,status:'completed' as const,load:{value:40,unit:'kg' as const,basis:'unknown' as const,implementCount:null},reps:10},{...base,status:'completed' as const,load:{value:100,unit:'lb' as const,basis:'per_implement' as const,implementCount:2},reps:10}];
 const before=structuredClone(sets);const result=recordedTonnage(sets);assert.ok(Math.abs(result.kgReps!-853.59237)<1e-8);assert.equal(result.included,2);assert.equal(result.omitted,0);assert.deepEqual(sets,before);
});
test('missing values and bodyweight/assistance are disclosed, uncompleted sets ignored, true zero preserved',()=>{
 const base={...fromCase().sets[0]!,status:'completed' as const,reps:10,load:{value:40,unit:'kg' as const,basis:'unknown' as const,implementCount:null}};
 assert.deepEqual(recordedTonnage([{...base,reps:null},{...base,load:{...base.load,basis:'assisted'}},{...base,load:{...base.load,basis:'bodyweight'}},{...base,status:'planned'},{...base,status:'skipped'}]),{kgReps:null,included:0,omitted:3});
 assert.deepEqual(recordedTonnage([{...base,load:{...base.load,value:0}}]),{kgReps:0,included:1,omitted:0});
 assert.equal(recordedTonnage([{...base,load:{...base.load,value:Number.MAX_VALUE}}]).omitted,1);
});
