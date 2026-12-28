import test from 'node:test';
import assert from 'node:assert/strict';
import {fromCase} from './helpers.ts';
import type {WorkoutRecord} from '../src/domain/model.ts';
import {priorities,weightedVolumes} from '../src/app/body-priority.ts';
import {bandFor,fatigueMap,finishInstant,initialLoad,loadText,loadLabel} from '../src/domain/fatigue.ts';
import {feedbackKey,parseFeedback} from '../src/domain/muscle-feedback.ts';

function session(localDate:string,endTime?:string):WorkoutRecord {
  const r=fromCase();
  return {...r,session:{...r.session,localDate,...(endTime?{endTime}:{})},
    exercises:[{...r.exercises[0]!,regionMapping:{version:'body-regions-v2',source:'user_confirmed',regionIds:['chest','triceps'],secondaryIds:['triceps']}}],
    sets:[{...r.sets[0]!,kind:'working',status:'completed',rpe:null}]};
}
const atNoon=(records:WorkoutRecord[])=>fatigueMap(records,new Date('2026-12-20T04:00Z'),'2026-12-20','2026-12-14');
test('24 hour half life, addition across week boundary, no weekly reset',()=>{
  const rows=[session('2026-12-20','12:00'),session('2026-12-19','12:00'),session('2026-12-13','12:00')];
  const map=atNoon(rows);
  assert.equal(map.get('chest')?.remaining,1.5+1/128);
  assert.equal(map.get('triceps')?.remaining,(1.5+1/128)/2);
  assert.equal(map.get('chest')?.hours,0);
  assert.equal(map.get('biceps')?.remaining,null);
  assert.deepEqual(atNoon([...rows].reverse()),map);
});
test('RPE, warmups, absent fields and exclusions',()=>{
  const set=session('2026-12-20').sets[0]!;
  assert.deepEqual([0,6,6.5,7,8,8.5,10,null].map(rpe=>initialLoad({...set,rpe})),[.75,.75,1,1,1,1.25,1.25,1]);
  assert.equal(initialLoad({...set,kind:'warmup',rpe:6}),.375);
  assert.equal(initialLoad({...set,kind:'drop',rpe:9}),1.25);
  assert.equal(initialLoad({...set,status:'planned'}),0);
  assert.equal(initialLoad({...set,status:'skipped'}),0);
  assert.deepEqual([1.99,2,3.99,4,7.99,8].map(n=>bandFor(n).label),['低','中','中','高','高','很高']);
});
test('missing times or legacy associations suppress a misleading low; future records ignored',()=>{
  const known=session('2026-12-18','12:00'),missing=session('2026-12-19');
  const legacy:WorkoutRecord={...known,exercises:[{...known.exercises[0]!,regionMapping:{version:'body-regions-v1',source:'user_confirmed',regionIds:['chest']}}]};
  assert.equal(atNoon([known,missing]).get('chest')?.remaining,null);
  assert.equal(atNoon([known,legacy]).get('chest')?.missingRoles,1);
  assert.equal(atNoon([known,legacy]).get('triceps')?.remaining,.125);
  assert.equal(atNoon([session('2026-12-20','12:05')]).get('chest')?.last,null);
  assert.equal(atNoon([{...known,session:{...known.session,effort:10}}]).get('chest')?.remaining,.25);
});
test('ambiguous and nonexistent local times are not guessed',()=>{
  const ny=(date:string,time:string)=>finishInstant({...session(date,time).session,timeZone:'America/New_York'});
  assert.equal(ny('2026-11-01','01:30'),null);
  assert.equal(ny('2026-03-08','02:30'),null);
  assert.equal(ny('2026-03-08','03:30'),Date.parse('2026-03-08T07:30Z'));
});
test('day and region feedback validates keys and fixed values',()=>{
  const key=feedbackKey('2026-12-18','chest');
  assert.equal(parseFeedback(key,'一般'),'一般');
  assert.throws(()=>parseFeedback(key,'100%'));
  assert.throws(()=>parseFeedback('muscleFeedback:2026-02-30:chest','一般'));
  assert.throws(()=>parseFeedback('muscleFeedback:2026-02-28:bad','一般'));
});
test('backfills preserve timed work, bound uncertainty, and project both ends without extra training',()=>{
  const known=session('2026-12-18','12:00'),missing=session('2026-12-19');
  const load=atNoon([known,missing]).get('chest')!;
  assert.equal(load.missingTime,1);
  assert.equal(load.bounds![0],.25+2**(-1.5));
  assert.equal(load.bounds![1],.25+2**(-(12+1/60)/24));
  assert.deepEqual([0,12,24].map(h=>loadText(load,h)),['0.6–0.96','0.42–0.68','0.3–0.48']);
  assert.equal(loadLabel(load),'低');
  const today=atNoon([session('2026-12-20')]).get('chest')!;
  assert.equal(today.bounds![1],1);
  const wide=atNoon(Array(4).fill(missing));
  assert.equal(loadLabel(wide.get('chest')!),'低至中');
  assert.deepEqual(priorities(wide,new Map(),{feelings:{},goals:{}}).candidates,['triceps']);
});
test('priority uses only low known estimates, daily feedback and optional unmet goals',()=>{
  const row=session('2026-12-19','12:00');
  const rows=[row,row],loads=atNoon(rows),volumes=weightedVolumes(rows);
  assert.deepEqual([...volumes],[['chest',2],['triceps',1]]);
  assert.deepEqual(priorities(loads,volumes,{feelings:{},goals:{}}).candidates,['triceps','chest']);
  assert.deepEqual(priorities(loads,volumes,{feelings:{},goals:{chest:3}}).candidates,['chest','triceps']);
  assert.deepEqual(priorities(loads,volumes,{feelings:{chest:'仍然疲劳'},goals:{triceps:1}}),
    {tired:['chest'],high:[],candidates:[]});
  assert.equal(loads.get('chest')!.remaining,1);
  const heavy=atNoon(Array(8).fill(row));
  assert.deepEqual(priorities(heavy,volumes,{feelings:{chest:'状态良好'},goals:{}}),
    {tired:[],high:['chest'],candidates:[]});
});
test('weighted volume includes warmups, excludes skipped and missing weights',()=>{
  const r=session('2026-12-20','11:00');
  const mixed:WorkoutRecord={...r,sets:[{...r.sets[0]!,kind:'warmup'},{...r.sets[0]!,status:'skipped'}]};
  const legacy:WorkoutRecord={...r,exercises:[{...r.exercises[0]!,regionMapping:{version:'body-regions-v1',source:'user_confirmed',regionIds:['chest']}}]};
  assert.equal(weightedVolumes([legacy]).size,0);
  const rows=[mixed,legacy],volumes=weightedVolumes(rows);
  assert.deepEqual([...volumes],[['chest',1],['triceps',.5]]);
  const loads=atNoon(rows);
  assert.equal(loadLabel(loads.get('chest')!),'数据不足');
  assert.notEqual(loadText(loads.get('chest')!),'—');
  assert.deepEqual(priorities(loads,volumes,{feelings:{},goals:{}}).candidates,['triceps']);
});
