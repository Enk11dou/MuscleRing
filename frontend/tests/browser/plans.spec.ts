import {test,expect} from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';
import {newPlanForm} from '../../src/app/plans.ts';
import {defaultPreferences} from '../../src/app/model.ts';
import {fromCase} from '../helpers.ts';
test('PL03: version3 draft backup retains planned sets and intent-compatible draft without changing raw records',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);const r=fromCase();const planned={...r,sets:r.sets.map(s=>({...s,status:'planned' as const}))};const form=newPlanForm(defaultPreferences());form.rawText='下次训练计划草稿';
 const result=await page.evaluate(async({planned,form})=>{await window.storageTest.open('plan-source');const repo=window.storageTest.repo();await repo.save(planned,null);await repo.saveFormDraft(form,null,'plan-token');const backup=await repo.exportBackup();window.storageTest.close();await window.storageTest.open('plan-target');const dest=window.storageTest.repo();await dest.importBackup(backup);await window.storageTest.open('plan-downgrade','legacy');let downgraded=false;try{await window.storageTest.repo('legacy').importBackup({...backup,schemaVersion:2});}catch{downgraded=true;}if((await window.storageTest.repo('legacy').list()).length)throw new Error('Invalid downgrade wrote records');return {record:await dest.get(planned.session.id),draft:await dest.getFormDraft(),version:backup.schemaVersion,downgraded};},{planned,form});
 expect(result.record).toEqual(planned);expect(result.draft?.value.intent).toBe('plan');expect(result.draft?.value.rawText).toBe(form.rawText);expect(result.version).toBe(3);expect(result.downgraded).toBe(true);
});
