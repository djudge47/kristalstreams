import type { SupabaseClient } from '@supabase/supabase-js';
export async function notifySavedSupportEvent(client:SupabaseClient,actor:string,kind:'new_ticket'|'customer_reply'|'resolved',source:string,revision:string|null=null):Promise<boolean>{
 try{
  const {data,error}=await client.auth.getSession();
  if(error||data.session?.user.id!==actor||!data.session.access_token)return false;
  const {data:result,error:invokeError}=await client.functions.invoke('recovery-support-notifications',{body:{kind,source,revision},headers:{Authorization:'Bearer '+data.session.access_token},signal:AbortSignal.timeout(20000)});
  return !invokeError&&result?.state==='sent';
 }catch{return false;}
}
