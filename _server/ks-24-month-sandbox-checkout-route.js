import { previewTwentyFourMonthCheckout } from '../_shared/ks-24-month-checkout.js';

const adminEmail = 'djudge47@gmail.com';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function createTwentyFourMonthSandboxCheckout({ createClient, createStripe, env = process.env }) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const reply = (status, body) => res.status(status).json(body);
    if (env.VERCEL_ENV !== 'preview') return reply(404, { error: 'Sandbox checkout is available in Preview only.' });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return reply(405, { error: 'Method not allowed.' });
    }

    const origin = /^kristalstreams-[a-z0-9-]+\.vercel\.app$/.test(env.VERCEL_URL || '')
      ? `https://${env.VERCEL_URL}` : null;
    if (!origin || req.headers?.origin !== origin) return reply(403, { error: 'Open the sandbox checkout from this preview.' });
    const token = typeof req.headers.authorization === 'string' && req.headers.authorization.length <= 8192
      && /^Bearer ([^\s]+)$/i.exec(req.headers.authorization)?.[1];
    if (!token) return reply(401, { error: 'Please sign in to your admin account.' });

    const { connections, requestId } = req.body ?? {};
    if (Object.keys(req.body ?? {}).length !== 2 || !Number.isInteger(connections) || connections < 1 || connections > 5
      || typeof requestId !== 'string' || !uuid.test(requestId)) {
      return reply(400, { error: 'Choose a valid connection count and retry.' });
    }
    const key = env.KS_24_MONTH_STRIPE_SANDBOX_KEY?.trim();

    let user;
    try {
      const auth = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await auth.auth.getUser(token);
      user = data?.user;
      if (error || !user?.id) return reply(401, { error: 'Please sign in again.' });
      if (!uuid.test(user.id) || user.is_anonymous || !user.email_confirmed_at || user.email?.toLowerCase() !== adminEmail) {
        return reply(403, { error: 'Sandbox checkout is restricted to the administrator.' });
      }
    } catch {
      return reply(503, { error: 'Admin sign-in verification is unavailable.' });
    }
    if (!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key || '')) {
      return reply(503, { error: 'This preview needs a Stripe sandbox key before it can open test checkout.' });
    }

    try {
      const stripe = createStripe(key);
      const preview = previewTwentyFourMonthCheckout(connections);
      const returnUrl = `${origin}/admin/setup`;
      const session = await stripe.checkout.sessions.create({
        ...preview,
        client_reference_id: user.id,
        metadata: { ...preview.metadata, user_id: user.id, purpose: 'ks_24_month_sandbox_review' },
        success_url: returnUrl,
        cancel_url: returnUrl,
        integration_identifier: 'ks24review-gknshtaf',
      }, { idempotencyKey: `ks24-sandbox-${user.id}-${connections}-${requestId}` });
      const url = new URL(session.url);
      if (session.livemode !== false || !/^cs_test_[A-Za-z0-9]+$/.test(session.id || '')
        || session.mode !== 'payment' || session.status !== 'open' || session.payment_status !== 'unpaid'
        || session.currency !== 'usd' || session.amount_total !== preview.line_items[0].price_data.unit_amount
        || session.total_details?.amount_tax !== 0 || url.origin !== 'https://checkout.stripe.com'
        || !url.pathname.endsWith(`/${session.id}`)) throw new Error('invalid_sandbox_session');
      return reply(200, { url: url.href, sandbox: true });
    } catch {
      return reply(502, { error: 'Stripe sandbox checkout could not be opened. Retry this selection.' });
    }
  };
}
