export type ExistingLinkState='linked'|'unlinked'|'unavailable';
export function readExistingLinkState(options:{accountId:string;getSession:()=>Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>;readService:(token:string,signal:AbortSignal)=>Promise<Response>;signal:AbortSignal}):Promise<ExistingLinkState>;
export function connectAnotherSubscription(search:string):boolean;
export function existingLinkDestination(state:ExistingLinkState,search?:string):string;
