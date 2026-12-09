// Offline checkout contract. This module does not create sessions, receipts or orders.
import { readFile } from 'node:fs/promises';
import { buildTwentyFourMonthReview } from '../_server/ks-roomba-plan-mapping.js';

function reviewTwentyFourMonthCheckout(selection, packageSummary) {
  const { connections, durationMonths, amountCents, currency } = selection ?? {};
  if (!Number.isInteger(connections) || connections < 1 || connections > 5
    || durationMonths !== 24 || currency !== 'usd') {
    throw new Error('Invalid 24-month checkout selection.');
  }

  const { entries } = buildTwentyFourMonthReview(packageSummary);
  const entry = entries[connections - 1];
  if (amountCents !== entry.customerPriceCents) {
    throw new Error('Checkout total does not match the approved 24-month price.');
  }

  return {
    status: 'checkout_review',
    checkoutEnabled: false,
    paidProvisioningEnabled: false,
    selection: { connections, durationMonths, amountCents, currency },
    providerPackage: entry.provider,
  };
}

const [catalogPath, connections, amountCents, ...extra] = process.argv.slice(2);
if (!catalogPath || !connections || !amountCents || extra.length) {
  throw new Error('Usage: node scripts/review-ks-24-month-checkout.mjs PACKAGE_SUMMARY.json CONNECTIONS TOTAL_CENTS');
}
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
const result = reviewTwentyFourMonthCheckout({
  connections: Number(connections), durationMonths: 24, amountCents: Number(amountCents), currency: 'usd',
}, catalog);
console.log(JSON.stringify({
  status: result.status,
  ...result.selection,
  providerPackageId: result.providerPackage.id,
  checkoutEnabled: result.checkoutEnabled,
  paidProvisioningEnabled: result.paidProvisioningEnabled,
}));
