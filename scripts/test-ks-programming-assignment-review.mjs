import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewNewSubscriptionProgramming as review, bindNewSubscriptionProgramming as bind} from '../_server/ks-programming-assignment-review.js';
const row={id:1,revision:1,updated_at:'2026-12-22T00:00:00Z',selected:['USA Channels','Movies English','Series English'],additional:[]};
const input={row,allowedIds:[1,60,63,13],operation:'new_subscription'};
test('saved defaults resolve to exact provider IDs',()=>assert.deepEqual(review(input),{revision:1,bouquetIds:[1,60,63],mode:'review-only',providerWrites:false,databaseWrites:false,creditsSpent:0}));
test('saved subset is respected',()=>assert.deepEqual(review({...input,row:{...row,selected:['USA Channels']}}).bouquetIds,[1]));
test('renewals and existing customers blocked',()=>{for(const operation of ['renewal','existing_customer'])assert.throws(()=>review({...input,operation}));});
test('ineligible package blocked',()=>assert.throws(()=>review({...input,allowedIds:[1,60]})));
test('adult and unapproved groups blocked',()=>{for(const name of ['Adults','Canada','Unknown'])assert.throws(()=>review({...input,row:{...row,selected:[name],additional:[name]}}));});
test('empty selection and malformed package blocked',()=>{assert.throws(()=>review({...input,row:{...row,selected:[]}}));for(const allowedIds of [[],[1,1],['1'],null])assert.throws(()=>review({...input,allowedIds}));});

test('binding changes with revision, package or selection',()=>{
 const args={row,operation:'new_subscription',provider:{id:'12',fingerprint:'a'.repeat(64),bouquetIds:[1,60,63,13]}};
 const first=bind(args);
 assert.equal(first.fingerprint,bind(args).fingerprint);
 for(const changed of [{...args,row:{...row,revision:2}},{...args,row:{...row,selected:['USA Channels']}},{...args,provider:{...args.provider,id:'13'}},{...args,provider:{...args.provider,fingerprint:'b'.repeat(64)}}])assert.notEqual(first.fingerprint,bind(changed).fingerprint);
 assert.deepEqual(first.bouquetIds,[1,60,63]);
 assert.equal(first.providerWrites,false);
});
