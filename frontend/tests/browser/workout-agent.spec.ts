import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';
import type {AgentSheet} from '../../src/app/workout-agent.ts';
async function enter(page:Page){await page.setViewportSize({width:390,height:844});await page.route('**/api/v1/health',r=>r.fulfill({json:{aiConfigured:true,workoutAgent:true,debugMode:'off'}}));await page.goto('/');await page.getByRole('button',{name:'跳过设置',exact:true}).click();await page.getByRole('button',{name:'记录训练',exact:true}).click();}
async function send(page:Page,text:string){await page.getByLabel('训练描述',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();}
function created(sheet:AgentSheet){return {...sheet,exercises:[{id:'e1',name:'卧推',region_ids:['chest'],sets:[1,2].map(n=>({id:'s'+n,weight:40,unit:'kg',reps:10,rpe:null,notes:n===1?'原备注':'',status:sheet.mode==='plan'?'planned':'completed',basis:'unknown'}))}]};}
async function readSaved(page:Page){await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);return page.evaluate(async()=>{await window.storageTest.open('musclering');return window.storageTest.repo().list();});}

test('W01: official app Agent preserves manual edits, undo, draft refresh and final save',async({page})=>{
 let turn=0;const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/v1/workout-sheet',()=>{throw new Error('new entry must not use legacy parser');});
 await page.route('**/api/v1/workout-agent',async r=>{const b=r.request().postDataJSON();expect(b.forwardedProps??{}).toEqual({});turn++;const sheet=turn===1?created(b.state.sheet):structuredClone(b.state.sheet);
  if(turn===2){expect(sheet.exercises[0].sets[1].weight).toBe(45);expect(b.messages.some((m:{content:string})=>m.content==='卧推40kg2组10次')).toBe(true);sheet.exercises[0].sets[0].weight=20;}
  const state={...b.state,sheet,revision:turn,summary:'已处理'};
  await r.fulfill({contentType:'text/event-stream',body:[{type:'RUN_STARTED',threadId:b.threadId,runId:b.runId},{type:'STATE_SNAPSHOT',snapshot:state},{type:'RUN_FINISHED',threadId:b.threadId,runId:b.runId}].map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')});});
 await enter(page);await send(page,'卧推40kg2组10次');await expect(page.getByLabel('重量',{exact:true})).toHaveCount(2);await expect(page.getByLabel('本组RPE',{exact:true}).first()).toBeVisible();await expect(page.locator('.sheet-changed')).toHaveCount(0);
 await page.getByLabel('重量',{exact:true}).nth(1).fill('45');await send(page,'第一组改20kg');await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('20');await expect(page.getByLabel('重量',{exact:true}).nth(1)).toHaveValue('45');
 await page.getByRole('button',{name:'撤销',exact:true}).click();await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('40');await page.getByLabel('训练描述',{exact:true}).fill('');await expect(page.getByText('草稿已保存在本机',{exact:true})).toBeVisible();
 for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await page.reload();await page.getByRole('button',{name:'继续记录',exact:true}).click();await expect(page.getByLabel('重量',{exact:true}).nth(1)).toHaveValue('45');await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();
 const saved=await readSaved(page);expect(saved).toHaveLength(1);expect(saved[0]!.sets.map(s=>s.load.value)).toEqual([40,45]);expect(saved[0]!.sets[0]!.notes).toBe('原备注');expect(saved[0]!.exercises[0]!.regionMapping?.regionIds).toEqual(['chest','triceps','shoulder_front']);expect(errors).toEqual([]);
});

test('W02: preview followed by failure or stale response never overwrites current draft',async({page})=>{
 let turn=0;let release:(()=>void)|undefined;
 await page.route('**/api/v1/workout-agent',async r=>{const b=r.request().postDataJSON();expect(b.forwardedProps??{}).toEqual({});turn++;const sheet=turn===1?created(b.state.sheet):structuredClone(b.state.sheet);if(turn>1)sheet.exercises[0].sets[0].weight=80;if(turn===3)await new Promise<void>(r=>release=r);
  await r.fulfill({contentType:'text/event-stream',body:[{type:'RUN_STARTED',threadId:b.threadId,runId:b.runId},{type:'STATE_SNAPSHOT',snapshot:{...b.state,sheet}},turn===2?{type:'RUN_ERROR',message:'模拟未完成'}:{type:'RUN_FINISHED',threadId:b.threadId,runId:b.runId}].map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')});});
 await enter(page);await send(page,'卧推40kg2组10次');await expect(page.getByLabel('重量',{exact:true})).toHaveCount(2);await send(page,'第一组80kg');await expect(page.getByRole('alert')).toContainText('模拟未完成');await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('40');await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('第一组80kg');
 await send(page,'第一组80kg');await expect.poll(()=>!!release).toBe(true);await page.getByLabel('重量',{exact:true}).first().fill('35');release!();await expect(page.getByRole('button',{name:'发送',exact:true})).toBeEnabled();await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('35');
});
