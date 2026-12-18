// An explicit isolated build can exercise the review screen, without enabling
// any legacy production checkout toggle or public API registration.
export function paidChoiceUiActive(env={}){
 return env.PROD===true&&env.MODE==='ks-paid-choice-rehearsal'&&env.VITE_KS_PAID_CHOICE_UI==='1'&&env.VITE_KS_PUBLIC_CATALOG_UI==='1'&&env.VITE_KS_LIVE_PILOT_UI!=='1';
}
