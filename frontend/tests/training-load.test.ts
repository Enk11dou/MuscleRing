import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fromCase} from './helpers.ts';
import {fromRecord,toRecord,parseForm,atFirstSave} from '../src/app/model.ts';
import {parseWorkout} from '../src/domain/validation.ts';
import {autoAssign,proposal,rollingRange,roleMemory,regionVolume,pendingSets,roles} from '../src/app/training-load.ts';
import {applyAgentSheet,agentSnapshot} from '../src/app/workout-agent.ts';

test('rolling windows include today, cross Monday, year and leap boundaries',()=>{
  assert.deepEqual(rollingRange('2027-01-04','week'),{start:'2026-12-29',end:'2027-01-04'});
  assert.deepEqual(rollingRange('2027-01-04','previous'),{start:'2026-12-22',end:'2026-12-28'});
  assert.deepEqual(rollingRange('2024-03-01','four'),{start:'2024-02-03',end:'2024-03-01'});
});
test('weighted volume counts all completed sets including warmups, preserves legacy gaps',()=>{
  const f=fromRecord(fromCase()),e=f.exercises[0]!;
  e.regionIds=['chest','triceps'];
  e.sets=['a','b','c'].map((id,i)=>({...e.sets[0]!,id,kind:i===0?'warmup':'working',status:i===2?'skipped':'completed'}));
  const old=toRecord(f);
  e.secondaryIds=['triceps'];
  const r=toRecord(f);
  assert.deepEqual(regionVolume([r,old],'triceps'),{weighted:1,pending:2});
  assert.equal(regionVolume([old],'triceps').weighted,null);
  assert.equal(regionVolume([r],'chest').weighted,2);
  assert.equal(pendingSets([r,old]),2);
  assert.deepEqual(r.sets,old.sets);
});
test('role priority and strict exercise variations',()=>{
  const f=fromRecord(fromCase()),e=f.exercises[0]!;
  e.rawName='卧推';e.regionIds=['chest'];e.secondaryIds=[];
  const memory=roleMemory([toRecord(f)]);
  const input={id:'x',rawName:'卧推',exerciseId:null,sets:[]};
  assert.equal(proposal(input,memory)?.source,'个人记录');
  assert.equal(proposal(input,new Map())?.source,'动作库');
  assert.equal(proposal({...input,rawName:'窄距卧推'},memory),null);
  assert.equal(roles(['chest'],['chest']),null);
  assert.equal(roles(['shoulders'],['shoulder_front']),null);
  assert.equal(roles([],['lats']),null);
});
test('session fields round trip, invalid imports rejected',()=>{
  const f=fromRecord(fromCase());Object.assign(f,{effort:7,endTime:'21:15',durationMinutes:55});
  const r=toRecord(parseForm(f));
  assert.deepEqual(toRecord(fromRecord(r)),r);
  for(const patch of [{effort:0},{effort:10.1},{endTime:'24:00'},{durationMinutes:-1}]){
    assert.throws(()=>parseWorkout({...r,session:{...r.session,...patch}}));
    assert.throws(()=>parseForm({...f,...patch}));
  }
  const e=f.exercises[0]!;e.regionIds=['chest'];e.secondaryIds=['lats'];
  assert.throws(()=>parseForm(f));assert.throws(()=>toRecord(f));
});
test('Agent proposals remain pending across edits, rename clears roles',()=>{
  const f=fromRecord(fromCase());const s=agentSnapshot(f),e=s.exercises[0]!;
  e.region_ids=['lats','biceps'];e.secondary_ids=['biceps'];
  const next=applyAgentSheet(f,'下拉',s).form;
  assert.deepEqual(next.exercises[0]!.suggestedSecondary,['biceps']);
  assert.equal(next.exercises[0]!.secondaryIds,undefined);
  assert.equal(toRecord(next).exercises[0]!.regionMapping,undefined);
  e.secondary_ids=['chest'];assert.throws(()=>applyAgentSheet(f,'下拉',s));
  e.name='深蹲';e.region_ids=[];e.secondary_ids=null;
  const renamed=applyAgentSheet(next,'改为深蹲',s).form;
  assert.deepEqual(renamed.exercises[0]!.regionIds,[]);
  assert.equal(renamed.exercises[0]!.suggestedSecondary,null);
  assert.equal(toRecord(renamed).exercises[0]!.regionMapping,undefined);
});

test('save time uses workout timezone, does not guess for past dates or edits',()=>{
  const now=new Date('2026-12-19T16:03:33Z');
  const form={...fromRecord(fromCase()),expectedRevision:null,localDate:'2026-12-20',timeZone:'Asia/Shanghai'};
  assert.equal(atFirstSave(form,now).endTime,'00:03');
  assert.equal(atFirstSave({...form,localDate:'2026-12-19'},now).endTime,undefined);
  assert.equal(atFirstSave({...form,expectedRevision:0},now).endTime,undefined);
  assert.equal(atFirstSave({...form,expectedRevision:1,endTime:'00:01'},now).endTime,'00:01');
  assert.equal(form.endTime,undefined);
});

test('automatic role provenance survives draft edits and protected manual overrides',()=>{
  const f=fromRecord(fromCase());
  const e={...f.exercises[0]!,rawName:'卧推'};
  delete e.secondaryIds;delete e.regionIds;
  const auto=autoAssign(e,new Map());
  assert.deepEqual(auto.secondaryIds,['triceps','shoulder_front']);
  const record=toRecord({...f,exercises:[auto]});
  assert.equal(record.exercises[0]?.regionMapping?.source,'automatic');
  assert.deepEqual(toRecord(parseForm(fromRecord(record))),record);
  const manual=toRecord({...f,exercises:[{...e,regionIds:['chest'],secondaryIds:[]}]});
  const memory=roleMemory([manual,record]);
  assert.deepEqual(autoAssign(e,memory).secondaryIds,[]);
  assert.deepEqual(autoAssign({...e,regionIds:[]},memory).regionIds,[]);
  const snapshot=agentSnapshot(fromRecord(manual));
  snapshot.exercises[0]!.region_ids=['quads'];
  snapshot.exercises[0]!.secondary_ids=[];
  const edited=applyAgentSheet(fromRecord(manual),'调整次数',snapshot);
  assert.deepEqual(edited.form.exercises[0]?.regionIds,['chest']);
  assert.throws(()=>parseForm({...f,exercises:[{...e,autoMapped:true}]}));
  assert.equal(proposal({...e,rawName:'未知动作',regionIds:['lats'],suggestedSecondary:['chest']},memory),null);
});
