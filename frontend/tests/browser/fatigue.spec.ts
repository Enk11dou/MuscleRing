import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';
import {fromCase} from '../helpers.ts';
import type {WorkoutRecord} from '../../src/domain/model.ts';

test.use({viewport:{width:390,height:844},timezoneId:'Asia/Shanghai'});
function bench():WorkoutRecord{
  const r=fromCase();
  return {...r,session:{...r.session,localDate:'2026-12-19',endTime:'12:00',durationMinutes:45},
    exercises:[{...r.exercises[0]!,rawName:'卧推',regionMapping:{version:'body-regions-v2',source:'user_confirmed',regionIds:['chest','triceps','shoulder_front'],secondaryIds:['triceps','shoulder_front']}}],
    sets:Array.from({length:8},(_,i)=>({...r.sets[0]!,position:i+1,id:'set-'+i,kind:'working',status:'completed',rpe:8}))};
}
async function openBody(page:Page){
  await page.clock.install({time:new Date('2026-12-20T12:00:00+08:00')});
  await page.goto('/frontend/tests/browser-harness/');
  await page.waitForFunction(()=>!!window.storageTest);
  await page.evaluate(async r=>{await window.storageTest.open('musclering');await window.storageTest.repo().save(r,null);window.storageTest.close()},bench());
  await page.route('**/api/v1/health',r=>r.fulfill({json:{aiConfigured:false}}));
  await page.goto('/');await page.getByRole('button',{name:'跳过设置'}).click();
}
test('two maps use distinct scales, feedback persists locally and original duration is preserved',async({page})=>{
  await openBody(page);
  const chest=page.locator('.body-map path[aria-label="胸肌"]').first();
  await expect(chest).toHaveAttribute('aria-description','疲劳估计 高');
  await expect(chest).toHaveAttribute('fill','#ff923c');
  await expect(page.locator('path[aria-label="肱三头肌"]').first()).toHaveAttribute('aria-description','疲劳估计 中');
  await expect(page.locator('path[aria-label="肱二头肌"]').first()).toHaveAttribute('aria-description','疲劳估计 数据不足');
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.getByRole('button',{name:'训练量',exact:true}).click();
  await expect(chest).toHaveAttribute('fill','#BEFF28');
  await expect(chest).toHaveAttribute('aria-description','近7天关联已完成8组 · 加权8组');
  await expect(page.locator('path[aria-label="肱三头肌"]').first()).toHaveAttribute('aria-description','近7天关联已完成8组 · 加权4组');
  await page.getByRole('button',{name:'疲劳',exact:true}).click();
  await chest.focus();await page.keyboard.press('Enter');
  const modal=page.getByRole('dialog');
  await expect(modal).toContainText('24 小时前');
  await expect(modal.locator('.load-trend b')).toHaveText(['2.82','2']);
  await expect(modal).toContainText('近7天折算 8 组 · 近28天周均 2 组');
  const tired=page.getByRole('button',{name:'仍然疲劳'});
  await tired.click();await expect(tired).toHaveAttribute('aria-pressed','true');
  await expect(modal.locator('.load-summary')).toContainText('高');
  await expect(chest).toHaveAttribute('data-tired','true');
  await expect(page.locator('.today-focus')).toContainText('自评仍疲劳胸肌');
  await page.reload();await chest.focus();await page.keyboard.press('Enter');
  await expect(tired).toHaveAttribute('aria-pressed','true');
  await tired.click();await expect(tired).toHaveAttribute('aria-pressed','false');
  await page.getByLabel('关闭弹窗').click();
  await page.locator('.home-week-summary').click();await page.getByRole('button',{name:'全部记录'}).click();
  await expect(page.getByText(/耗能与部位|待核对/)).toHaveCount(0);
  await page.locator('.training-row').first().click();
  await page.getByLabel('训练选项',{exact:true}).click();
  await page.getByLabel('整场耗能评级').fill('9');
  await page.getByLabel('关闭弹窗').click();
  await page.getByLabel('保存训练',{exact:true}).click();
  await expect(page.getByText('训练已保存在本机')).toBeVisible();
  await page.locator('.home-week-summary').click();await page.getByRole('button',{name:'全部记录'}).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByText(/45 分钟/)).toBeVisible();
});
test('feedback backup roundtrip, invalid import and conflict roll back whole transaction',async({page})=>{
  await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);
  const result=await page.evaluate(async record=>{
    const api=window.storageTest;
    await api.open('source');
    const source=api.repo();
    await source.save(record,null);
    await source.setFeedback('2026-12-20','chest','一般',null);
    const b=await source.exportBackup();
    await api.open('target');
    await api.repo().importBackup(b);
    const restored=await api.repo().getFeedback('2026-12-20','chest');
    const tomorrow=await api.repo().getFeedback('2026-12-21','chest');
    await api.open('conflict');
    const repo=api.repo();
    await repo.setFeedback('2026-12-20','chest','状态良好',null);
    const refused=await repo.importBackup(b).then(()=>false,()=>true);
    const afterConflict=(await repo.list()).length;
    const stale=await repo.setFeedback('2026-12-20','chest','一般',null).then(()=>false,()=>true);
    await api.open('invalid');
    (b.stores.settings![0] as {value:string}).value='非法';
    const invalid=await api.repo().importBackup(b).then(()=>false,()=>true);
    return {afterConflict,version:b.schemaVersion,restored,tomorrow,refused,stale,invalid,records:(await api.repo().list()).length};
  },bench());
  expect(result).toEqual({afterConflict:0,version:5,restored:'一般',tomorrow:null,refused:true,stale:true,invalid:true,records:0});
});

