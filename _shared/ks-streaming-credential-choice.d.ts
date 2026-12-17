export type StreamingCredentialChoice = {mode:'generated'} | {mode:'custom';username:string;password:string};
export type StreamingChoiceResult = {ok:true;choice:StreamingCredentialChoice}|{ok:false;reason:'choice_required'|'choice_invalid'|'username_invalid'|'password_invalid'};
export function generatedStreamingUsername(value:unknown):boolean;
export function generatedStreamingPassword(value:unknown):boolean;
export function validCustomStreamingUsername(value:unknown):boolean;
export function validCustomStreamingPassword(value:unknown,username:unknown):boolean;
export function parseStreamingCredentialChoice(input:unknown):StreamingChoiceResult;
export function validStreamingLogin(login:unknown,options?:{allowCustom?:boolean}):boolean;
