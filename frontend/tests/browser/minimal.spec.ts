import {test,expect} from '@playwright/test';
import type {Page,Route} from '@playwright/test';
import type {} from '../browser-harness/bootstrap.ts';
import type {WorkoutRecord} from '../../src/domain/model.ts';
const date='2026-11-25';
function record(id:string,name='卧推',when='2026-11-24'):WorkoutRecord{return {schemaVersion:1,session:{id,localDate:when,timeZone:'Asia/Shanghai',revision:0,rawText:'合成训练原文'},exercises:[{id:id+'-e',sessionId:id,position:1,rawName:name,exerciseId:null,regionMapping:{regionIds:['chest'],source:'user_confirmed',version:'body-regions-v1'}}],sets:[{id:id+'-s',exerciseEntryId:id+'-e',position:1,kind:'warmup',status:'completed',load:{value:40,unit:'kg',basis:'total_external',implementCount:null},reps:10}]};}
async function enter(page:Page,rows:WorkoutRecord[]=[]){await page.setViewportSize({width:390,height:844});await page.clock.install({time:new Date(date+'T12:00:00+08:00')});if(rows.length){await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);await page.evaluate(async rows=>{await window.storageTest.open('musclering');for(const r of rows)await window.storageTest.repo().save(r,null);window.storageTest.close();},rows);}await page.route('**/api/v1/health',r=>r.fulfill({json:{aiConfigured:true}}));await page.goto('/');await page.getByRole('button',{name:'跳过设置',exact:true}).click();await expect(page.getByRole('heading',{name:'我的身体',exact:true})).toBeVisible();}
async function read(page:Page){await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);return page.evaluate(async()=>{await window.storageTest.open('musclering');return window.storageTest.repo().list();});}
async function sheetReply(route:Route,json:Record<string,unknown>,source:string,headers:Record<string,string>={}){
 const result={type:'result',requestId:json.requestId,patches:[],additions:(json.exercises as unknown[]).map(exercise=>({source,exercise})),warnings:json.warnings,unresolved:json.unresolved};
 const events=[result,...(json.debugTrace?[{type:'debug',requestId:json.requestId,record:json.debugTrace}]:[])];
 return route.fulfill({headers,contentType:'application/x-ndjson',body:events.map(e=>JSON.stringify(e)).join('\n')+'\n'});
}
async function mockParse(page:Page,unit:'kg'|null='kg'){await page.route('**/api/v1/workout-sheet',r=>{const p=r.request().postDataJSON();return sheetReply(r,{requestId:p.requestId,status:'review_needed',exercises:[{rawName:'卧推',exerciseId:null,regionIds:['chest'],sets:[40,45].map((w,i)=>({position:i+1,kind:i?'drop':'warmup',status:'completed',load:{value:w,unit,basis:'unknown',implementCount:null},reps:10-i*2,sourceText:p.text}))}],unresolved:[],warnings:[]},p.text);});}
test('M08: one visible merge entry above actions remains reversible',async({page})=>{
 await enter(page,[record('one','卧推'),record('two','杠铃卧推',date)]);await page.getByRole('button',{name:'统计',exact:true}).click();await expect(page.getByRole('button',{name:'合并动作',exact:true})).toHaveCount(1);await page.getByRole('button',{name:'合并动作',exact:true}).click();await page.getByLabel('要合并的动作',{exact:true}).selectOption('卧推');await page.getByLabel('保留的动作名称',{exact:true}).selectOption('杠铃卧推');await page.getByRole('button',{name:'确认合并，保留“杠铃卧推”',exact:true}).click();await expect(page.locator('.action-card')).toHaveCount(1);await page.getByRole('button',{name:'合并动作',exact:true}).click();await page.getByRole('button',{name:'撤销最近一次合并',exact:true}).click();await expect(page.locator('.action-card')).toHaveCount(2);
});
test('M09: deleting with an owned draft is atomic on revision and token failures',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);const r=record('atomic');const result=await page.evaluate(async r=>{
 const {fromRecord}=await import('../../src/app/model.ts');await window.storageTest.open('delete-atomic');const repo=window.storageTest.repo();const saved=await repo.save(r,null);await repo.saveFormDraft(fromRecord(saved.record),null,'draft-token');let tokenRejected=false,revisionRejected=false;try{await repo.delete(r.session.id,saved.record.session.revision,{id:'active',token:'wrong'});}catch{tokenRejected=true;}
 try{await repo.delete(r.session.id,99,{id:'active',token:'draft-token'});}catch{revisionRejected=true;}
 const kept=!!await repo.get(r.session.id)&&!!await repo.getFormDraft();await repo.delete(r.session.id,saved.record.session.revision,{id:'active',token:'draft-token'});return {tokenRejected,revisionRejected,kept,rows:(await repo.list()).length,draft:await repo.getFormDraft()};},r);
 expect(result).toEqual({tokenRejected:true,revisionRejected:true,kept:true,rows:0,draft:null});
});

