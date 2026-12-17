export const EXISTING_SERVICE_LINK_PATH:string;
export function isExistingServiceLinkRequest(search?:string):boolean;
export function existingServiceLinkTicket(value:unknown):{subject:string;description:string;category:'Account';priority:'normal'}|null;
