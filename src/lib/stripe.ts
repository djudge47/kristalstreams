import {supabase} from './supabase';
export const checkoutIntentEnabled=import.meta.env.VITE_KS_NEW_SERVICE_SANDBOX==='1';
export const checkoutIntentLive=false;
export async function callRecoveryCheckout(body:Record<string,unknown>){
 const {data,error}=await supabase.auth.getSession();
 if(error||!data.session?.access_token)throw Error('Sign in to your website account first.');
 const result=await supabase.functions.invoke('recovery-package-checkout',{body,headers:{Authorization:'Bearer '+data.session.access_token},signal:AbortSignal.timeout(50000)});
 if(result.error||result.data?.ok!==true)throw Error('Checkout or receipt could not be confirmed. If you already paid, do not pay again. Check your Subscription page or contact support.');
 return result.data;
}
export async function createCheckoutSession(plan:string,price:number,interval:string,connections:number,purchaseKind?:unknown,..._args:unknown[]):Promise<void>{
 if(checkoutIntentEnabled&&purchaseKind!=='new_service')throw Error('Choose new streaming service for this isolated test.');
 const r=await callRecoveryCheckout({action:'create',plan,price,interval,connections,...(checkoutIntentEnabled?{purchaseKind}:{})});
 if(r.test_mode!==true||!/^cs_test_[A-Za-z0-9]+$/.test(r.reference||''))throw Error('Sandbox checkout could not be verified.');
 if(r.recorded===true){window.location.assign('/payment-success?session_id='+encodeURIComponent(r.reference));return;}
 const url=new URL(r.url);
 if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.port||url.username||url.password)throw Error('Invalid payment destination.');
 window.location.assign(url.href);
}
export async function restoreSessionAfterStripe():Promise<boolean>{return false;}
