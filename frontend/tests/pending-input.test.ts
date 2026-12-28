import test from 'node:test';
import assert from 'node:assert/strict';
import {blankForm,defaultPreferences} from '../src/app/model.ts';
import {validateBackup} from '../src/data/workout-repository.ts';

function backup(pendingText?:unknown){
  const row={id:'active',token:'draft-token',value:blankForm(defaultPreferences()),
    ...(pendingText===undefined?{}:{pendingText})};
  return {format:'musclering-backup',schemaVersion:4,databaseVersion:2,exportedAt:new Date().toISOString(),
    stores:{sessions:[],sessionExercises:[],sets:[],drafts:[],settings:[],metadata:[{key:'schema',version:2}],formDrafts:[row]}};
}
test('未发送文字独立于训练原文，备份校验保留换行和空格',()=>{
  const input=backup('  卧推\n下一组  ');
  assert.deepEqual(validateBackup(input).stores.formDrafts,input.stores.formDrafts);
  assert.equal(input.stores.formDrafts[0]!.value.rawText,'');
});
test('旧草稿仍可用，拒绝无效或超长待处理文字',()=>{
  assert.doesNotThrow(()=>validateBackup(backup()));
  assert.throws(()=>validateBackup(backup(123)),/待处理输入/);
  assert.throws(()=>validateBackup(backup('字'.repeat(8001))),/待处理输入/);
});