test('M11: progress is visible when collapsed, positive green, negative red, single session hidden',async({page})=>{
 const upBase=record('up','上升',date);const up={...upBase,sets:[{...upBase.sets[0]!,load:{...upBase.sets[0]!.load,value:45}}]};
 const downBase=record('down','下降',date);const down={...downBase,sets:[{...downBase.sets[0]!,load:{...downBase.sets[0]!.load,value:35}}]};
 await enter(page,[record('up-old','上升'),up,record('down-old','下降'),down,record('single','只有一次')]);await page.getByRole('button',{name:'统计',exact:true}).click();
 await expect(page.getByRole('button',{name:'上升估算表现变化',exact:true})).toHaveClass(/positive/);await expect(page.getByRole('button',{name:'上升估算表现变化',exact:true})).toContainText('+12.5%');await expect(page.getByRole('button',{name:'下降估算表现变化',exact:true})).toHaveClass(/negative/);await expect(page.getByRole('button',{name:'下降估算表现变化',exact:true})).toContainText('-12.5%');await expect(page.getByRole('button',{name:'只有一次估算表现变化',exact:true})).toHaveCount(0);await expect(page.locator('.stats-expanded')).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('M12: production shell and saved backfill remain readable offline',async({page,context})=>{
 await page.goto('http://127.0.0.1:8000/');await page.getByRole('button',{name:'跳过设置',exact:true}).click();await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>undefined));await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByRole('button',{name:'手动填写',exact:true}).click();await page.getByLabel('动作名称',{exact:true}).fill('离线合成样例');await page.getByLabel('重量',{exact:true}).fill('20');await page.getByLabel('次数',{exact:true}).fill('8');await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();
 await context.setOffline(true);try{await page.reload();await expect(page.locator('.home-week-summary')).toContainText('1 次');await page.getByRole('button',{name:'统计',exact:true}).click();await expect(page.getByRole('button',{name:/离线合成样例.*展开/})).toBeVisible();await expect(page.locator('.top-status')).toContainText('离线');}finally{await context.setOffline(false);}
});

test('M19: no basis/count controls or unknown-basis labels; legacy fields survive editing unchanged',async({page})=>{
 const base=record('old','哑铃卧推');const old={...base,sets:base.sets.map(s=>({...s,load:{...s.load,basis:'per_implement' as const,implementCount:2}}))};await enter(page,[old]);await page.getByRole('button',{name:'统计',exact:true}).click();await page.getByRole('button',{name:/哑铃卧推.*展开/}).click();await page.locator('.stats-session>summary').click();await expect(page.locator('.stats-set')).not.toContainText('只');await page.getByRole('button',{name:'修改这次训练',exact:true}).click();await expect(page.getByText('这些重量是总重，还是每只？',{exact:true})).toHaveCount(0);await expect(page.getByLabel('用了几只器械？',{exact:true})).toHaveCount(0);await expect(page.getByLabel('重量含义',{exact:true})).toHaveCount(0);await expect(page.getByLabel('器械数量',{exact:true})).toHaveCount(0);await page.getByLabel('重量',{exact:true}).fill('42');await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();const rows=await read(page);expect(rows[0]!.sets[0]!.load).toEqual({value:42,unit:'kg',basis:'per_implement',implementCount:2});
});

test('M21: shared set headers and aligned editable rows on narrow screens',async({page})=>{
 await enter(page);await mockParse(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次45kg8次');await page.getByRole('button',{name:'发送',exact:true}).click();
 await expect(page.locator('.set-table-heading')).toHaveCount(1);await expect(page.locator('.set-table-heading')).toContainText('重量 / 单位');await expect(page.getByLabel('重量',{exact:true})).toHaveCount(2);
 for(const width of [390,320]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);const a=await page.getByLabel('重量',{exact:true}).nth(0).boundingBox(),b=await page.getByLabel('重量',{exact:true}).nth(1).boundingBox();expect(a!.x).toBe(b!.x);expect(a!.width).toBe(b!.width);const unit=await page.getByLabel('第1组单位',{exact:true}).boundingBox(),reps=await page.getByLabel('次数',{exact:true}).first().boundingBox();expect(Math.abs(unit!.y-a!.y)).toBeLessThan(2);expect(Math.abs(reps!.y-a!.y)).toBeLessThan(2);}
 await page.setViewportSize({width:390,height:844});await page.locator('.record-sets').evaluate(el=>window.scrollTo(0,el.getBoundingClientRect().top+window.scrollY-90));await page.getByLabel('重量',{exact:true}).nth(1).fill('47.5');await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();const rows=await read(page);expect(rows[0]!.sets.map(s=>s.load.value)).toEqual([40,47.5]);
});

test('M22: green tonnage precedes progress, sums selected week and switches ranges',async({page})=>{
 await enter(page,[record('a'),record('b','卧推',date),record('old','卧推','2026-11-18')]);await page.getByRole('button',{name:'统计',exact:true}).click();const volume=page.getByLabel('卧推训练吨位',{exact:true});await expect(volume).toContainText('800 kg·次');await expect(volume).toContainText('近7天吨位');const progress=page.getByRole('button',{name:'卧推估算表现变化'});expect(await volume.evaluate((el)=>!!(el.compareDocumentPosition(el.parentElement!.querySelector('.progress-badge')!)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);expect(await volume.evaluate(el=>getComputedStyle(el).color)).toBe('rgb(190, 255, 40)');
 await page.setViewportSize({width:320,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(progress).toBeVisible();const v=await volume.boundingBox(),p=await progress.boundingBox(),title=await page.locator('.action-card-toggle').first().boundingBox();expect(Math.abs(v!.y-p!.y)).toBeLessThan(8);expect(v!.y).toBeGreaterThanOrEqual(title!.y);expect(v!.y+v!.height).toBeLessThanOrEqual(title!.y+title!.height);await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'前7天',exact:true}).click();await expect(volume).toContainText('400 kg·次');await expect(volume).toContainText('前7天吨位');await page.getByRole('button',{name:'近28天',exact:true}).click();await expect(volume).toContainText('1,200 kg·次');
});

test('M24: dragging a set preserves its values and notes, no move-up button remains',async({page})=>{
 await enter(page);await mockParse(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次45kg8次');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByLabel('本组备注',{exact:true}).first().fill('跟随40kg');await page.getByLabel('本组RPE',{exact:true}).first().fill('8.5');await expect(page.getByRole('button',{name:'上移',exact:true})).toHaveCount(0);
 await page.locator('.record-sets').scrollIntoViewIfNeeded();const first=await page.getByRole('button',{name:'拖动第1组调整顺序'}).boundingBox(),second=await page.getByRole('button',{name:'拖动第2组调整顺序'}).boundingBox();await page.mouse.move(first!.x+first!.width/2,first!.y+first!.height/2);await page.mouse.down();await page.mouse.move(second!.x+second!.width/2,second!.y+second!.height/2,{steps:8});await expect(page.locator('.set-drag-ghost')).toBeVisible();await expect(page.locator('.set-drag-ghost')).toContainText('RPE 8.5');await expect(page.locator('.drag-target-after')).toHaveCount(1);await page.mouse.up();await expect(page.locator('.set-drag-ghost')).toHaveCount(0);await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('45');await expect(page.getByLabel('本组备注',{exact:true}).nth(1)).toHaveValue('跟随40kg');
 const handle=page.getByRole('button',{name:'拖动第1组调整顺序'});await handle.focus();await page.keyboard.press('ArrowDown');await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('40');await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();const rows=await read(page);expect(rows[0]!.sets.map(s=>[s.position,s.load.value,s.reps,s.notes??'',s.rpe??null])).toEqual([[1,40,10,'跟随40kg',8.5],[2,45,8,'',null]]);
});

test('M25: touch dragging reorders complete rows and cancellation preserves order',async({page})=>{
 await enter(page);await mockParse(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次45kg8次');await page.getByRole('button',{name:'发送',exact:true}).click();await page.locator('.record-sets').evaluate(el=>scrollTo(0,el.getBoundingClientRect().top+scrollY-90));
 const client=await page.context().newCDPSession(page);const first=await page.getByRole('button',{name:'拖动第1组调整顺序'}).boundingBox(),second=await page.getByRole('button',{name:'拖动第2组调整顺序'}).boundingBox();
 const a={x:first!.x+first!.width/2,y:first!.y+first!.height/2},b={x:second!.x+second!.width/2,y:second!.y+second!.height/2};
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[b]});await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('40');
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[b]});await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect(page.getByLabel('重量',{exact:true}).first()).toHaveValue('45');await client.detach();
});


