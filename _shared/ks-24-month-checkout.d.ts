export const twentyFourMonthPricesCents: readonly number[];
export function previewTwentyFourMonthCheckout(connections: number): {
  mode: 'payment';
  automatic_tax: { enabled: false };
  adaptive_pricing: { enabled: false };
  metadata: { duration_months: '24'; connections: string };
  line_items: [{
    quantity: 1;
    price_data: { currency: 'usd'; unit_amount: number; product_data: { name: string } };
  }];
};
