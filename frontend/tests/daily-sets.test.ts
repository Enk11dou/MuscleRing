import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyCompletedSets} from '../src/domain/daily-sets.ts';
import {fromCase} from './helpers.ts';
test('daily bars combine same-day sessions, retain zeros, ignore other dates and all uncompleted statuses',()=>{
 const r=fromCase();const days=['2026-11-23','2026-11-24','2026-11-25'];
 const make=(date:string)=>({...r,session:{...r.session,localDate:date},sets:r.sets.map((s,i)=>({...s,status:(i===0?'completed':i===1?'planned':'skipped') as 'completed'|'planned'|'skipped'}))});
 const records=[make(days[0]!),make(days[0]!),make('2026-11-22'),make(days[2]!)];const before=structuredClone(records);
 assert.deepEqual(dailyCompletedSets(records,days),[{date:days[0],sets:2},{date:days[1],sets:0},{date:days[2],sets:1}]);assert.deepEqual(records,before);
});