test('decay changes the active band on the next minute and a new day has fresh feedback',async({page})=>{
  await openBody(page);
  const chest=page.locator('.body-map path[aria-label="胸肌"]').first();
  await expect(chest).toHaveAttribute('aria-description','疲劳估计 高');
  await page.clock.fastForward(90000);
  await expect(chest).toHaveAttribute('aria-description','疲劳估计 中');
  await chest.focus();await page.keyboard.press('Enter');
  const good=page.getByRole('button',{name:'状态良好'});
  await good.click();await expect(good).toHaveAttribute('aria-pressed','true');
  await page.clock.fastForward(86400000);
  await expect(good).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('.load-summary')).toContainText('低');
});

test('rolling goals and today’s feeling update priority immediately without recalibration',async({page})=>{
  await openBody(page);
  await page.clock.fastForward(86400000+90000);
  const suggested=page.locator('.today-focus [data-kind="优先考虑"]');
  const arm=suggested.getByRole('button',{name:'查看肱三头肌详情'});
  await arm.click();
  const goal=page.locator('.rolling-goal summary');
  await goal.click();
  await page.getByLabel('近7天目标组数').fill('4');
  await page.getByRole('button',{name:'保存目标'}).click();
  await expect(goal).toContainText('4 / 4 组');
  await page.getByLabel('关闭弹窗').click();
  await expect(arm).toHaveCount(0);
  await page.reload();
  await page.getByRole('button',{name:'训练量',exact:true}).click();
  await expect(page.locator('.volume-goals')).toContainText('4 / 4 组 · 已达标');
  await page.locator('.volume-goals button').click();
  await expect(goal).toContainText('4 / 4 组');
  await page.getByLabel('关闭弹窗').click();
  await page.getByRole('button',{name:'疲劳',exact:true}).click();
  await page.locator('.body-map path[aria-label="肱三头肌"]').first().focus();
  await page.keyboard.press('Enter');
  await expect(goal).toContainText('4 / 4 组');
  await goal.click();
  await page.getByLabel('近7天目标组数').fill('4.5');
  await page.getByRole('button',{name:'保存目标'}).click();
  await expect(goal).toContainText('4 / 4.5 组');
  await expect(arm).toHaveCount(1);
  const trend=page.locator('.load-trend');
  const before=await trend.innerText();
  await page.getByRole('button',{name:'仍然疲劳'}).click();
  await expect(arm).toHaveCount(0);
  expect(await trend.innerText()).toBe(before);
  await page.clock.fastForward(86400000);
  await expect(arm).toHaveCount(1);
  await expect(goal).toContainText('4 / 4.5 组');
  await goal.click();
  await page.getByLabel('近7天目标组数').fill('');
  await page.getByRole('button',{name:'保存目标'}).click();
  await expect(goal).toContainText('设置目标');
});

test('last completed sets are read-only inline references',async({page})=>{
  await openBody(page);
  await page.getByRole('button',{name:'记录训练',exact:true}).click();
  await page.getByText('手动填写',{exact:true}).click();
  await page.getByLabel('动作名称',{exact:true}).fill('卧推');
  await expect(page.locator('.set-reference')).toContainText('上次');
  await expect(page.locator('.set-reference')).toContainText('RPE 8');
  await expect(page.getByLabel('重量',{exact:true})).toHaveValue('');
  await expect(page.getByLabel('次数',{exact:true})).toHaveValue('');
  await page.getByLabel('动作名称',{exact:true}).fill('未训练动作');
  await expect(page.locator('.set-reference')).toHaveCount(0);
});

test('goal backup preserves feedback, rejects invalid values and rolls back conflicts',async({page})=>{
  await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);
  const result=await page.evaluate(async record=>{
    const api=window.storageTest,date='2026-12-20';
    await api.open('origin');
    await api.repo().save(record,null);
    await api.repo().setRollingGoal('chest',7.5,null);
    await api.repo().setFeedback(date,'chest','一般',null);
    const b=await api.repo().exportBackup();
    await api.open('destination');
    await api.repo().importBackup(b);
    const restored=await api.repo().bodyPreferences(date);
    const stale=await api.repo().setRollingGoal('chest',5,null).then(()=>false,()=>true);
    await api.open('collision');
    await api.repo().setRollingGoal('chest',10,null);
    const blocked=await api.repo().importBackup(b).then(()=>false,()=>true);
    const after=await api.repo().bodyPreferences(date);
    const count=(await api.repo().list()).length;
    await api.open('bad');
    const old=await api.repo().importBackup({...b,schemaVersion:5}).then(()=>false,()=>true);
    const goal=b.stores.settings!.find(row=>(row as {key:string}).key==='rollingGoal:chest') as {value:number};
    goal.value=1.2;
    const invalid=await api.repo().importBackup(b).then(()=>false,()=>true);
    return {version:b.schemaVersion,restored,stale,blocked,after,count,old,invalid};
  },bench());
  expect(result).toEqual({version:6,restored:{feelings:{chest:'一般'},goals:{chest:7.5}},
    stale:true,blocked:true,after:{feelings:{},goals:{chest:10}},count:0,old:true,invalid:true});
});
