import { test, expect } from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';
import { fromCase } from '../helpers.ts';
import type { WorkoutRecord } from '../../src/domain/model.ts';
import { emptyPlanning } from '../../src/domain/planning.ts';
const id='common-v1:barbell-bench';
function record(date='2026-11-24',reps=10):WorkoutRecord {
 const r=fromCase(); const entry=date+'-entry';return {...r,session:{...r.session,id:date,localDate:date,rawText:'合成样例',notes:''},exercises:[{id:entry,sessionId:date,exerciseId:id,rawName:'卧推',position:1,regionMapping:{regionIds:['chest'],source:'user_confirmed',version:'body-regions-v1'}}],sets:[{id:date+'-set',exerciseEntryId:entry,position:1,status:'completed',kind:'working',load:{value:40,unit:'kg',basis:'total_external',implementCount:null},reps}]};
}
test('P03: repository rejects stale/forged intent, planning CAS, preserves old backups and round trips new settings',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);
 const result=await page.evaluate(async p=>{
  await window.storageTest.open('p0-settings');const repo=window.storageTest.repo();const saved=await repo.savePlanning(p,null);
  let conflict=false;try{await repo.savePlanning({...saved,goalText:'覆盖'},null);}catch{conflict=true;}
  const backup=await repo.exportBackup();window.storageTest.close();await window.storageTest.open('p0-import');const target=window.storageTest.repo();await target.importBackup(backup);const restored=await target.getPlanning();
  const old={...backup,schemaVersion:1 as const,stores:{...backup.stores,settings:[]}};await target.importBackup(old);
  let future=false;try{await target.importBackup({...backup,schemaVersion:99});}catch{future=true;}
  let forged=false;try{await target.acceptSuggestion({});}catch{forged=true;}
  return {conflict,version:backup.schemaVersion,restored,future,forged};
 },emptyPlanning());
 expect(result.conflict).toBe(true);expect(result.version).toBe(2);expect(result.restored).toEqual(emptyPlanning());expect(result.future).toBe(true);expect(result.forged).toBe(true);
});
test('P05: acceptance rechecks revisions atomically; quota failure leaves planning unchanged',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);
 const result=await page.evaluate(async records=>{
  const api=window.storageTest;await api.open('p0-stale');const repo=api.repo();for(const r of records)await repo.save(r,null);
  const prefs=api.defaultPreferences();const scope=api.localDate(new Date(),prefs.timeZone)+'|'+prefs.weekStartsOn+'|'+prefs.timeZone;
  const rows=await repo.list();const candidate=api.recommendation(rows,null,'common-v1:barbell-bench',scope,true);
  const intent={schemaVersion:1,id:'stale',createdAt:new Date().toISOString(),scope,contextConfirmed:true,candidate};
  await repo.save({...rows[0]!,sets:rows[0]!.sets.map(s=>({...s,reps:9}))},0);
  let stale=false;try{await repo.acceptSuggestion(intent);}catch{stale=true;}
  const p={schemaVersion:1 as const,revision:0,goalText:'原安排',preferenceText:'',limitationsText:null,regionGoals:[],exercisePlans:[]};await repo.savePlanning(p,null);
  const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(value:unknown,key?:IDBValidKey){if(this.name==='settings')throw new DOMException('test','QuotaExceededError');return key===undefined?put.call(this,value):put.call(this,value,key);};
  let failure=false;try{await repo.savePlanning({...p,goalText:'不可提交'},0);}catch{failure=true;}finally{IDBObjectStore.prototype.put=put;}
  return {stale,failure,planning:await repo.getPlanning(),accepted:await repo.getAcceptedSuggestion(),count:(await repo.list()).reduce((n,r)=>n+r.sets.length,0)};
 },[record(),record('2026-11-20')]);
 expect(result.stale).toBe(true);expect(result.failure).toBe(true);expect(result.planning?.goalText).toBe('原安排');expect(result.accepted).toBeNull();expect(result.count).toBe(2);
});
