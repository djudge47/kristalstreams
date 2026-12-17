export type ServiceOrderKind='renew-service'|'upgrade-trial';
export const RENEW_SERVICE_PATH:string;
export const UPGRADE_TRIAL_PATH:string;
export function serviceOrderKind(search?:string):ServiceOrderKind|null;
export function serviceOrderPath(kind:ServiceOrderKind):string;
export function serviceOrderTitle(kind:ServiceOrderKind):string;
export function serviceOrderTicket(kind:ServiceOrderKind,username:string,months:number,connections:number):{subject:string;description:string;category:'Billing';priority:'normal'}|null;
