import {validCustomStreamingUsername,validCustomStreamingPassword,parseStreamingCredentialChoice} from './ks-streaming-credential-choice.js';

// New paid selections only. Do not apply this policy to legacy saved logins.
export function validPaidChoiceActivationLogin(login,mode){
 if(!login||typeof login!=='object'||Array.isArray(login)||Object.keys(login).sort().join(',')!=='password,username')return false;
 if(mode==='generated')return typeof login.username==='string'&&/^ks_[a-f0-9]{24}$/.test(login.username)&&typeof login.password==='string'&&/^[A-Za-z0-9_-]{32}$/.test(login.password);
 if(mode==='custom')return validCustomStreamingUsername(login.username)&&!/^ks_/i.test(login.username)&&validCustomStreamingPassword(login.password,login.username);
 return false;
}

// Shared browser/server validation for new paid choices only.
export function parsePaidStreamingCredentialChoice(input){
 const result=parseStreamingCredentialChoice(input);
 if(result.ok&&result.choice.mode==='custom'&&/^ks_/i.test(result.choice.username))return {ok:false,reason:'username_invalid'};
 return result;
}
