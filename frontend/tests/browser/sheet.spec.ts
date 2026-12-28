import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';
type RequestBody={requestId:string;text:string;mode:string;selectedExerciseId:string|null;exercises:{id:string;rawName:string;sets:{id:string;weight:string;reps:string;unit:string|null;rpe:string;notes:string;status:string}[]}[]};
function addition(text:string,name='卧推',weights:(number|null)[]=[40,40,40]){return {source:text,exercise:{rawName:name,exerciseId:null,regionIds:name==='卧推'?['chest']:['lats'],sets:weights.map((weight,i)=>({position:i+1,kind:'unknown',status:'completed',load:{value:weight,unit:weight===null?null:'kg',basis:'unknown',implementCount:null},reps:10,sourceText:text}))}};}
async function enter(page:Page){await page.setViewportSize({width:390,height:844});await page.route('**/api/v1/health',r=>r.fulfill({json:{aiConfigured:true,debugMode:'off'}}));await page.goto('/');await page.getByRole('button',{name:'跳过设置',exact:true}).click();await page.getByRole('button',{name:'记录训练',exact:true}).click();}
async function send(page:Page,text:string){await page.getByLabel('训练描述',{exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();}
async function mock(page:Page,answer:(body:RequestBody)=>Record<string,unknown>[]|Promise<Record<string,unknown>[]>) {await page.route('**/api/v1/workout-sheet',async r=>{const body=r.request().postDataJSON() as RequestBody;const events=await answer(body);await r.fulfill({contentType:'application/x-ndjson',body:events.map(e=>JSON.stringify({...e,requestId:body.requestId})).join('\n')+'\n'});});}
const result=(extra:Record<string,unknown>={})=>({type:'result',patches:[],additions:[],warnings:[],unresolved:[],...extra});

test('S01: one sheet, initial generation, exact edit, undo and append preserve saved sets',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await enter(page);
 await mock(page,b=>{
  if(!b.exercises.length)return [result({additions:[addition(b.text)]})];
  if(b.text.includes('引体'))return [result({additions:[addition(b.text,'引体向上',[null,null])]})];
  return [result({patches:[{kind:'update',exerciseId:b.exercises[0]!.id,setId:b.exercises[0]!.sets[0]!.id,field:'weight',before:'40',value:'20'}]})];
 });
 await send(page,'卧推40kg3组10次');await expect(page.getByLabel('重量',{exact:true})).toHaveCount(3);await expect(page.locator('.parse-review')).toHaveCount(0);await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('');
 await send(page,'卧推第一组改20kg');await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('20');await expect(page.getByLabel('重量',{exact:true}).nth(1)).toHaveValue('40');await expect(page.locator('.sheet-changed')).toHaveCount(0);
 await page.getByRole('button',{name:'撤销',exact:true}).click();await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('40');await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('卧推第一组改20kg');
 await send(page,'引体向上2组每组10次');await expect(page.locator('.exercise-tabs button')).toHaveCount(2);await expect(page.getByLabel('重量',{exact:true})).toHaveCount(2);
 for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}

 await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);const records=await page.evaluate(async()=>{await window.storageTest.open('musclering');return window.storageTest.repo().list();});expect(records[0]!.sets.map(s=>s.load.value)).toEqual([40,40,40,null,null]);expect(errors).toEqual([]);
});

test('S03: ambiguous target uses choice, aborted stale answer cannot override manual edit',async({page})=>{
 await enter(page);let resolve:(()=>void)|undefined;
 await mock(page,async b=>{
  if(!b.exercises.length)return [result({additions:[addition(b.text),addition(b.text,'划船')]})];
  if(b.text==='第一组改20kg'&&!b.selectedExerciseId)return [{type:'clarification',message:'要修改哪个动作？',choices:b.exercises.map((e,i)=>({id:e.id,name:e.rawName,index:i+1}))}];
  if(b.text==='卧推第一组改30kg')await new Promise<void>(r=>resolve=r);
  const e=b.exercises.find(e=>e.id===b.selectedExerciseId)??b.exercises[0]!;
  return [result({patches:[{kind:'update',exerciseId:e.id,setId:e.sets[0]!.id,field:'weight',before:'40',value:b.text.includes('30')?'30':'20'}]})];
 });
 await send(page,'卧推40kg3组10次，划船40kg3组10次');await expect(page.locator('.exercise-tabs button')).toHaveCount(2);await send(page,'第一组改20kg');await page.getByRole('button',{name:'第2个动作 · 划船',exact:true}).click();await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('20');await page.getByRole('button',{name:'第1个动作 卧推'}).click();await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('40');
 await send(page,'卧推第一组改30kg');await expect.poll(()=>!!resolve).toBe(true);await page.getByLabel('重量',{exact:true}).first().fill('35');resolve!();await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('35');await expect(page.getByRole('button',{name:'发送',exact:true})).toBeEnabled();
});

test('S04: interrupted response or invalid patch never partially changes sheet; incomplete fields remain visible',async({page})=>{
 await enter(page);await mock(page,b=>!b.exercises.length?[result({additions:[addition(b.text,'卧推',[null])],unresolved:['重量未提供，可留空']})]:[{type:'phase',message:'正在核对…'}]);
 await send(page,'卧推1组10次');await expect(page.getByLabel('重量',{exact:true})).toHaveValue('');await expect(page.getByText('重量未提供，可留空',{exact:true})).toBeVisible();await send(page,'卧推第一组改20kg');await expect(page.getByRole('alert')).toContainText('连接提前结束');await expect(page.getByLabel('重量',{exact:true})).toHaveValue('');await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('卧推第一组改20kg');
});

test('S05: unsent corrections cannot be silently discarded by saving',async({page})=>{
 await enter(page);await mock(page,b=>[result({additions:[addition(b.text)]})]);await send(page,'卧推40kg3组10次');await expect(page.getByRole('button',{name:'保存训练',exact:true})).toBeEnabled();
 await page.getByLabel('训练描述',{exact:true}).fill('卧推第一组改20kg');await expect(page.locator('.composer-unsent')).toContainText('未发送的文字会保留');
 await page.getByLabel('保存训练',{exact:true}).click();
 await expect(page.getByText('训练已保存，未发送的文字已留在「继续记录」',{exact:true})).toBeVisible();
 await page.reload();
 await page.getByRole('button',{name:'继续记录'}).click();
 await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('卧推第一组改20kg');
});
