import {test,expect} from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';
import {emptyPersonalExercises,mergePersonal} from '../../src/domain/personal-exercises.ts';
import type {WorkoutRecord} from '../../src/domain/model.ts';
function record(id:string,name:string,date:string):WorkoutRecord {return {schemaVersion:1,session:{id,localDate:date,timeZone:'Asia/Shanghai',revision:0},exercises:[{id:id+'-e',sessionId:id,position:1,rawName:name,exerciseId:'common-v1:barbell-bench'}],sets:[{id:id+'-s',exerciseEntryId:id+'-e',position:1,kind:'working',status:'completed',load:{value:40,unit:'kg',basis:'total_external',implementCount:null},reps:10}]};}
test('PE02: archive backup roundtrip, downgrade rejection, collision abort and revision protection',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);const state=mergePersonal(emptyPersonalExercises(),'卧推','杠铃卧推','merge-one');
 const result=await page.evaluate(async({state,record})=>{await window.storageTest.open('archive-source');const source=window.storageTest.repo();await source.save(record,null);await source.savePersonalExercises(state,null);const backup=await source.exportBackup();let stale=false;try{await source.savePersonalExercises({...state,revision:2},null);}catch{stale=true;}
 await window.storageTest.open('archive-target','target');const dest=window.storageTest.repo('target');await dest.importBackup(backup);
 await window.storageTest.open('archive-conflict','conflict');const conflict=window.storageTest.repo('conflict');await conflict.savePersonalExercises({...state,groups:[],history:[]},null);let blocked=false;try{await conflict.importBackup(backup);}catch{blocked=true;}
 await window.storageTest.open('archive-downgrade','downgrade');let downgraded=false;try{await window.storageTest.repo('downgrade').importBackup({...backup,schemaVersion:3});}catch{downgraded=true;}
 return {version:backup.schemaVersion,saved:await dest.getPersonalExercises(),stale,blocked,rows:(await conflict.list()).length,downgraded};},{state,record:record('one','卧推','2026-11-24')});
 expect(result).toMatchObject({version:4,saved:state,stale:true,blocked:true,rows:0,downgraded:true});
});
