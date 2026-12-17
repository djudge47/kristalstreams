// A link request is a support ticket, never proof of service ownership.
export const EXISTING_SERVICE_LINK_PATH='/client/support/new?request=link-service';
export function isExistingServiceLinkRequest(search=''){
 const q=new URLSearchParams(search);
 return [...q.keys()].length===1&&q.get('request')==='link-service';
}
export function existingServiceLinkTicket(value){
 if(typeof value!=='string')return null;
 const username=value.trim();
 if(!/^[A-Za-z0-9_.@+-]{1,128}$/.test(username))return null;
 return {subject:'Link existing streaming service',description:'Existing streaming username: '+username+'\n\nPlease review my existing streaming service and link it to this verified website account after confirming ownership. This request is not proof of ownership. Do not change my streaming credentials, service term, or connection allowance.',category:'Account',priority:'normal'};
}
