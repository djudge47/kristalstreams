import test from 'node:test';
import assert from 'node:assert/strict';
import {rehearseBouquetUpdate} from '../_server/ks-bouquet-update-rehearsal.js';
const before={id:'123',username:'fixture',password:'fixture-only',resellerId:'456',packageId:'789',expiresAt:'2027-01-01T00:00:00Z',connections:2,enabled:true,adminEnabled:true,trial:false,notes:'fixture',restrictions:[],bouquetIds:[1,3,60,63]};
const args={before,after:{...before,bouquetIds:[1,60,63]},allowed:[1,3,13,60,63],selected:[1,60,63],creditsBefore:10,creditsAfter:10};
test('successful fixture-only replacement',()=>assert.equal(rehearseBouquetUpdate(args).verified,true));
for(const field of ['id','username','password','resellerId','packageId','expiresAt','connections','enabled','adminEnabled','trial','notes','restrictions']){
 test('reject changed '+field,()=>assert.throws(()=>rehearseBouquetUpdate({...args,after:{...args.after,[field]:null}})));
 test('reject missing '+field,()=>{const after={...args.after};delete after[field];assert.throws(()=>rehearseBouquetUpdate({...args,after}));});
}
test('reject credit change',()=>assert.throws(()=>rehearseBouquetUpdate({...args,creditsAfter:9})));
test('reject unexpected programming',()=>assert.throws(()=>rehearseBouquetUpdate({...args,after:{...before}})));
test('reject empty selection',()=>assert.throws(()=>rehearseBouquetUpdate({...args,selected:[]})));
test('reject ineligible selection',()=>assert.throws(()=>rehearseBouquetUpdate({...args,selected:[999]})));
