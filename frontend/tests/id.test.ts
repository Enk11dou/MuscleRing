import test from 'node:test';
import assert from 'node:assert/strict';
import {createId} from '../src/app/id.ts';
test('LAN UUID fallback uses random bytes with v4/variant bits and unique record IDs',()=>{
 const fallback={getRandomValues:globalThis.crypto.getRandomValues.bind(globalThis.crypto)};
 const ids=Array.from({length:1000},()=>createId(fallback));
 assert.equal(new Set(ids).size,1000);for(const id of ids)assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
test('native UUID path is retained and missing secure randomness fails explicitly',()=>{
 const native={getRandomValues:globalThis.crypto.getRandomValues.bind(globalThis.crypto),randomUUID:()=> 'native-id'};assert.equal(createId(native),'native-id');
 assert.throws(()=>createId({} as Pick<Crypto,'getRandomValues'>),/已有记录仍保留/);
});
