import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { connectionCounts, planPresentation, selectedConnection, type PricingTier } from '../../lib/pricingPresentation';

const included = [
  'Live TV and EPG Guide', 'Movies and Series', 'HD and 4K where available', 'Compatible device setup guides',
  'PPV and Sports Events', 'Customer support',
];

export default function TierPlan({tier}: {tier: PricingTier}) {
  const plan = planPresentation(tier);
  const Icon = plan.icon;
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const count = selectedConnection(params.get('connections'), location.state?.connections);
  const price = plan.devices.find(device => device.count === count)!.price;
  const checkoutState = { plan: tier, interval: plan.interval, price, connections: count };
  return (
    <div className="ks-pricing-section min-h-screen px-4 pb-16 pt-8 text-white sm:px-6 sm:pt-12">
      <div className="mx-auto max-w-4xl">
        <Link to="/pricing" className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-gray-300 hover:text-white"><ArrowLeft size={18} aria-hidden="true"/>Back to Pricing</Link>
        <article data-tier={tier} className="ks-plan-card ks-plan-detail overflow-hidden rounded-3xl">
          <div className="ks-plan-head p-6 sm:p-9">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <span className="ks-plan-emblem inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-xl"><Icon size={28} aria-hidden="true"/></span>
                <div><h1 className="ks-plan-name text-3xl font-bold sm:text-4xl">{plan.name} Plan</h1><p className="mt-1 text-sm font-semibold text-gray-200">{plan.duration} · {plan.description}</p></div>
              </div>
              {plan.badge && <span className="ks-plan-badge rounded-full px-3 py-1 text-xs font-semibold">{plan.badge}</span>}
            </div>
            <div className="mt-7 flex flex-wrap items-end gap-x-3 gap-y-1">
              <span className="ks-plan-amount text-5xl font-bold tabular-nums sm:text-6xl" aria-live="polite">${price}</span>
              <span className="pb-1 text-base text-gray-300">USD / {plan.duration.toLowerCase()}</span>
            </div>
            <p className="mt-2 text-sm text-gray-300">Total for {count} connection{count === 1 ? '' : 's'} for the full term.</p>
          </div>
          <div className="grid gap-8 p-6 sm:p-9 md:grid-cols-[1fr_1fr]">
            <section aria-labelledby="select-connection-count">
              <h2 id="select-connection-count" className="mb-3 text-lg font-semibold">Choose your connections</h2>
              <div className="space-y-2">
                {connectionCounts.map(n => (
                  <button key={n} type="button" aria-pressed={n === count} onClick={() => setParams({connections:String(n)},{replace:true})}
                    className="ks-plan-option flex min-h-12 w-full items-center justify-between gap-2 rounded-lg px-4 py-2 text-left font-medium">
                    <span className="text-white">{n} Connection{n===1?'':'s'}</span>
                    <span className="ks-plan-amount font-bold tabular-nums">${plan.devices.find(d=>d.count===n)!.price}</span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-xs text-gray-400">Each connection supports one simultaneous stream.</p>
            </section>
            <section aria-labelledby="tier-included" className="flex flex-col">
              <h2 id="tier-included" className="mb-4 text-lg font-semibold">What's included</h2>
              <ul className="space-y-3">
                {included.map(item => <li key={item} className="flex items-center gap-2.5 text-sm text-gray-200"><Check size={18} className="ks-plan-accent shrink-0" aria-hidden="true"/>{item}</li>)}
              </ul>
              <Link to="/checkout" state={checkoutState} className="ks-plan-cta mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-center font-bold">Review {plan.name} Plan <ArrowRight size={18} aria-hidden="true"/></Link>
              <Link to="/pricing" className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg border border-white/15 text-sm font-semibold text-gray-200 hover:border-white/40">Compare All Plans</Link>
            </section>
          </div>
        </article>
      </div>
    </div>
  );
}
