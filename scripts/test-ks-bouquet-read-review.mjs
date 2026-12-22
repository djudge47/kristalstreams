import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildBouquetReadReview as review} from '../_server/ks-bouquet-read-review.js';
const fixture={customer:{external_id:123,username:'fixture_user'},resellerId:'456',checkedAt:'2026-12-22T00:00:00Z',line:{id:'123',username:'fixture_user',resellerId:'456',packageId:'2',expiresAt:'2027-01-22T00:00:00Z',connections:1,enabled:true,adminEnabled:true,trial:false,bouquetIds:[1,60,63],password:'fixture-secret'},packages:[{id:'2',name:'Fixture package',bouquets:[1,13,60,63]}]};
test('verified snapshot exposes only safe programming details',()=>{const r=review(fixture);assert.deepEqual(r.current,[1,60,63]);assert.deepEqual(r.allowed,[1,13,60,63]);assert.equal(r.providerWrites,false);assert.equal(r.databaseWrites,false);assert.equal(r.creditsSpent,0);assert.ok(!JSON.stringify(r).includes('fixture-secret'));});
test('reject identity mismatches and incomplete line',()=>{for(const patch of [{id:'999'},{username:'other'},{resellerId:'999'},{expiresAt:null},{connections:0},{enabled:null},{bouquetIds:[]}])assert.throws(()=>review({...fixture,line:{...fixture.line,...patch}}));});
test('reject absent, duplicate or incompatible packages',()=>{for(const packages of [[],[...fixture.packages,...fixture.packages],[{id:'2',bouquets:[1]}],[{id:'2',bouquets:null}]])assert.throws(()=>review({...fixture,packages}));});
