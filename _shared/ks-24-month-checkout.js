export const twentyFourMonthPricesCents = Object.freeze([17000, 29500, 42500, 55000, 67500]);

export function previewTwentyFourMonthCheckout(connections) {
  if (!Number.isInteger(connections) || connections < 1 || connections > twentyFourMonthPricesCents.length) {
    throw new Error('Choose between one and five connections.');
  }
  return {
    mode: 'payment',
    automatic_tax: { enabled: false },
    adaptive_pricing: { enabled: false },
    metadata: { duration_months: '24', connections: String(connections) },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'usd',
        unit_amount: twentyFourMonthPricesCents[connections - 1],
        product_data: { name: `Kristal Streams · 24 months · ${connections} ${connections === 1 ? 'connection' : 'connections'}` },
      },
    }],
  };
}
