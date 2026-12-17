import { ArrowRight, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { planPresentation, pricingThemes } from '../lib/pricingPresentation';

import {RENEW_SERVICE_PATH,UPGRADE_TRIAL_PATH} from '../../_shared/ks-service-order-request.js';

const features = [
  '21,000+ Channels',
  'Movies & Series',
  '4K / HD Streaming',
  'Activation & device setup',
  '24/7 Support',
];

export default function PricingPlans() {
  return (
    <section className="ks-pricing-section w-full px-4 py-16 text-white sm:px-6 sm:py-20" aria-labelledby="pricing-heading">
      <div className="mx-auto max-w-7xl">
        <div className="mx-auto mb-10 max-w-3xl text-center sm:mb-14">
          <h2 id="pricing-heading" className="text-3xl font-bold tracking-tight sm:text-5xl">Choose your streaming plan</h2>
          <p className="mt-3 text-base text-gray-300 sm:text-lg">One premium lineup. Choose your term and number of devices.</p>
        </div>
        <div className="grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-4">
          {pricingThemes.map(({tier}) => {
            const plan = planPresentation(tier);
            const Icon = plan.icon;
            const detailLink = (count: number) => ({
              to: `/pricing/${tier}?connections=${count}`,
              state: { tier, months: plan.months, connections: count, duration: plan.duration },
            });
            return (
              <article key={tier} data-tier={tier} className="ks-plan-card flex min-w-0 flex-col rounded-2xl">
                <div className="ks-plan-head px-5 pt-6 pb-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="ks-plan-emblem inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"><Icon size={23} aria-hidden="true" /></span>
                    {plan.badge && <span className="ks-plan-badge rounded-full px-2.5 py-1 text-[11px] font-semibold">{plan.badge}</span>}
                  </div>
                  <h3 className="ks-plan-name mt-4 text-3xl font-bold tracking-tight">{plan.name}</h3>
                  <p className="mt-1 text-sm font-semibold text-white">{plan.duration}{plan.maxSavings > 0 && <span className="ks-plan-accent ml-2 text-xs">· Save up to {plan.maxSavings}%</span>}</p>
                  <p className="mt-3 min-h-10 text-sm leading-5 text-gray-300">{plan.description}</p>
                </div>
                <div className="px-5 pt-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-300">Device pricing</p>
                  <div className="space-y-2">
                    {plan.devices.map(device => (
                      <Link key={device.count} {...detailLink(device.count)}
                        className="ks-plan-option flex min-h-12 w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium">
                        <span className="whitespace-nowrap text-gray-100">{device.count} Connection{device.count > 1 ? 's' : ''}</span>
                        <span className="ks-plan-amount whitespace-nowrap text-lg font-semibold tabular-nums">${device.price}</span>
                      </Link>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-gray-400">Total for the full term · USD</p>
                </div>
                <div className="flex flex-1 flex-col px-5 pb-5 pt-5">
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-300">Included</p>
                  <ul className="mb-5 space-y-2.5">
                    {features.map(feature => (
                      <li key={feature} className="flex items-center gap-2.5 text-sm leading-5 text-gray-100">
                        <Check className="ks-plan-accent shrink-0" size={16} aria-hidden="true" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                  <Link {...detailLink(1)} className="ks-plan-cta mt-auto inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-center text-sm font-bold">
                    View Plan <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
        <div className="mt-8 rounded-xl border border-amber-400/25 bg-black/60 p-5 text-center"><h3 className="font-semibold text-white">Already have Kristal Streams?</h3><p className="mt-2 text-sm text-gray-300">Request a renewal or trial upgrade to keep your existing login. Support reviews eligibility before payment.</p><div className="mt-4 flex flex-wrap justify-center gap-3"><Link to={RENEW_SERVICE_PATH} className="inline-flex min-h-12 items-center rounded-xl border border-amber-400/50 px-4 text-sm font-semibold text-amber-300">Request service renewal</Link><Link to={UPGRADE_TRIAL_PATH} className="inline-flex min-h-12 items-center rounded-xl border border-amber-400/50 px-4 text-sm font-semibold text-amber-300">Request trial upgrade</Link></div></div>
        <p className="mt-6 text-center text-xs text-gray-400">Savings compared with paying monthly for the same number of streaming connections.</p>
      </div>
    </section>
  );
}
