// Build-only observer: never changes the original request or response and never
// logs a URL, header, response body, balance, account identifier or caught error.
export function observeProviderPreflightFetch(fetchImpl,log=console.log){
 const emit=message=>{try{log(message);}catch{/* Diagnostics cannot change admission. */}};
 return async function observedFetch(url,options){
  const raw=url instanceof URL?url.searchParams.get('action'):null;
  const action=raw==='user_info'?'account':raw==='packages'?'packages':'other';
  try{
   const response=await fetchImpl(url,options);
   const status=Number.isInteger(response?.status)&&response.status>=100&&response.status<=599?response.status:'unknown';
   emit('Provider preflight '+action+' HTTP '+status);
   return response;
  }catch(error){emit('Provider preflight '+action+' transport failure');throw error;}
 };
}
