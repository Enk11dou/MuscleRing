import test from 'node:test';
import assert from 'node:assert/strict';
import {validDebugRecord} from '../src/app/browser-debug.ts';
test('cloud agent trace is accepted by browser diagnostic store',()=>{
 const trace={id:'a'.repeat(32),created:Date.now()/1000,path:'/api/v1/workout-agent',request:{},attempts:[],errors:[],httpStatus:200,durationMs:10,truncated:false};
 assert.equal(validDebugRecord(trace),true);
 assert.equal(validDebugRecord({...trace,path:'/admin/secrets'}),false);
});
