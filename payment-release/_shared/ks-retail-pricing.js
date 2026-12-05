export const retailPlans = Object.freeze({
  bronze: Object.freeze({ months: 1, aliases: Object.freeze(['bronze', 'basic']), interval: 'monthly', days: 30, prices: Object.freeze([2000, 3500, 5000, 6500, 8000]) }),
  silver: Object.freeze({ months: 3, aliases: Object.freeze(['silver', 'standard']), interval: '3 months', days: 90, prices: Object.freeze([4500, 7500, 11000, 14000, 17500]) }),
  gold: Object.freeze({ months: 6, aliases: Object.freeze(['gold', 'premium']), interval: '6 months', days: 180, prices: Object.freeze([6000, 10500, 15000, 19500, 24000]) }),
  platinum: Object.freeze({ months: 12, aliases: Object.freeze(['platinum', 'ultimate']), interval: 'yearly', days: 365, prices: Object.freeze([9500, 16500, 23500, 30500, 37500]) }),
});
