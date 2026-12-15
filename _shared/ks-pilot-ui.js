// Build-time UI gate only. Server and database independently authorize every operation.
export function pilotUiActive(env={}){return env.PROD===true&&env.MODE==='production'&&env.VITE_KS_LIVE_PILOT_UI==='1'&&env.VITE_KS_PUBLIC_CATALOG_UI!=='1'&&env.VITE_KS_CHECKOUT_SCREEN_REVIEW!=='1';}
export const livePilotUiEnabled=pilotUiActive(import.meta.env);
export const pilotOrder=Object.freeze({plan:'bronze',connections:1,interval:'monthly',price:20});

// Independent public new-service UI gate. Never expose it in preview/review.
export function publicCatalogUiActive(env={}){return env.PROD===true&&env.MODE==='production'&&env.VITE_KS_PUBLIC_CATALOG_UI==='1'&&env.VITE_KS_LIVE_PILOT_UI!=='1'&&env.VITE_KS_CHECKOUT_SCREEN_REVIEW!=='1';}
export const publicCatalogUiEnabled=publicCatalogUiActive(import.meta.env);