test('M26: settings has an explicit working return-home button from home and statistics',async({page})=>{
 await enter(page,[record('settings-return')]);
 for(const source of ['home','statistics']){
  if(source==='statistics')await page.getByRole('button',{name:'统计',exact:true}).click();
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await expect(page.getByRole('heading',{name:'个人设置',exact:true})).toBeVisible();
  const back=page.getByRole('button',{name:'返回首页',exact:true});
  await expect(back).toBeVisible();
  await expect(page.getByRole('button',{name:'设置',exact:true})).toHaveCount(0);
  await back.click();
  await expect(page.getByRole('heading',{name:'我的身体',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'记录训练',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'设置',exact:true})).toBeVisible();
 }
 await page.getByRole('button',{name:'统计',exact:true}).click();
 await expect(page.getByRole('button',{name:/卧推.*展开/})).toBeVisible();
});

test('M27: deleting all records requires two confirmations, cancel is safe, preferences remain',async({page})=>{
 await enter(page,[record('clear-a'),record('clear-b','硬拉')]);await page.getByRole('button',{name:'设置',exact:true}).click();
 await page.getByRole('button',{name:'删除全部记录',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('2 次');await page.getByRole('button',{name:'继续删除',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('最后确认');await page.getByRole('button',{name:'取消',exact:true}).click();expect(await read(page)).toHaveLength(2);
 await page.goto('/');await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('button',{name:'删除全部记录',exact:true}).click();await page.getByRole('button',{name:'继续删除',exact:true}).click();await page.getByRole('button',{name:'确认删除所有记录',exact:true}).click();await expect(page.getByText('所有已保存记录已删除，肌群反馈、目标、偏好与未完成草稿保留',{exact:true})).toBeVisible();expect(await read(page)).toHaveLength(0);await page.goto('/');await expect(page.getByRole('heading',{name:'我的身体',exact:true})).toBeVisible();
});

test('M28: real left drag reveals delete; cancel keeps all; confirmed action deletion preserves other exercises',async({page})=>{
 const a=record('mixed'),b=record('other','深蹲');const mixed={...a,exercises:[...a.exercises,{...b.exercises[0]!,sessionId:a.session.id,position:2}],sets:[...a.sets,...b.sets]};await enter(page,[mixed,record('older','卧推','2026-11-01')]);await page.getByRole('button',{name:'统计',exact:true}).click();
 const surface=page.getByLabel('卧推，左滑显示删除动作',{exact:true});const box=(await surface.boundingBox())!;await page.mouse.move(box.x+box.width-30,box.y+30);await page.mouse.down();await page.mouse.move(box.x+60,box.y+30,{steps:8});await page.mouse.up();
 await expect(page.getByRole('button',{name:'删除动作卧推',exact:true})).toBeVisible();await expect(page.locator('.stats-expanded')).toHaveCount(0);await page.getByRole('button',{name:'删除动作卧推',exact:true}).click();const dialog=page.getByRole('dialog');
 await expect(dialog).toContainText('选择要删除的日期');
 await expect(dialog).not.toContainText('2026-11-01');
 await page.getByLabel('关闭弹窗').click();
 await page.getByRole('button',{name:'删除动作卧推',exact:true}).click();
 await dialog.getByRole('button',{name:/2026-11-24/}).click();
 await dialog.getByRole('button',{name:'确认删除这次动作'}).click();
 await expect(page.locator('.delete-undo-banner')).toContainText('已删除');
 const rows=await read(page);
 expect(rows).toHaveLength(2);
 expect(rows.find(r=>r.session.id==='older')?.exercises[0]?.rawName).toBe('卧推');
 const edited=rows.find(r=>r.session.id==='mixed')!;
 expect(edited.exercises.map(e=>[e.rawName,e.position])).toEqual([['深蹲',1]]);
 expect(edited.sets.map(s=>[s.load.value,s.reps])).toEqual([[40,10]]);
});

test('M29: atomic bulk deletion rolls back on stale revision and protects edit drafts',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);const result=await page.evaluate(async rows=>{
 await window.storageTest.open('bulk-conflict');const repo=window.storageTest.repo();for(const r of rows)await repo.save(r,null);const snapshot=await repo.list();await repo.save({...snapshot[1]!,session:{...snapshot[1]!.session,notes:'concurrent change'}},snapshot[1]!.session.revision);
 let conflict=false;try{await repo.removeRecords(snapshot);}catch{conflict=true;}const retained=(await repo.list()).length;
 const {fromRecord}=await import('../../src/app/model.ts');const fresh=await repo.list();await repo.saveFormDraft(fromRecord(fresh[0]!),null,'editing');let protectedDraft=false;try{await repo.removeRecords(fresh);}catch{protectedDraft=true;}return {conflict,retained,protectedDraft,after:(await repo.list()).length,draft:!!await repo.getFormDraft()};},[record('a'),record('b','深蹲')]);expect(result).toEqual({conflict:true,retained:2,protectedDraft:true,after:2,draft:true});
});

test('M30: statistics session dates display weekday and previous-week hints',async({page})=>{
 await enter(page,[record('this','卧推',date),record('last','卧推','2026-11-18')]);await page.getByRole('button',{name:'统计',exact:true}).click();await page.getByRole('button',{name:/卧推.*展开/}).click();await expect(page.locator('.stats-session>summary')).toContainText('11月25日 · 周三');await page.getByRole('button',{name:'前7天',exact:true}).click();await page.getByRole('button',{name:/卧推.*展开/}).click();await expect(page.locator('.stats-session>summary')).toContainText('11月18日 · 上周三');
});

test('M31: touch swipe reveals deletion without opening the action; canceled swipe is harmless',async({page})=>{
 await enter(page,[record('touch-swipe')]);await page.getByRole('button',{name:'统计',exact:true}).click();const surface=page.getByLabel('卧推，左滑显示删除动作',{exact:true});const box=(await surface.boundingBox())!;const client=await page.context().newCDPSession(page);const a={x:box.x+box.width-40,y:box.y+30},b={x:box.x+40,y:box.y+30};
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[b]});await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await expect(page.getByRole('button',{name:'删除动作卧推',exact:true})).not.toBeVisible();
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[b]});await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect(page.getByRole('button',{name:'删除动作卧推',exact:true})).toBeVisible();await expect(page.locator('.stats-expanded')).toHaveCount(0);await page.getByRole('button',{name:'删除动作卧推',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByLabel('关闭弹窗').click();await client.detach();
});

