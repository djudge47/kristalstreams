import test from 'node:test';
import assert from 'node:assert/strict';
import {PROGRAMMING_CATALOG,VERIFIED_DEFAULT_IDS,selectCatalogBouquet} from '../_shared/ks-programming-catalog.js';
import {approvedProgrammingDraft,exportProgrammingDraft} from '../_shared/ks-programming-draft.js';
test('snapshot retains source labels and counts, verified default IDs only',()=>{
 assert.equal(PROGRAMMING_CATALOG.length,110);
 assert.equal(new Set(PROGRAMMING_CATALOG.map(x=>x.name.toLowerCase())).size,110);
 assert.equal(PROGRAMMING_CATALOG.find(x=>x.name==='USA Channels').streams,8002);
 assert.equal(PROGRAMMING_CATALOG.find(x=>x.name==='Movies English').movies,55730);
 assert.equal(PROGRAMMING_CATALOG.find(x=>x.name==='Series English').series,13723);
 assert.equal(PROGRAMMING_CATALOG.find(x=>x.name==='Indian movies').movies,3322);
 assert.equal(new Set(PROGRAMMING_CATALOG.map(x=>x.providerId)).size,110);
 assert.ok(PROGRAMMING_CATALOG.every(x=>Number.isSafeInteger(x.providerId)&&x.providerId>0));
 assert.equal(PROGRAMMING_CATALOG.find(x=>x.name==='Adults').providerId,13);
 assert.deepEqual(VERIFIED_DEFAULT_IDS,{'USA Channels':1,'Movies English':60,'Series English':63});
});
test('select or deselect an available group without changing provider state',()=>{
 let draft=approvedProgrammingDraft(); draft=selectCatalogBouquet(draft,'Canada',true);
 assert.ok(draft.selected.includes('Canada')); assert.deepEqual(draft.additional,['Canada']);
 draft=selectCatalogBouquet(draft,'Canada',false);assert.ok(!draft.selected.includes('Canada'));
 assert.equal(exportProgrammingDraft(draft).providerWritesEnabled,false);
 assert.throws(()=>selectCatalogBouquet(draft,'Missing provider group',true));
 assert.deepEqual(approvedProgrammingDraft().selected,['USA Channels','Movies English','Series English']);
});
