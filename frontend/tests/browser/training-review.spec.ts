import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';

test.use({viewport:{width:390,height:844},timezoneId:'Asia/Shanghai'});
test.beforeEach(async({page})=>{
  await page.clock.install({time:new Date('2026-12-19T20:00:00+08:00')});
});
async function enter(page:Page) {
  await page.route('**/api/v1/health',r=>r.fulfill({json:{aiConfigured:true}}));
  await page.goto('/');
  await page.getByRole('button',{name:'跳过设置'}).click();
}
async function prepare(page:Page,name:string,date?:string){
  await page.getByRole('button',{name:'记录训练',exact:true}).click();
  await page.getByText('手动填写',{exact:true}).click();
  if(date){
    await page.getByLabel('训练选项',{exact:true}).click();
    await page.getByLabel('训练日期',{exact:true}).fill(date);
    if(date<'2026-12-19')await expect(page.getByLabel('整场耗能评级')).toHaveCount(0);
    await page.getByLabel('关闭弹窗').click();
  }
  await page.getByLabel('动作名称',{exact:true}).fill(name);
  await page.getByLabel('次数',{exact:true}).fill('8');
}
async function save(page:Page){
  await page.getByLabel('保存训练',{exact:true}).click();
  await expect(page.getByText('训练已保存在本机')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(/待核对|核对动作部位|耗能与部位/)).toHaveCount(0);
}
async function read(page:Page){
  await page.goto('/frontend/tests/browser-harness/');
  await page.waitForFunction(()=>!!window.storageTest);
  return page.evaluate(async()=>{await window.storageTest.open('musclering');return window.storageTest.repo().list()});
}
test('optional rating in training options and automatic mapping survive reload',async({page})=>{
  await enter(page);await prepare(page,'卧推');
  await page.getByLabel('训练选项',{exact:true}).click();
  const bars=page.locator('.effort-bars');
  const lit=bars.locator('[data-lit=true]');
  await expect(lit).toHaveCount(0);
  const box=(await bars.boundingBox())!;
  const at=(n:number)=>box.x+box.width*(n-0.5)/10;
  await page.mouse.click(at(1),box.y+8);
  await expect(lit).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(at(10),box.y+8,{steps:10});
  await page.mouse.up();
  await expect(lit).toHaveCount(10);
  await page.getByRole('button',{name:'清除评级'}).click();
  await expect(lit).toHaveCount(0);
  await page.mouse.click(at(7),box.y+8);
  await expect(lit).toHaveCount(7);
  await expect(page.getByLabel('整场耗能评级')).toHaveValue('7');
  await expect(page.getByLabel('时长（分钟）')).toHaveCount(0);
  await page.getByLabel('关闭弹窗').click();
  await save(page);
  await page.reload();
  await expect(page.getByText(/近7天训练/)).toContainText('1 次');
  await page.locator('.body-map path[aria-label="肱三头肌"]').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('近7天折算 0.5 组');
  await page.getByLabel('关闭弹窗').click();
  await prepare(page,'卧推');await save(page);
  const rows=await read(page);
  expect(rows).toHaveLength(2);
  expect(rows.every(r=>r.exercises[0]?.regionMapping?.source==='automatic'&&r.exercises[0]?.regionMapping?.secondaryIds?.includes('triceps'))).toBe(true);
  expect(rows.find(r=>r.session.effort)?.session).toMatchObject({effort:7,endTime:'20:00'});
  expect(rows.filter(r=>r.session.effort===undefined)).toHaveLength(1);
});

test('custom exercise saves first and sends only its name in the background',async({page})=>{
  const name='单臂绳索跪姿高位下拉';
  let finish!:()=>void;
  const ready=new Promise<void>(resolve=>{finish=resolve});
  await page.route('**/api/v1/exercise-roles',async r=>{
    expect(r.request().postDataJSON()).toEqual({name});
    await ready;
    await r.fulfill({json:{primary:['lats'],secondary:['biceps']}});
  });
  await enter(page);await prepare(page,name);
  await expect(page.locator('.auto-role-hint')).toBeVisible();
  await save(page);
  finish();
  await expect(page.locator('path[aria-label="背阔肌"]').first()).toHaveAttribute('aria-description','疲劳估计 低');
  const [record]=await read(page);
  expect(record?.exercises[0]?.regionMapping).toMatchObject({source:'automatic',secondaryIds:['biceps']});
  expect(record?.session.effort).toBeUndefined();
  expect(record?.sets[0]?.reps).toBe(8);
});

test('invalid AI roles never become a user task or a fabricated rating',async({page})=>{
  await page.route('**/api/v1/exercise-roles',r=>r.fulfill({json:{primary:['lats'],secondary:['lats']}}));
  await enter(page);await prepare(page,'未收录动作');
  const response=page.waitForResponse('**/api/v1/exercise-roles');
  await save(page);await response;
  const [r]=await read(page);
  expect(r?.sets[0]?.reps).toBe(8);
  expect(r?.exercises[0]?.regionMapping).toBeUndefined();
  expect(r?.session.effort).toBeUndefined();
});

