// Customer-access release: all checkout operations intentionally unavailable.
export const checkoutIntentEnabled=false;
export const checkoutIntentLive=false;
export async function callRecoveryCheckout(_body:Record<string,unknown>):Promise<any>{throw Error('Online payments are temporarily unavailable. Contact support. If you already paid, do not pay again.');}
export async function createCheckoutSession(_plan:string,_price:number,_interval:string,_connections:number,_purchaseKind?:unknown,..._args:unknown[]):Promise<void>{throw Error('Online payments are temporarily unavailable. Contact support.');}
export async function restoreSessionAfterStripe():Promise<boolean>{return false;}
