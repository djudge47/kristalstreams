import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {paidChoiceBuildMode,applyPaidChoiceBuildFlags,checkPaidChoiceBuildCatalog} from './ks-paid-choice-build-gate.mjs';
import {paidChoiceUiActive} from '../../_shared/ks-paid-choice-ui.js';
const approved=JSON.parse(await readFile(new URL('../config/ks-paid-choice-approved-bouquets.json',import.meta.url),'utf8'));
const env=()=>({VERCEL_ENV:'production',VITE_KS_PUBLIC_CATALOG_UI:'1',KS_LIVE_RUNTIME_ENABLED:'true',KS_LIVE_PAYMENTS_ENABLED:'false',KS_PAID_CHOICE_ENABLED:'true',KS_PAID_CHOICE_CHECKOUT_ENABLED:'true',KS_PAID_CHOICE_PROVIDER_VERIFIED:'true',KS_PAID_CHOICE_APPROVED_BOUQUETS:JSON.stringify(approved)});
const proof={phase:'automatic',approved,databaseVerified:true,catalogVerified:true};
const browser=e=>paidChoiceUiActive({...e,MODE:'production',PROD:true});
const flagsSource=await readFile(new URL('../../src/lib/liveCheckoutFlags.ts',import.meta.url),'utf8');
test('default production/preview preserves legacy and strips user-supplied release markers',()=>{
 for(const VERCEL_ENV of ['production','preview']){
  const e={VERCEL_ENV,VITE_KS_PAID_CHOICE_UI:'1',VITE_KS_PAID_CHOICE_RELEASE_UI:'1',VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED:'1'};
  assert.equal(paidChoiceBuildMode(e,'locked',approved),'legacy');
  applyPaidChoiceBuildFlags(e,'legacy',{phase:'locked',approved});
  assert.equal(e.VITE_KS_PAID_CHOICE_UI,'0');assert.equal(e.VITE_KS_PAID_CHOICE_RELEASE_UI,'0');assert.equal(e.VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED,'0');
 }
 assert.throws(()=>paidChoiceBuildMode({KS_PAID_CHOICE_CHECKOUT_ENABLED:'true'},'locked',approved),/requires mixed compatibility/);
});
test('mixed release requires automatic phase, actual named policy, explicit admission and no preview flag',()=>{
 for(const [patch,phase] of [[{VERCEL_ENV:'preview'},'automatic'],[{},'receipt'],[{VITE_KS_LIVE_PILOT_UI:'1'},'automatic'],[{VITE_KS_CHECKOUT_SCREEN_REVIEW:'1'},'automatic'],[{KS_PAID_CHOICE_CHECKOUT_ENABLED:undefined},'automatic'],[{KS_PAID_CHOICE_PROVIDER_VERIFIED:'false'},'automatic'],[{KS_PAID_CHOICE_APPROVED_BOUQUETS:JSON.stringify({'USA Channels':60,'Movies English':1,'Series English':63})},'automatic'],[{KS_PAID_CHOICE_APPROVED_BOUQUETS:JSON.stringify({'USA Channels':1,'Movies English':13,'Series English':63})},'automatic']]){
  const e={...env(),...patch,VITE_KS_PAID_CHOICE_RELEASE_UI:'1'};
  assert.throws(()=>paidChoiceBuildMode(e,phase,approved));assert.equal(e.VITE_KS_PAID_CHOICE_RELEASE_UI,'0');
 }
});
test('admission flags are derived only after both independent proofs and cannot be reused when policy changes',()=>{
 const e=env();assert.equal(paidChoiceBuildMode(e,'automatic',approved),'admission');assert(!browser(e));
 for(const patch of [{databaseVerified:false},{catalogVerified:false}]){
  assert.throws(()=>applyPaidChoiceBuildFlags(e,'admission',{...proof,...patch}),/release proof missing/);assert(!browser(e));
 }
 applyPaidChoiceBuildFlags(e,'admission',proof);assert(browser(e));
 e.KS_PAID_CHOICE_APPROVED_BOUQUETS=JSON.stringify({'USA Channels':60,'Movies English':1,'Series English':63});
 assert.throws(()=>applyPaidChoiceBuildFlags(e,'admission',proof));assert(!browser(e));
});
test('completion-only mode disables new checkout without disabling the existing catalog/payment status flag',()=>{
 const e={...env(),KS_PAID_CHOICE_CHECKOUT_ENABLED:'false'};assert.equal(paidChoiceBuildMode(e,'automatic',approved),'completion');
 applyPaidChoiceBuildFlags(e,'completion',proof);assert.equal(e.VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED,'1');assert(!browser(e));assert.equal(e.VITE_KS_PUBLIC_CATALOG_UI,'1');
 const src=flagsSource;
 assert(src.includes("paymentStatusUiEnabled=livePilotUiEnabled||publicCatalogUiEnabled"));
});
test('all twenty actual catalog mappings must carry all three named defaults, optional adult ID not selected',()=>{
 const packages=Array.from({length:20},()=>({bouquetIds:[1,13,60,63,200]}));
 assert.equal(checkPaidChoiceBuildCatalog(env(),packages),true);
 assert.throws(()=>checkPaidChoiceBuildCatalog(env(),packages.slice(1)),/catalog incomplete/);
 packages[19]={bouquetIds:[1,13,63]};assert.throws(()=>checkPaidChoiceBuildCatalog(env(),packages),/bouquets_unavailable/);
});
