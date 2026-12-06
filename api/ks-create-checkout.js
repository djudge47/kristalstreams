// Registration rehearsal only: no access to Stripe, Supabase or request body.
export default async function handler(_req,res){res.setHeader('Cache-Control','no-store');return res.status(503).json({code:'checkout_locked'});}
