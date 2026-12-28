import test from 'node:test';
import assert from 'node:assert/strict';
import {blankForm,defaultPreferences,blankSet,toRecord} from '../src/app/model.ts';
import {selectionAfterChange} from '../src/app/record-selection.ts';

const sample=()=>({
  ...blankForm(defaultPreferences()),
  exercises:['卧推','绳索下压','卧推'].map((rawName,i)=>({
    id:'item'+i,rawName,exerciseId:null,sets:[{...blankSet('kg'),weight:'60',reps:'8'}]
  }))
});
test('adding exercises selects the latest addition even when names match',()=>{
  const list=sample().exercises;
  assert.equal(selectionAfterChange(list.slice(0,1),list,'item0'),'item2');
});
test('editing another exercise follows its ID and preserves the full workout',()=>{
  const f=sample(),old=structuredClone(f.exercises);
  f.exercises[0]!.sets[0]!.reps='6';
  assert.equal(selectionAfterChange(old,f.exercises,'item2'),'item0');
  assert.deepEqual(toRecord(f).sets.map(s=>s.reps),[6,8,8]);
  assert.equal(selectionAfterChange(f.exercises,old,'item0'),'item0');
});
test('removal selects nearest remaining tab, preserving unrelated selection',()=>{
  const list=sample().exercises;
  const other=list.filter(e=>e.id!=='item1');
  assert.equal(selectionAfterChange(list,other,'item1'),'item2');
  assert.equal(selectionAfterChange(list,other,'item0'),'item0');
  assert.equal(selectionAfterChange(list,list.slice(0,-1),'item2'),'item1');
  assert.equal(selectionAfterChange(list,[],'item0'),null);
});
