// The production release wrapper derives the release marker only after the
// restricted database and provider catalog proofs. The server independently
// authorizes every checkout; browser variables do not confer authority.
export function paidChoiceUiActive(env={}){
 return env.PROD===true&&env.VITE_KS_PAID_CHOICE_UI==='1'&&env.VITE_KS_PUBLIC_CATALOG_UI==='1'&&env.VITE_KS_LIVE_PILOT_UI!=='1'&&env.VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED!=='1'&&(
  (env.MODE==='ks-paid-choice-rehearsal'&&env.VITE_KS_PAID_CHOICE_RELEASE_UI!=='1')||
  (env.MODE==='production'&&env.VITE_KS_PAID_CHOICE_RELEASE_UI==='1'&&env.VITE_KS_CHECKOUT_SCREEN_REVIEW!=='1'));
}
