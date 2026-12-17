// Shared, browser-safe validation. No network, persisted credentials or logging.
// Provider support confirmed custom usernames, minimum length 8, case-sensitive.
// Conservative compatibility policy for TV clients; do not change existing logins.
export const generatedStreamingUsername = value => typeof value === 'string' && /^kst_[a-f0-9]{24}$/.test(value);
export const generatedStreamingPassword = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const validCustomStreamingUsername = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_]{7,31}$/.test(value) && !/^kst_/i.test(value);
export const validCustomStreamingPassword = (value,username) => typeof value === 'string' && /^[A-Za-z0-9]{12,64}$/.test(value) && /[A-Za-z]/.test(value) && /[0-9]/.test(value) && value.toLowerCase()!==String(username).toLowerCase();
// The APK's User field is a local display label, not an XUI account identifier.
// Keep it distinct from the verified website profile and provider username.
export function normalizeStreamingDisplayName(value){
 if(typeof value!=='string'||value.length>80||/\p{C}/u.test(value))return null;
 const name=value.normalize('NFC').trim();
 return /^[\p{L}\p{M}\p{N} ._'’-]{1,40}$/u.test(name)&&/[\p{L}\p{N}]/u.test(name)?name:null;
}
export function parseStreamingCredentialChoice(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return {ok:false,reason:'choice_required'};
 const keys=Object.keys(input).sort().join(',');
 if(!['custom','generated'].includes(input.mode))return {ok:false,reason:'choice_invalid'};
 const displayName=normalizeStreamingDisplayName(input.displayName);
 if(!displayName)return {ok:false,reason:'display_name_invalid'};
 if(input.mode==='generated'&&keys==='displayName,mode')return {ok:true,choice:{mode:'generated',displayName}};
 if(input.mode!=='custom'||keys!=='displayName,mode,password,username')return {ok:false,reason:'choice_invalid'};
 if(!validCustomStreamingUsername(input.username))return {ok:false,reason:'username_invalid'};
 if(!validCustomStreamingPassword(input.password,input.username))return {ok:false,reason:'password_invalid'};
 return {ok:true,choice:{mode:'custom',displayName,username:input.username,password:input.password}};
}
export function validStreamingLogin(login,{allowCustom=false}={}){
 if(!login||typeof login!=='object'||Array.isArray(login)||Object.keys(login).sort().join(',')!=='password,username')return false;
 return generatedStreamingUsername(login.username)&&generatedStreamingPassword(login.password)||allowCustom&&validCustomStreamingUsername(login.username)&&validCustomStreamingPassword(login.password,login.username);
}
export function validStreamingProfile(profile){
 if(!profile||typeof profile!=='object'||Array.isArray(profile)||Object.keys(profile).sort().join(',')!=='displayName,password,username')return false;
 return typeof profile.displayName==='string'&&normalizeStreamingDisplayName(profile.displayName)===profile.displayName&&validStreamingLogin({username:profile.username,password:profile.password},{allowCustom:true});
}
