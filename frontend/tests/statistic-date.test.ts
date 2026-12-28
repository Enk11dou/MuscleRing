import {test} from 'node:test';
import assert from 'node:assert/strict';
import {statisticDate} from '../src/app/statistic-date.ts';
test('calendar labels follow selected week start across year and month boundaries',()=>{
 assert.equal(statisticDate('2026-11-25','2026-11-25',1),'11月25日 · 周三');
 assert.equal(statisticDate('2026-11-18','2026-11-25',1),'11月18日 · 上周三');
 assert.equal(statisticDate('2025-12-31','2026-01-05',1),'2025年12月31日 · 上周三');
 assert.equal(statisticDate('2026-11-22','2026-11-25',1),'11月22日 · 上周日');
 assert.equal(statisticDate('2026-11-22','2026-11-25',0),'11月22日 · 周日');
 assert.equal(statisticDate('2026-11-08','2026-11-25',1),'11月8日 · 周日');
});
