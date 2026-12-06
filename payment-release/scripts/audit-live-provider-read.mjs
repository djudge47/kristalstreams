// Run only in an explicitly staged, unpromoted production build.
// No provider create method, database writes or credentials printed.
import {createLiveProviderReadAdapter} from '../_server/ks-live-provider-read.js';
import {buildPaidPlanMapping} from '../../_server/ks-roomba-plan-mapping.js';
import {creditUnits} from '../../_server/ks-paid-approval.js';
import {generateStreamingLogin,sealStreamingLogin,openStreamingLogin} from '../_server/ks-live-login-envelope.js';
try{
 const e=process.env;
 if(e.VERCEL_ENV!=='production'||e.KS_LIVE_PROVIDER_READ_ENABLED!=='true'||e.KS_LIVE_PROVIDER_WRITE_ENABLED!=='false'||e.KS_LIVE_PAYMENTS_ENABLED!=='false'||e.KS_LIVE_LOGIN_ENCRYPTION_KEY===e.KS_LOGIN_ENCRYPTION_KEY||!e.KS_LIVE_LOGIN_KEY_ID||!e.KS_LIVE_LOGIN_ENCRYPTION_KEY)throw Error('audit_configuration_locked');
 const keys={KS_LOGIN_ENCRYPTION_KEY:e.KS_LIVE_LOGIN_ENCRYPTION_KEY,KS_LOGIN_KEY_ID:e.KS_LIVE_LOGIN_KEY_ID};
 const context={environment:'production',ownerId:'11111111-1111-4111-8111-111111111111',attemptId:'22222222-2222-4222-8222-222222222222',sessionId:'cs_live_EncryptionFixture'};
 const login=generateStreamingLogin(),box=sealStreamingLogin(login,context,keys),opened=openStreamingLogin(box,context,keys);
 if(opened.username!==login.username||opened.password!==login.password)throw Error('encryption_roundtrip_failed');
 const snapshot=await createLiveProviderReadAdapter({env:e}).snapshot();
 const mapping=buildPaidPlanMapping({schemaVersion:1,readOnly:true,checkedAt:new Date(snapshot.checkedAt).toISOString(),packages:snapshot.packages});
 if(mapping.entries.length!==20)throw Error('package_mapping_incomplete');
 console.log(JSON.stringify({status:'PASS',readOnly:true,authenticated:true,packageMappings:mapping.entries.length,availableCredits:Number(creditUnits(snapshot.account.credits))/1000000,encryptionVerified:true,providerWrites:0,creditSpend:0}));
}catch{console.error('STOPPED: production read-only provider audit did not pass. No provider write path exists in this audit.');process.exitCode=1;}