test('offline saving and optional manual correction take priority over defaults',async({page})=>{
  await enter(page);await prepare(page,'卧推');
  await page.context().setOffline(true);
  await page.getByLabel('动作选项',{exact:true}).click();
  await page.getByRole('button',{name:'肩前束 ½'}).click();
  await page.getByRole('button',{name:'完成',exact:true}).click();
  await save(page);
  await prepare(page,'卧推');await save(page);
  await page.context().setOffline(false);
  const rows=await read(page);
  expect(rows).toHaveLength(2);
  expect(rows.every(r=>JSON.stringify(r.exercises[0]?.regionMapping?.secondaryIds)==='["triceps"]')).toBe(true);
  expect(rows.map(r=>r.exercises[0]?.regionMapping?.source).sort()).toEqual(['automatic','user_confirmed']);
});
test('validated Agent roles attach on first save without review',async({page})=>{
  await page.route('**/api/v1/health',r=>r.fulfill({json:{aiConfigured:true,workoutAgent:true}}));
  await page.route('**/api/v1/workout-agent',async route=>{
    const b=route.request().postDataJSON();
    const ex={id:'e',name:'单臂跪姿高位下拉',region_ids:['lats','biceps'],secondary_ids:['biceps'],
      sets:[{id:'s',weight:20,unit:'kg',reps:10,rpe:null,notes:'',status:'completed'}]};
    const snapshot={...b.state,revision:1,sheet:{...b.state.sheet,exercises:[ex]}};
    await route.fulfill({contentType:'text/event-stream',body:[{type:'RUN_STARTED',threadId:b.threadId,runId:b.runId},
      {type:'STATE_SNAPSHOT',snapshot},{type:'RUN_FINISHED',threadId:b.threadId,runId:b.runId}]
      .map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'跳过设置'}).click();
  await page.getByRole('button',{name:'记录训练',exact:true}).click();
  await page.getByLabel('训练描述',{exact:true}).fill('单臂跪姿高位下拉20公斤10次');
  await page.getByRole('button',{name:'发送',exact:true}).click();
  await expect(page.getByLabel('次数',{exact:true})).toHaveValue('10');
  await save(page);
  const [record]=await read(page);
  expect(record?.exercises[0]?.regionMapping).toMatchObject({source:'automatic',regionIds:['lats','biceps'],secondaryIds:['biceps']});
  expect(record?.sets[0]?.load.value).toBe(20);
});

test('pre-launch backfills and edits have no effort prompt or automatic classification',async({page})=>{
  let calls=0;
  await page.route('**/api/v1/exercise-roles',r=>{calls++;return r.abort()});
  await enter(page);await prepare(page,'卧推','2026-12-18');await save(page);
  await page.locator('.home-week-summary').click();
  await page.getByRole('button',{name:'全部记录'}).click();
  await expect(page.getByText(/耗能与部位|待核对/)).toHaveCount(0);
  await page.locator('.training-row').first().click();
  await page.getByLabel('训练选项',{exact:true}).click();
  await expect(page.getByLabel('整场耗能评级')).toHaveCount(0);
  await page.getByLabel('关闭弹窗').click();
  await save(page);
  await prepare(page,'另一个动作','2026-12-18');await save(page);
  const rows=await read(page);
  expect(rows).toHaveLength(2);
  expect(calls).toBe(0);
  for(const record of rows){
    expect(record.session.localDate).toBe('2026-12-18');
    expect(record.session.effort).toBeUndefined();
    expect(record.session.endTime).toBeUndefined();
    expect(record.exercises[0]?.regionMapping).toBeUndefined();
  }
});

test('automatic associations survive backup and late AI cannot replace a manual edit',async({page})=>{
  let finish!:()=>void;
  const ready=new Promise<void>(resolve=>{finish=resolve});
  await page.route('**/api/v1/exercise-roles',async r=>{
    await ready;
    await r.fulfill({json:{primary:['lats'],secondary:['biceps']}});
  });
  await enter(page);await prepare(page,'单臂特殊动作');
  const request=page.waitForRequest('**/api/v1/exercise-roles');
  await save(page);await request;
  await page.locator('.home-week-summary').click();
  await page.getByRole('button',{name:'全部记录'}).click();
  await page.locator('.training-row').first().click();
  await page.getByLabel('动作选项',{exact:true}).click();
  await page.getByRole('button',{name:'胸肌',exact:true}).click();
  await page.getByRole('button',{name:'完成',exact:true}).click();
  await save(page);
  const response=page.waitForResponse('**/api/v1/exercise-roles');
  finish();await response;
  await prepare(page,'卧推');await save(page);
  const rows=await read(page);
  expect(rows.find(r=>r.exercises[0]?.rawName==='单臂特殊动作')?.exercises[0]?.regionMapping)
    .toMatchObject({source:'user_confirmed',regionIds:['chest']});
  const restored=await page.evaluate(async()=>{
    const api=window.storageTest;
    const backup=await api.repo().exportBackup();
    await api.open('new-db');
    await api.repo().importBackup(backup);
    return api.repo().list();
  });
  expect(restored).toEqual(rows);
});
