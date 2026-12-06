import {livePilotUiEnabled} from '../../_shared/ks-pilot-ui.js';
// Public checkout remains locked; pilot is a separate fixed-order route.
export const checkoutUiEnabled=false;
export const checkoutReviewEnabled=import.meta.env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1';

export const paymentStatusUiEnabled=livePilotUiEnabled;
export const pilotCheckoutUiEnabled=livePilotUiEnabled;