test('M32: bulk clear retains new draft, preferences and identity mapping; deleted IDs cannot be reused',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);const result=await page.evaluate(async r=>{
 const {blankForm,defaultPreferences}=await import('../../src/app/model.ts');await window.storageTest.open('clear-preserve');const repo=window.storageTest.repo();await repo.save(r,null);const prefs={...defaultPreferences(),unit:'lb' as const,onboarded:true};await repo.setPreferences(prefs);const f=blankForm(prefs);f.exercises[0]!.rawName='未完成的新动作';await repo.saveFormDraft(f,null,'new-draft');await repo.savePersonalExercises({revision:1,groups:[],history:[]},null);const snapshot=await repo.list();await repo.removeRecords(snapshot);let identityProtected=false;try{await repo.save(r,null);}catch{identityProtected=true;}const backup=await repo.exportBackup();return {records:(await repo.list()).length,draft:(await repo.getFormDraft())?.token,unit:(await repo.getPreferences())?.unit,identity:!!await repo.getPersonalExercises(),identityProtected,sets:backup.stores.sets?.length,exercises:backup.stores.sessionExercises?.length};},record('clear-preserve-r'));expect(result).toEqual({records:0,draft:'new-draft',unit:'lb',identity:true,identityProtected:true,sets:0,exercises:0});
});

test('M33: failure after first bulk write rolls back all affected sessions',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);const result=await page.evaluate(async rows=>{
 await window.storageTest.open('bulk-rollback');const repo=window.storageTest.repo();for(const r of rows)await repo.save(r,null);const snapshot=await repo.list();let rejected=false;try{await repo.removeRecords(snapshot,[{sessionId:snapshot[0]!.session.id,exerciseIds:snapshot[0]!.exercises.map(e=>e.id)},{sessionId:snapshot[1]!.session.id,exerciseIds:['does-not-exist']}]);}catch{rejected=true;}const after=await repo.list();return {rejected,identical:JSON.stringify(after)===JSON.stringify(snapshot)};},[record('rollback-a'),record('rollback-b','深蹲')]);expect(result).toEqual({rejected:true,identical:true});
});


test('M37: optional RPE and note remain editable, real handle drag exposes delete, save/backup/reload preserve RPE',async({page})=>{
 await enter(page);await mockParse(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次45kg8次');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByLabel('本组RPE',{exact:true}).first().fill('7.5');await page.getByLabel('本组备注',{exact:true}).first().fill('本组稳定');await expect(page.locator('.minimal-set-more')).toHaveCount(0);
 for(const width of [390,320]){await page.setViewportSize({width,height:844});await expect(page.getByLabel('本组RPE',{exact:true}).first()).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}

 await page.setViewportSize({width:390,height:844});await page.locator('.record-sets').scrollIntoViewIfNeeded();const box=(await page.getByRole('button',{name:'左滑显示第2组删除按钮',exact:true}).boundingBox())!;await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x-80,box.y+box.height/2,{steps:8});await page.mouse.up();await expect(page.getByRole('button',{name:'删除第2组',exact:true})).toBeVisible();await page.getByRole('button',{name:'删除第2组',exact:true}).click();await expect(page.getByLabel('重量',{exact:true})).toHaveCount(1);await page.getByRole('button',{name:'保存训练',exact:true}).click();await page.getByText('训练已保存在本机',{exact:true}).waitFor();const rows=await read(page);expect(rows[0]!.sets[0]!.rpe).toBe(7.5);expect(rows[0]!.sets[0]!.notes).toBe('本组稳定');const backup=await page.evaluate(async()=>{return window.storageTest.repo().exportBackup();});expect((backup.stores.sets![0] as {record:WorkoutRecord['sets'][number]}).record.rpe).toBe(7.5);await page.goto('/');await page.getByRole('button',{name:'统计',exact:true}).click();await page.getByRole('button',{name:/卧推.*展开/}).click();await page.locator('.stats-session>summary').click();await expect(page.getByText('RPE 7.5',{exact:true})).toBeVisible();await page.getByRole('button',{name:'修改这次训练',exact:true}).click();await expect(page.getByLabel('本组RPE',{exact:true})).toHaveValue('7.5');
});

