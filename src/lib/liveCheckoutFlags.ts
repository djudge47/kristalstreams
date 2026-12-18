import {livePilotUiEnabled,publicCatalogUiEnabled} from '../../_shared/ks-pilot-ui.js';
// Locked by default; public and restricted pilot routes are mutually exclusive.
export const checkoutUiEnabled=publicCatalogUiEnabled;
export const checkoutReviewEnabled=import.meta.env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1';

export const paymentStatusUiEnabled=livePilotUiEnabled||publicCatalogUiEnabled;
export const pilotCheckoutUiEnabled=livePilotUiEnabled;


// Rehearsal builds only: the production UI cannot expose an unregistered API.
export const paidChoiceCheckoutUiEnabled=checkoutUiEnabled&&import.meta.env.MODE==='ks-paid-choice-rehearsal'&&import.meta.env.VITE_KS_PAID_CHOICE_UI==='1';
