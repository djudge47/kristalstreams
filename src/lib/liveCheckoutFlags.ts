import {livePilotUiEnabled} from '../../_shared/ks-pilot-ui.js';
// Public checkout is enabled only by the validated automatic release build, never a receipt-only build.
export const checkoutUiEnabled=livePilotUiEnabled&&import.meta.env.VITE_KS_LIVE_CATALOG_UI==='1';
export const checkoutReviewEnabled=import.meta.env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1';

export const paymentStatusUiEnabled=livePilotUiEnabled;
export const pilotCheckoutUiEnabled=livePilotUiEnabled;
