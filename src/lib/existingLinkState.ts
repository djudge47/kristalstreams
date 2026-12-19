import {supabase,readRecoveryCrmService} from './supabase';
import {readExistingLinkState} from '../../_shared/ks-existing-link-state.js';

export function checkExistingLink(accountId:string,signal:AbortSignal) {
  return readExistingLinkState({accountId,signal,getSession:()=>supabase.auth.getSession(),
    readService:(token,requestSignal)=>readRecoveryCrmService(token,new URLSearchParams(),requestSignal)});
}
