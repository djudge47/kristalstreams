import {livePilotUiEnabled,publicCatalogUiEnabled} from '../../_shared/ks-pilot-ui.js';
import {paidChoiceUiActive} from '../../_shared/ks-paid-choice-ui.js';
// Locked by default; the original public and pilot routes stay production-only.
export const checkoutUiEnabled=publicCatalogUiEnabled;
// The rehearsal can navigate to review and use only the separate fixture API.
export const paidChoiceCheckoutUiEnabled=paidChoiceUiActive(import.meta.env);
export const checkoutReviewEnabled=import.meta.env.VITE_KS_CHECKOUT_SCREEN_REVIEW==='1'||paidChoiceCheckoutUiEnabled;
export const paymentStatusUiEnabled=livePilotUiEnabled||publicCatalogUiEnabled;
export const pilotCheckoutUiEnabled=livePilotUiEnabled;