test('M40: invalid RPE remains editable; clearing RPE allows save without invented value',async({page})=>{
 await enter(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByRole('button',{name:'手动填写',exact:true}).click();await page.getByLabel('动作名称',{exact:true}).fill('RPE可选样例');await page.getByLabel('重量',{exact:true}).fill('20');await page.getByLabel('次数',{exact:true}).fill('8');await page.getByLabel('本组RPE',{exact:true}).fill('11');await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByRole('alert')).toContainText('RPE应为0–10');await expect(page.getByLabel('本组RPE',{exact:true})).toHaveValue('11');await page.getByLabel('本组RPE',{exact:true}).fill('');await page.getByRole('button',{name:'保存训练',exact:true}).click();await page.getByText('训练已保存在本机',{exact:true}).waitFor();const rows=await read(page);expect(rows[0]!.sets[0]!.rpe).toBeNull();
});

test('M42: collapsed actions track swipe before release; expanded actions cannot reveal or activate deletion',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await enter(page,[record('swipe-only-collapsed')]);await page.getByRole('button',{name:'统计',exact:true}).click();
 const surface=page.getByLabel('卧推，左滑显示删除动作',{exact:true}),del=page.getByRole('button',{name:'删除动作卧推',exact:true});
 const box=(await surface.boundingBox())!;await page.mouse.move(box.x+box.width-20,box.y+25);await page.mouse.down();await page.mouse.move(box.x+box.width-65,box.y+25,{steps:4});await page.clock.runFor(20);
 await expect(del).toBeVisible();expect(await surface.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41)).toBeLessThan(-25);
 // Once locked horizontally, diagonal jitter still updates the offset.
 await page.mouse.move(box.x+box.width-85,box.y+100,{steps:3});await page.clock.runFor(20);expect(await surface.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41)).toBeLessThan(-45);await page.mouse.up();await expect(del).toBeVisible();
 await page.getByRole('button',{name:/卧推.*展开/}).click();await expect(del).toBeHidden();await expect(page.locator('.swipe-delete').first()).toBeDisabled();
 const expanded=page.getByLabel('卧推，已展开',{exact:true});await expect(expanded).toHaveAttribute('tabindex','-1');await page.clock.runFor(220);expect(await expanded.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41)).toBe(0);
 const area=(await expanded.boundingBox())!;await page.mouse.move(area.x+area.width-20,area.y+25);await page.mouse.down();await page.mouse.move(area.x+30,area.y+25,{steps:8});await page.mouse.up();await expect(del).toBeHidden();await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:/卧推.*收起/}).click();await expect(del).toBeHidden();await surface.focus();await page.keyboard.press('ArrowLeft');await expect(del).toBeVisible();await page.keyboard.press('Escape');await expect(del).toBeHidden();expect(errors).toEqual([]);
});

test('M43: local debug view shows attempts, exports and clears diagnostics without touching training',async({page})=>{
 let enabled=true,days=7,cleared=false;const id='synthetic-debug-id';const summary={id,created:1795651200,path:'/api/v1/workout-sheet',httpStatus:422,durationMs:123,attemptCount:2,errorCount:1,truncated:false,requestId:'synthetic'};
 await page.route('**/api/v1/debug/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const settings=()=>({enabled,retentionDays:days,maxRecords:100,maxBytes:20971520});
  if(path.endsWith('/settings')){const p=route.request().postDataJSON();enabled=p.enabled;days=p.retentionDays;return route.fulfill({json:settings()});}
  if(path.endsWith('/clear')){cleared=true;return route.fulfill({json:{ok:true}});}
  if(path.endsWith('/export'))return route.fulfill({json:{format:'musclering-ai-debug-v1',records:[summary]}});
  if(path.endsWith('/records'))return route.fulfill({json:{settings:settings(),records:cleared?[]:[summary]}});
  return route.fulfill({json:{...summary,promptVersion:'parse-v5-hybrid',candidateTable:{entries:[{rawName:'卧推',sets:[{position:1}]}]},aiReview:{corrections:[{field:'sets',reason:'合成纠正依据'}]},request:{text:'合成卧推记录'},attempts:[1,2].map(number=>({number,request:{instructions:number===1?'synthetic initial prompt':'synthetic retry prompt',input:'合成卧推记录',model:'synthetic'},rawResponse:number===1?'invalid synthetic reply':'synthetic retry reply',httpStatus:200,usage:{input_tokens:10}})),errors:[{code:'schema_fields',details:[{field:'exercises.0.sets.0.reps',rule:'int_type'}]}]}});
 });
 await enter(page,[record('debug-keeps-training')]);await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByText('AI 调试记录 · 本机',{exact:true}).click();await page.getByRole('button',{name:/训练单整理与修改.*详情/}).click();await expect(page.getByLabel('程序候选表',{exact:true})).toHaveValue(/卧推/);await expect(page.getByLabel('AI核对与纠正',{exact:true})).toHaveValue(/合成纠正依据/);await expect(page.getByLabel('第1次完整指令',{exact:true})).toHaveValue('synthetic initial prompt');await expect(page.getByLabel('第2次完整指令',{exact:true})).toHaveValue('synthetic retry prompt');await expect(page.getByLabel('错误与校验详情',{exact:true})).toHaveValue(/exercises.0.sets.0.reps/);
 const single=page.waitForEvent('download');await page.getByRole('button',{name:'导出本条',exact:true}).click();expect((await single).suggestedFilename()).toContain(id);
 const all=page.waitForEvent('download');await page.getByRole('button',{name:'导出调试记录',exact:true}).click();expect((await all).suggestedFilename()).toBe('MuscleRing-AI-debug.json');
 await page.getByLabel('记录AI调试信息',{exact:true}).uncheck();await expect(page.getByLabel('记录AI调试信息',{exact:true})).not.toBeChecked();expect(enabled).toBe(false);await page.getByLabel('调试记录保留时间',{exact:true}).selectOption('1');await expect(page.getByLabel('调试记录保留时间',{exact:true})).toHaveValue('1');expect(days).toBe(1);
 await page.getByRole('button',{name:'清空调试记录',exact:true}).click();expect(cleared).toBe(false);await page.getByRole('button',{name:'取消清空',exact:true}).click();expect(cleared).toBe(false);await page.getByRole('button',{name:'清空调试记录',exact:true}).click();await page.getByRole('button',{name:'确认清空调试记录',exact:true}).click();await expect(page.getByText('暂无调试记录。发起一次训练识别或建议后刷新。',{exact:true})).toBeVisible();expect(await read(page)).toHaveLength(1);
});

