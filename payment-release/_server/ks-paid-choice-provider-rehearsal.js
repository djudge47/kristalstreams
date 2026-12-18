// No network URL, API key, proxy or real fetch implementation. The injected
// transport must be a fixture. The real paid form builder and response parser
// are exercised with the selected login and a synthetic provider response.
import {buildPaidChoiceCreationForm} from '../../_server/ks-paid-create-form.js';
import {readLineJson} from '../../_server/ks-roomba-account-reader.js';
import {normalizeProviderLine} from '../../_server/ks-roomba-line-snapshot.js';
import {validPaidChoiceActivationLogin} from '../../_shared/ks-paid-choice-login.js';

export function createPaidChoiceProviderRehearsal({env={},mode,transport,account}={}){
 if(env.KS_PAID_CHOICE_REHEARSAL!=='fixture-only'||env.KS_PAID_CHOICE_ENABLED==='true'||!['custom','generated'].includes(mode)||typeof transport!=='function'||typeof account!=='function')throw Error('paid_choice_provider_locked');
 let attempted=false;
 async function verified(response,login,id){
  if(!response?.ok)throw Error('paid_choice_provider_uncertain');
  // Existing parser's opt-in compatibility setting accepts the same
  // conservative custom policy for trial. The paid fixture validates mode
  // beforehand, and applies exactly the same case-sensitive password check.
  const line=normalizeProviderLine(await readLineJson(response,{expectedLinePassword:login.password,allowCustomTrialPassword:mode==='custom'}));
  if(line.username!==login.username||(id!==undefined&&line.id!==id))throw Error('paid_choice_provider_uncertain');
  return {...line,passwordVerified:true};
 }
 return {account,async create(r,login){
  if(attempted||!validPaidChoiceActivationLogin(login,mode))throw Error('paid_choice_provider_locked');
  const form=buildPaidChoiceCreationForm({id:r.packageId,duration:{unit:'months',count:r.packageMonths},maxConnections:r.connections,bouquetIds:r.bouquetIds},login,mode);
  attempted=true;
  try{return await verified(await transport({action:'create_line',method:'POST',body:form}),login);}catch{
   // STATUS_EXISTS_USERNAME, timeout, malformed/mismatched success and other
   // unknown outcomes all stop. Provider did not guarantee zero credit loss,
   // so never retry, adopt an existing line, or generate a replacement here.
   throw Error('paid_choice_provider_uncertain');
  }
 },async line(id,login){
  if(!/^[1-9]\d{0,14}$/.test(id||'')||!validPaidChoiceActivationLogin(login,mode))throw Error('paid_choice_provider_locked');
  try{return await verified(await transport({action:'get_line',method:'GET',id}),login,id);}catch{throw Error('paid_choice_provider_uncertain');}
 }};
}
