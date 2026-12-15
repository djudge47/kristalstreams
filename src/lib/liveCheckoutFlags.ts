import {livePilotUiEnabled,publicCatalogUiEnabled} from '../../_shared/ks-pilot-ui.js';
// Locked by default; public and restricted pilot routes are mutually exclusive.
export const checkoutUiEnabled=publicCatalogUiEnabled;
export const checkoutReviewEnabled=import.meta.env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1';

export const paymentStatusUiEnabled=livePilotUiEnabled||publicCatalogUiEnabled;
export const pilotCheckoutUiEnabled=livePilotUiEnabled;