test('M44: frontend validation failure reports a fixed code linked to the backend debug ID',async({page})=>{
 let reported:unknown=null;
 await enter(page);await page.route('**/api/v1/debug/records/synthetic-link/client-error',route=>{reported=route.request().postDataJSON();return route.fulfill({json:{ok:true}});});
 await page.route('**/api/v1/workout-sheet',route=>{const p=route.request().postDataJSON();return sheetReply(route,{requestId:p.requestId,status:'review_needed',exercises:[{rawName:'原文不存在的动作',exerciseId:null,regionIds:[],sets:[]}],unresolved:[],warnings:[]},p.text,{'X-MuscleRing-Debug-ID':'synthetic-link'});});
 await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.getByRole('alert')).toContainText('AI动作无法核对');await expect.poll(()=>reported).toEqual({code:'exercise_source'});await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('卧推40kg10次');
});


test('M45: four-set starting weight stays four editable rows; unknown values survive save',async({page})=>{
 await enter(page);await page.route('**/api/v1/workout-sheet',route=>{const p=route.request().postDataJSON();return sheetReply(route,{requestId:p.requestId,status:'clarification_needed',promptVersion:'parse-v5-hybrid',exercises:[{rawName:'飞鸟',exerciseId:null,regionIds:['chest'],sets:Array.from({length:4},(_,i)=>({position:i+1,kind:'unknown',status:'completed',load:{value:i===0?10:null,unit:i===0?'kg':null,basis:'unknown',implementCount:null},reps:null,sourceText:p.text}))}],unresolved:['次数未提供，后续重量未知'],warnings:[]},p.text);});
 await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('飞鸟4组10kg开始');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.locator('.minimal-set')).toHaveCount(4);await expect(page.getByLabel('重量',{exact:true}).nth(0)).toHaveValue('10');for(let i=1;i<4;i++)await expect(page.getByLabel('重量',{exact:true}).nth(i)).toHaveValue('');for(let i=0;i<4;i++){await expect(page.getByLabel('次数',{exact:true}).nth(i)).toHaveValue('');}
 await page.getByLabel('保存训练',{exact:true}).click();
 await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();
 const rows=await read(page);
 expect(rows).toHaveLength(1);
 expect(rows[0]!.sets.map(s=>[s.load.value,s.reps])).toEqual([[10,null],[null,null],[null,null],[null,null]]);
});

test('M46: exercise name edits directly, region control stays beside it and mapping persists',async({page})=>{
 await enter(page);await mockParse(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次45kg8次');await page.getByRole('button',{name:'发送',exact:true}).click();
 const name=page.getByLabel('动作名称',{exact:true});
 await expect(name).toHaveValue('卧推');
 await name.fill('杠铃卧推');
 await page.getByLabel('动作选项',{exact:true}).click();
 await page.getByRole('button',{name:'腹直肌',exact:true}).click();
 await page.getByRole('button',{name:'完成',exact:true}).click();
 await page.getByLabel('保存训练',{exact:true}).click();
 await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();
 const rows=await read(page);
 expect(rows[0]!.exercises[0]!.rawName).toBe('杠铃卧推');
 expect(rows[0]!.exercises[0]!.regionMapping?.source).toBe('user_confirmed');
 expect(rows[0]!.sets.map(s=>[s.load.value,s.reps])).toEqual([[40,10],[45,8]]);
});

async function fakeSpeech(page:Page){
 await page.addInitScript(`class FakeRecognition {
  constructor(){window.__speech=this;window.__speechStarts=(window.__speechStarts||0);this.onresult=null;this.onerror=null;this.onend=null;}
  start(){window.__speechStarts++;}
  stop(){this.onend?.();}
  abort(){window.__speechAborted=true;}
  emit(text,final=true,index=0){const rows=[];rows[index]={0:{transcript:text},isFinal:final};this.onresult?.({resultIndex:index,results:rows});}
 }
 window.SpeechRecognition=FakeRecognition;`);
}

test('M47: voice appends final text once, remains editable, and only submits on explicit parse',async({page})=>{
 await fakeSpeech(page);await enter(page);await mockParse(page);let calls=0;page.on('request',r=>{if(r.url().endsWith('/api/v1/workout-sheet'))calls++;});
 await page.getByRole('button',{name:'记录训练',exact:true}).click();const input=page.getByLabel('训练描述',{exact:true});await input.fill('之前输入的文字');await page.getByRole('button',{name:'语音输入',exact:true}).click();
 await expect(page.getByRole('button',{name:'发送',exact:true})).toBeDisabled();await page.evaluate(`window.__speech.emit('卧推四十公斤',false)`);await expect(input).toHaveValue('之前输入的文字');await expect(page.locator('.speech-status')).toContainText('听到');
 await expect(input).toBeDisabled();await page.evaluate(`window.__speech.emit('卧推40公斤10次',true)`);await page.evaluate(`window.__speech.emit('卧推40公斤10次',true)`);await expect(input).toHaveValue('之前输入的文字\n卧推40公斤10次');expect(calls).toBe(0);
 await page.getByRole('button',{name:'结束说话',exact:true}).click();await expect(page.getByRole('button',{name:'语音输入',exact:true})).toHaveAttribute('aria-pressed','false');await expect(page.locator('.speech-status')).toContainText('请核对');
 await expect(input).toBeEditable();await input.fill('手动修改的原文\n卧推40公斤10次');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.locator('.minimal-set')).toHaveCount(2);expect(calls).toBe(1);
});

