import {test,expect} from '@playwright/test';
const sheet={mode:'plan',title:'验证计划',exercises:[{id:'e1',name:'卧推',sets:[{id:'s1',weight:40,unit:'kg',reps:10,rpe:null,notes:''},{id:'s2',weight:40,unit:'kg',reps:10,rpe:null,notes:''}]}]};
const state={sheet,undo:[],revision:1,summary:'已生成2组'};

test('A01: official AG-UI client renders tool trace, patches sheet and rolls back failed turn',async({page})=>{
 let turn=0;const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/v1/agent-lab',async route=>{
  if(route.request().method()==='GET'){await route.fulfill({json:{available:true}});return;}
  const input=route.request().postDataJSON();turn++;
  if(turn===2){expect(input.messages.some((m:{role:string})=>m.role==='tool')).toBe(true);expect(input.state.sheet.exercises[0].sets[0].weight).toBe(40);}
  const changed=structuredClone(state);if(turn===2)changed.sheet.exercises[0]!.sets[0]!.weight=20;
  const events=[{type:'RUN_STARTED',threadId:input.threadId,runId:input.runId},{type:'TOOL_CALL_START',toolCallId:'t'+turn,toolCallName:'update_sets'},{type:'TOOL_CALL_ARGS',toolCallId:'t'+turn,delta:'{}'},{type:'TOOL_CALL_END',toolCallId:'t'+turn},{type:'TOOL_CALL_RESULT',messageId:'result'+turn,toolCallId:'t'+turn,content:'已返回'},{type:'STATE_SNAPSHOT',snapshot:changed},turn===2?{type:'RUN_ERROR',message:'模拟断线'}:{type:'RUN_FINISHED',threadId:input.threadId,runId:input.runId}];
  await route.fulfill({contentType:'text/event-stream',body:events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')});
 });
 await page.goto('/?agent-lab=1');await page.getByLabel('告诉训练助手').fill('卧推40kg2组10次');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.locator('.lab-exercise tbody tr')).toHaveCount(2);
 await page.getByText('本次操作 · 1 步').click();await expect(page.getByText('修改指定字段',{exact:true})).toBeVisible();
 await page.getByLabel('告诉训练助手').fill('第一组改20kg');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.getByRole('alert')).toContainText('模拟断线');await expect(page.locator('.lab-exercise tbody tr').first()).toContainText('40 kg');await expect(page.getByLabel('告诉训练助手')).toHaveValue('第一组改20kg');
 for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 expect(errors).toEqual([]);
});

test('A02: cancel retains input, no formal database is created; disabled backend explains start',async({page})=>{
 let release:(()=>void)|undefined;
 await page.route('**/api/v1/agent-lab',async route=>{
  if(route.request().method()==='GET'){await route.fulfill({json:{available:true}});return;}
  await new Promise<void>(r=>release=r);await route.abort().catch(()=>{});
 });
 await page.goto('/?agent-lab=1');await page.getByLabel('告诉训练助手').fill('制定计划');await page.getByRole('button',{name:'发送',exact:true}).click();await expect.poll(()=>!!release).toBe(true);await page.getByRole('button',{name:'停止',exact:true}).click();release!();await expect(page.getByRole('button',{name:'发送',exact:true})).toBeEnabled();await expect(page.getByLabel('告诉训练助手')).toHaveValue('制定计划');expect(await page.evaluate(async()=>(await indexedDB.databases()).map(d=>d.name))).not.toContain('musclering');
 await page.unroute('**/api/v1/agent-lab');await page.route('**/api/v1/agent-lab',r=>r.fulfill({status:404,json:{detail:'disabled'}}));page.on('dialog',d=>d.accept());await page.reload();await expect(page.getByRole('alert')).toContainText('验证服务未启动');await expect(page.getByRole('button',{name:'发送',exact:true})).toBeDisabled();
});
