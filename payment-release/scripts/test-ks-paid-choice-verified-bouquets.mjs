// The actual inspected policy is nonsecret. Offline compilation only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assemblePaidChoiceActivation,assemblePaidChoiceActivationRollback} from '../native-validation/assemble-paid-choice-locked-release.mjs';
import {approvedPaidChoiceBouquets,selectPaidChoiceBouquets,assertPaidChoiceBouquets} from '../_server/ks-paid-choice-production-gates.js';
const bouquets=JSON.parse(await readFile(new URL('../config/ks-paid-choice-approved-bouquets.json',import.meta.url),'utf8'));
assert.deepEqual(bouquets,{'USA Channels':1,'Movies English':60,'Series English':63});
const env={KS_PAID_CHOICE_PROVIDER_VERIFIED:'true',KS_PAID_CHOICE_APPROVED_BOUQUETS:JSON.stringify(bouquets)};
assert.deepEqual(approvedPaidChoiceBouquets(env),[1,60,63]);
assert.deepEqual(selectPaidChoiceBouquets([200,63,60,1,5],env),[1,60,63]);
assert.throws(()=>selectPaidChoiceBouquets([1,60],env),/paid_choice_bouquets_unavailable/);
assert.throws(()=>assertPaidChoiceBouquets([1,60,63,200],env),/paid_choice_bouquets_mismatch/);
const install=await assemblePaidChoiceActivation({bouquets});
const deactivate=await assemblePaidChoiceActivationRollback({bouquets});
assert(install.includes('array[1,60,63]::integer[]'));
assert(install.includes(JSON.stringify(bouquets)));
assert(deactivate.includes(JSON.stringify(bouquets)));
for(const fn of [assemblePaidChoiceActivation,assemblePaidChoiceActivationRollback]){
 await assert.rejects(fn({bouquets:{'USA Channels':60,'Movies English':1,'Series English':63}}),/reviewed_production_bouquet_mapping_mismatch/);
 await assert.rejects(fn({bouquets:{'USA Channels':1,'Movies English':60}}),/verified_named_bouquet_mapping_required/);
}
console.log('PASS verified named production bouquet mapping; exact provider subset and compiler pin; mismatched or incomplete policy refused; no SQL execution');