test('M48: unsupported speech and denied permission keep original input and allow retry',async({page})=>{
 await fakeSpeech(page);await enter(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('原文保留');await page.getByRole('button',{name:'语音输入',exact:true}).click();
 await page.evaluate(`window.__speech.onerror({error:'not-allowed'})`);await expect(page.locator('.speech-status')).toContainText('权限');await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('原文保留');
 await page.getByRole('button',{name:'语音输入',exact:true}).click();expect(await page.evaluate('window.__speechStarts')).toBe(2);await page.getByRole('button',{name:'结束说话',exact:true}).click();
 await page.evaluate('window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined');await page.getByRole('button',{name:'语音输入',exact:true}).click();await expect(page.locator('.speech-status')).toContainText('输入法麦克风');await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('原文保留');
});

test('M49: leaving input aborts recognition; late speech cannot change another page or create a draft',async({page})=>{
 await fakeSpeech(page);await enter(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByRole('button',{name:'语音输入',exact:true}).click();await page.evaluate('window.__lateSpeech=window.__speech.onresult');await page.getByRole('button',{name:'‹ 返回',exact:true}).click();expect(await page.evaluate('window.__speechAborted')).toBe(true);
 await page.evaluate(`window.__lateSpeech({resultIndex:0,results:[{0:{transcript:'迟到的文字'},isFinal:true}]})`);await expect(page.getByRole('button',{name:'继续记录',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'记录训练',exact:true}).click();await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('');
});

test('M50: voice overflow does not silently truncate existing text',async({page})=>{
 await fakeSpeech(page);await enter(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();const input=page.getByLabel('训练描述',{exact:true});await input.fill('字'.repeat(7999));await page.getByRole('button',{name:'语音输入',exact:true}).click();await page.evaluate(`window.__speech.emit('新增内容',true)`);await expect(page.locator('.speech-status')).toContainText('空间不足');await expect(input).toHaveValue('字'.repeat(7999));
});

test('M51: insecure LAN speech gives a fallback without starting the microphone',async({page})=>{
 await fakeSpeech(page);await page.addInitScript("Object.defineProperty(window,'isSecureContext',{value:false,configurable:true})");await enter(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByRole('button',{name:'语音输入',exact:true}).click();await expect(page.locator('.speech-status')).toContainText('HTTPS');expect(await page.evaluate('window.__speechStarts||0')).toBe(0);
});

test('M52: stopping waits for final recognition; finishing locks parse and timeout retains existing input',async({page})=>{
 await fakeSpeech(page);await enter(page);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('已有文字');await page.getByRole('button',{name:'语音输入',exact:true}).click();await page.evaluate('window.__speech.stop=()=>{}');await page.getByRole('button',{name:'结束说话',exact:true}).click();await expect(page.getByRole('button',{name:'正在转写…',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'发送',exact:true})).toBeDisabled();await page.clock.runFor(8100);await expect(page.locator('.speech-status')).toContainText('已收到的文字保留');await expect(page.getByLabel('训练描述',{exact:true})).toHaveValue('已有文字');
 for(const width of [390,320]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await page.setViewportSize({width:390,height:844});
});

async function cloudDebugMock(page:Page,invalid=false){
 await page.route('**/api/v1/health',r=>r.fulfill({json:{aiConfigured:true,setupAllowed:false,debugMode:'browser'}}));
 await page.route('**/api/v1/workout-sheet',route=>{
  const request=route.request().postDataJSON();const captures=route.request().headers()['x-musclering-browser-debug']==='1';
  const id='c'.repeat(32);const output={requestId:request.requestId,status:'review_needed',exercises:[{rawName:'卧推',exerciseId:null,regionIds:['chest'],sets:[{position:1,kind:'unknown',status:'completed',load:{value:40,unit:'kg',basis:'unknown',implementCount:null},reps:invalid?0:10,sourceText:request.text}]}],warnings:[],unresolved:[]};
  const debugTrace={id,created:Date.now()/1000,path:'/api/v1/workout-sheet',request,attempts:[{number:1,request:{instructions:'synthetic cloud prompt',input:JSON.stringify({rawText:request.text}),model:'synthetic'},rawResponse:'synthetic raw provider reply',httpStatus:200}],errors:[],httpStatus:200,durationMs:5,truncated:false,result:output};
  return sheetReply(route,{...output,...(captures?{debugTrace}:{})},request.text,captures?{'X-MuscleRing-Debug-ID':id}:{});
 });
}

test('M53: cloud debug persists own trace across reload, exports and clears without touching workouts',async({page,browser})=>{
 await enter(page,[record('kept')]);await cloudDebugMock(page);let sharedCalls=0;await page.route('**/api/v1/debug/**',route=>{sharedCalls++;return route.fulfill({status:404,json:{detail:'未开放'}});});
 await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.locator('.minimal-set')).toHaveCount(1);
 await page.reload();await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByText('AI 调试记录 · 当前浏览器',{exact:true}).click();await page.getByRole('button',{name:/训练单整理与修改.*详情/}).click();await expect(page.getByLabel('第1次完整指令',{exact:true})).toHaveValue('synthetic cloud prompt');await expect(page.getByLabel('第1次发送输入',{exact:true})).toHaveValue(/卧推40kg10次/);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出本条',exact:true}).click();const file=await(await download).path();const fs=await import('node:fs/promises');const exported=JSON.parse(await fs.readFile(file!,'utf8'));expect(exported.request.text).toBe('卧推40kg10次');
 const other=await browser.newContext({baseURL:new URL(page.url()).origin});const otherPage=await other.newPage();await enter(otherPage);await cloudDebugMock(otherPage);await otherPage.getByRole('button',{name:'设置',exact:true}).click();await otherPage.getByText('AI 调试记录 · 当前浏览器',{exact:true}).click();await expect(otherPage.getByRole('button',{name:/训练单整理与修改.*详情/})).toHaveCount(0);await other.close();
 await page.getByRole('button',{name:'清空调试记录',exact:true}).click();await page.getByRole('button',{name:'确认清空调试记录',exact:true}).click();await expect(page.getByRole('button',{name:/训练单整理与修改.*详情/})).toHaveCount(0);expect(sharedCalls).toBe(0);expect(await read(page)).toHaveLength(1);
});

test('M54: cloud debug pause suppresses traces, retention prunes old entries, and frontend errors remain local',async({page})=>{
 await enter(page);await cloudDebugMock(page,true);await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.getByRole('alert')).toBeVisible();
 await page.getByRole('button',{name:'‹ 返回',exact:true}).click();await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByText('AI 调试记录 · 当前浏览器',{exact:true}).click();await expect(page.getByRole('button',{name:/前端校验失败/})).toBeVisible();await page.getByRole('button',{name:/前端校验失败/}).click();await expect(page.getByLabel('错误与校验详情',{exact:true})).toHaveValue(/record_validation/);
 await page.getByLabel('记录AI调试信息',{exact:true}).uncheck();await expect(page.getByLabel('记录AI调试信息',{exact:true})).not.toBeChecked();let capture:string|undefined='not sent';page.on('request',r=>{if(r.url().endsWith('/api/v1/workout-sheet'))capture=r.headers()['x-musclering-browser-debug'];});await page.evaluate(async()=>{const modulePath='/frontend/src/app/ai-fetch.ts';const {aiFetch}:typeof import('../../src/app/ai-fetch.ts')=await import(modulePath);await aiFetch('/api/v1/workout-sheet',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:'paused',text:'卧推40kg10次'})});});expect(capture).toBeUndefined();
 const result=await page.evaluate(async()=>{const modulePath='/frontend/src/app/browser-debug.ts';const {browserDebugRequest,saveBrowserDebug}:typeof import('../../src/app/browser-debug.ts')=await import(modulePath);await browserDebugRequest('settings',{enabled:true,retentionDays:7});await saveBrowserDebug({id:'d'.repeat(32),created:Date.now()/1000-2*86400,path:'/api/v1/workout-sheet',request:{text:'old'},attempts:[],errors:[],httpStatus:200,durationMs:1,truncated:false});await browserDebugRequest('settings',{enabled:true,retentionDays:1});return await browserDebugRequest('export') as {records:{id:string}[]};});expect(result.records.map(r=>r.id)).not.toContain('d'.repeat(32));
});

test('M55: interrupted cloud calls retain connection diagnostics without claiming a provider response',async({page})=>{
 await enter(page);await cloudDebugMock(page);await page.route('**/api/v1/workout-sheet',route=>route.abort('failed'));await page.getByRole('button',{name:'记录训练',exact:true}).click();await page.getByLabel('训练描述',{exact:true}).fill('卧推40kg10次');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.getByRole('alert')).toBeVisible();await page.getByRole('button',{name:'‹ 返回',exact:true}).click();await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByText('AI 调试记录 · 当前浏览器',{exact:true}).click();await page.getByRole('button',{name:/训练单整理与修改.*详情/}).click();await expect(page.getByLabel('错误与校验详情',{exact:true})).toHaveValue(/未收到完整云端诊断/);await expect(page.getByLabel('第1次完整指令',{exact:true})).toHaveCount(0);
});

test('M56: browser debug storage bounds records and rejects malformed traces without touching training',async({page})=>{
 await enter(page,[record('safe-training')]);
 const count=await page.evaluate(async()=>{const path='/frontend/src/app/browser-debug.ts';const {saveBrowserDebug,browserDebugRequest}:typeof import('../../src/app/browser-debug.ts')=await import(path);
  for(let i=0;i<102;i++)await saveBrowserDebug({id:i.toString(16).padStart(32,'0'),created:Date.now()/1000-200+i,path:'/api/v1/workout-sheet',request:{text:'synthetic'},attempts:[],errors:[],httpStatus:200,durationMs:1,truncated:false});
  let malformedRejected=false;try{await saveBrowserDebug({id:'bad'});}catch{malformedRejected=true;}
  const value=await browserDebugRequest('export') as {records:{id:string}[]};return {count:value.records.length,oldest:value.records.some(r=>r.id==='0'.repeat(32)),malformedRejected};
 });expect(count).toEqual({count:100,oldest:false,malformedRejected:true});expect(await read(page)).toHaveLength(1);
});
