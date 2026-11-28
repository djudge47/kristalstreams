// One-shot read-only diagnostic. No writes to provider, Stripe or Supabase.
import { mkdir,writeFile } from 'node:fs/promises';
import { createPaidReadAdapter } from '../_server/ks-paid-provider-read.js';
import { buildPaidPlanMapping,validateMappedPackage } from '../_server/ks-roomba-plan-mapping.js';
import { creditUnits } from '../_server/ks-paid-approval.js';
const fail=stage=>{console.error('KS_PROVIDER_READ_BLOCKED '+stage);process.exitCode=1;};
let stage='preview_configuration';
try {
 if(process.env.VERCEL_ENV!=='preview')throw Error('wrong_environment');
 for(const key of ['ROOMBA_API_URL','ROOMBA_API_KEY','FIXIE_URL'])if(typeof process.env[key]!=='string'||!process.env[key])throw Error('missing_configuration');
 const provider=createPaidReadAdapter();
 stage='read_only_snapshot';
 const snap=await provider.snapshot();
 const balance=creditUnits(snap.account.credits);
 console.log('KS_PROVIDER_SNAPSHOT '+JSON.stringify({checkedAt:new Date(snap.checkedAt).toISOString(),balanceUnits:String(balance),packageCount:snap.packages.length,providerWrites:0}));
 stage='catalog_mapping';
 const mapped=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snap.checkedAt).toISOString(),packages:snap.packages});
 const selected=mapped.entries.find(e=>e.tier==='bronze'&&e.connections===1);
 const current=validateMappedPackage(selected,snap.packages.find(p=>p.id===selected.provider.id));
 const cost=creditUnits(current.credits);
 if(selected.customerPriceCents!==2000||selected.receiptDurationDays!==30||current.duration.count!==1||current.duration.unit!=='months'||current.maxConnections!==1||cost<=0n||Date.now()-snap.checkedAt>30000)throw Error('mapping_not_verified');
 console.log('KS_PROVIDER_READ_PASS '+JSON.stringify({checkedAt:new Date(snap.checkedAt).toISOString(),mappedPackages:mapped.entries.length,packageId:current.id,packageFingerprint:selected.provider.fingerprint,months:current.duration.count,connections:current.maxConnections,bouquetCount:current.bouquetIds.length,creditCostUnits:String(cost),balanceUnits:String(balance),projectedBalanceUnits:balance>=cost?String(balance-cost):null,sufficientBeforeReserve:balance>=cost,providerWrites:0,mayDispatch:false}));
 stage='static_output';
 await mkdir('dist',{recursive:true});await writeFile('dist/index.html','<!doctype html><title>Restricted diagnostic</title><p>Read-only diagnostic completed. No customer operations available.</p>');
}catch{fail(stage)}
