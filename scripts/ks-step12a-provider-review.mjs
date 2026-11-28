import {reviewSavedProvider} from '../_server/ks-saved-provider-review.js';
try{const out=await reviewSavedProvider();console.log('KS_STEP12_PROVIDER_REVIEW '+JSON.stringify(out));}
catch{console.log('KS_STEP12_PROVIDER_REVIEW '+JSON.stringify({providerReviewReady:false,providerWrites:0,databaseWrites:0,mayDispatch:false,approvalIssued:false}));process.exitCode=1;}
