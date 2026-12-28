import {test,expect} from '@playwright/test';
test.use({baseURL:process.env.MUSCLERING_PHONE_URL??'http://127.0.0.1:4173'});
test.skip(!process.env.MUSCLERING_PHONE_URL,'Requires an explicitly running LAN dev server');
test('LAN01: non-secure LAN can open record, save locally and reload without secure-only UUID',async({page})=>{
 await page.setViewportSize({width:390,height:844});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');await page.getByRole('button',{name:'跳过设置',exact:true}).click();
 await page.getByRole('button',{name:'记录训练',exact:true}).click();
 await expect(page.getByLabel('训练描述',{exact:true}),JSON.stringify(errors)).toBeVisible();
 await page.getByRole('button',{name:'手动填写',exact:true}).click();await page.getByLabel('动作名称',{exact:true}).fill('局域网合成检查');await page.getByLabel('重量',{exact:true}).fill('20');await page.getByLabel('次数',{exact:true}).fill('8');
 await page.getByRole('button',{name:'保存训练',exact:true}).click();await expect(page.getByText('训练已保存在本机',{exact:true})).toBeVisible();
 await page.reload();await page.locator('.home-week-summary').click();await expect(page.getByText('局域网合成检查',{exact:true})).toBeVisible();
 expect(errors).toEqual([]);
});
