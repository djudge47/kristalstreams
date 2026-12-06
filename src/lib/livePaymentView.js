export const livePaymentMessages=Object.freeze({
 payment_unconfirmed:['Payment not confirmed','Stripe has not confirmed a settled payment. Do not start another payment if you already submitted one.'],
 receipt_pending:['Payment verified — recording pending','Payment was verified with Stripe. Your order receipt is not yet recorded. Do not pay again.'],
 awaiting_activation:['Payment recorded — setup pending','Your payment is recorded. Streaming setup is not yet complete. Do not pay again.'],
 requires_review:['Order needs review','Contact support to review your order. Do not pay again.'],
 setup_complete:['Streaming setup confirmed','Your recorded streaming service is ready. Sign in to your dashboard for your service details. This is not a live playback check.']
});
export function livePaymentView(value,reference){
 if(value?.reference!==reference||!Object.hasOwn(livePaymentMessages,value.state)||Object.keys(value).sort().join(',')!=='reference,state')throw Error('Payment status unavailable. Do not pay again.');
 const [title,message]=livePaymentMessages[value.state];return {title,message};
}
