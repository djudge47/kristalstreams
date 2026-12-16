import { retailPlans, getRetailPrice } from '../../_shared/ks-retail-pricing.js';
import { Shield, Award, Star, Crown } from 'lucide-react';

export type PricingTier = 'bronze' | 'silver' | 'gold' | 'platinum';
export const pricingThemes = [
  { tier: 'bronze', name: 'Bronze', icon: Shield, description: 'Flexible access, one month at a time.' },
  { tier: 'silver', name: 'Silver', icon: Award, description: 'Three months of streaming at a lower rate.' },
  { tier: 'gold', name: 'Gold', icon: Star, description: 'Six months of premium entertainment.', badge: 'Most Popular' },
  { tier: 'platinum', name: 'Platinum', icon: Crown, description: 'A full year of streaming at our best value.', badge: 'Best Value' },
] as const;
export const connectionCounts = [1,2,3,4,5] as const;
export function planPresentation(tier: PricingTier) {
  const theme = pricingThemes.find(item => item.tier === tier)!;
  const plan = retailPlans[tier];
  const months = plan.months;
  const duration = `${months} Month${months === 1 ? '' : 's'}`;
  // Show a conservative maximum whole-percent saving, derived from the actual
  // catalog (the same connection count at the Bronze monthly rate).
  const maxSavings = Math.floor(Math.max(...connectionCounts.map(n =>
    100 * (1 - plan.prices[n-1] / (retailPlans.bronze.prices[n-1] * months))
  )) + 1e-9);
  const devices = connectionCounts.map(count => ({ count, price: getRetailPrice(months, count)!.totalCents / 100 }));
  return { ...theme, months, interval: plan.interval, duration, maxSavings, devices, badge: 'badge' in theme ? theme.badge : undefined };
}
export function selectedConnection(value: unknown, fallback: unknown = 1): number {
  const valid = (input: unknown) => /^(?:[1-5])$/.test(String(input)) ? Number(input) : undefined;
  return valid(value) ?? valid(fallback) ?? 1;
}
