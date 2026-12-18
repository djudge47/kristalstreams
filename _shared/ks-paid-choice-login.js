import {validCustomStreamingUsername,validCustomStreamingPassword} from './ks-streaming-credential-choice.js';

// New paid selections only. Do not apply this policy to legacy saved logins.
export function validPaidChoiceActivationLogin(login,mode){
 if(!login||typeof login!=='object'||Array.isArray(login)||Object.keys(login).sort().join(',')!=='password,username')return false;
 if(mode==='generated')return typeof login.username==='string'&&/^ks_[a-f0-9]{24}$/.test(login.username)&&typeof login.password==='string'&&/^[A-Za-z0-9_-]{32}$/.test(login.password);
 if(mode==='custom')return validCustomStreamingUsername(login.username)&&!/^ks_/i.test(login.username)&&validCustomStreamingPassword(login.password,login.username);
 return false;
}
