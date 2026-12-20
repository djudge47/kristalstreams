// Customer-access release: all checkout operations intentionally unavailable.
export const checkoutIntentEnabled=false;
export const checkoutIntentLive=false;
type RecoveryReceipt={tier:string;connections:number;duration_days:number;amount_cents:number;currency:string;recorded_at:string;test_mode:boolean};
type RecoveryCheckoutResult={accountId?:string;receipts?:RecoveryReceipt[];test_mode?:boolean;payment_recorded?:boolean;provider_activated?:boolean;activated?:boolean;receipt_reference?:string};
export async function callRecoveryCheckout(body:Record<string,unknown>):Promise<RecoveryCheckoutResult>{void body;throw Error('Online payments are temporarily unavailable. Contact support. If you already paid, do not pay again.');}
export async function createCheckoutSession(plan:string,price:number,interval:string,connections:number,purchaseKind?:unknown,...args:unknown[]):Promise<void>{void [plan,price,interval,connections,purchaseKind,args];throw Error('Online payments are temporarily unavailable. Contact support.');}
export async function restoreSessionAfterStripe():Promise<boolean>{return false;}
