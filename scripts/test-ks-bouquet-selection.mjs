import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewBouquetSelection as review} from '../_shared/ks-bouquet-selection.js';
const fixture={current:[1,60,63],allowed:[1,13,60,63],selected:[1,60,63,13]};
test('valid selection preserves original and reports changes',()=>{
 const r=review(fixture);assert.deepEqual(r.original,[1,60,63]);assert.deepEqual(r.added,[13]);assert.equal(r.providerWrites,false);assert.equal(r.creditsSpent,0);
});
test('reject empty, duplicate, invalid and out-of-package selections',()=>{
 for(const selected of [[],[1,1],[0],[999],['1']]) assert.throws(()=>review({...fixture,selected}));
});
test('order does not cause a false change',()=>assert.equal(review({...fixture,selected:[63,1,60]}).changed,false));
test('reject unverifiable original selection',()=>assert.throws(()=>review({...fixture,current:[999]})));
