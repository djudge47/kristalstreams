import { getRetailPrice } from '../../_shared/ks-retail-pricing.js';
import { twentyFourMonthPricesCents } from '../../_shared/ks-24-month-checkout.js';
import { ArrowLeft, Award, Check } from "lucide-react";
import { Link, useMatch, useNavigate, useSearchParams } from "react-router-dom";

type DevicePrice = {
  count: number;
  price: number;
};

type Plan = {
  name: string;
  duration: string;
  badge?: string;
  description: string;
  devices: DevicePrice[];
};

const pricingOptions: Plan[] = [
  {
    name: "Bronze",
    duration: "1 Month",
    description: "Great for getting started",
    devices: [1, 2, 3, 4, 5].map(count => ({ count, price: getRetailPrice(1, count)!.totalCents / 100 })),
  },
  {
    name: "Silver",
    duration: "3 Months • 27.8% OFF",
    description: "More time, better value",
    devices: [1, 2, 3, 4, 5].map(count => ({ count, price: getRetailPrice(3, count)!.totalCents / 100 })),
  },
  {
    name: "Gold",
    duration: "6 Months • 50% OFF",
    badge: "Most Popular",
    description: "The best balance of value and savings",
    devices: [1, 2, 3, 4, 5].map(count => ({ count, price: getRetailPrice(6, count)!.totalCents / 100 })),
  },
  {
    name: "Platinum",
    duration: "12 Months • 61.1% OFF",
    badge: "Best Value",
    description: "Maximum savings for long-term access",
    devices: [1, 2, 3, 4, 5].map(count => ({ count, price: getRetailPrice(12, count)!.totalCents / 100 })),
  },
];

const features = [
  "21,000+ Channels",
  "Movies & Series",
  "4K / HD Streaming",
  "Fast Activation",
  "24/7 Support",
];

const twentyFourMonthPrices = twentyFourMonthPricesCents.map(cents => cents / 100);
const goldConnectionColor = { tile: 'border-yellow-500/50 bg-yellow-500/10 hover:border-yellow-500 hover:bg-yellow-500/20 focus-visible:outline-yellow-500', selected: 'border-yellow-500 bg-yellow-500 text-black', shell: 'border-yellow-500 shadow-yellow-500/20', header: 'border-yellow-500/30 from-yellow-500/30 via-yellow-500/15', badge: 'bg-yellow-500 text-black shadow-yellow-500/30', divider: 'border-yellow-500/30', check: 'text-yellow-500' };
const connectionColors = [
  { tile: 'border-amber-500/50 bg-amber-500/10 hover:border-amber-500 hover:bg-amber-500/20 focus-visible:outline-amber-500', selected: 'border-amber-500 bg-amber-500 text-black', shell: 'border-amber-500 shadow-amber-500/20', header: 'border-amber-500/30 from-amber-500/30 via-amber-500/15', badge: 'bg-amber-500 text-black shadow-amber-500/30', divider: 'border-amber-500/30', check: 'text-amber-500' },
  { tile: 'border-gray-400/50 bg-gray-400/10 hover:border-gray-400 hover:bg-gray-400/20 focus-visible:outline-gray-400', selected: 'border-gray-400 bg-gray-400 text-black', shell: 'border-gray-400 shadow-gray-400/20', header: 'border-gray-400/30 from-gray-400/30 via-gray-400/15', badge: 'bg-gray-400 text-black shadow-gray-400/30', divider: 'border-gray-400/30', check: 'text-gray-400' },
  goldConnectionColor,
  { tile: 'border-purple-400/50 bg-purple-400/10 hover:border-purple-400 hover:bg-purple-400/20 focus-visible:outline-purple-400', selected: 'border-purple-400 bg-purple-400 text-black', shell: 'border-purple-400 shadow-purple-400/20', header: 'border-purple-400/30 from-purple-400/30 via-purple-400/15', badge: 'bg-purple-400 text-black shadow-purple-400/30', divider: 'border-purple-400/30', check: 'text-purple-400' },
  { tile: 'border-indigo-400/50 bg-indigo-400/10 hover:border-indigo-400 hover:bg-indigo-400/20 focus-visible:outline-indigo-400', selected: 'border-indigo-400 bg-indigo-400 text-black', shell: 'border-indigo-400 shadow-indigo-400/20', header: 'border-indigo-400/30 from-indigo-400/30 via-indigo-400/15', badge: 'bg-indigo-400 text-black shadow-indigo-400/30', divider: 'border-indigo-400/30', check: 'text-indigo-400' },
];
const twentyFourMonthRoute = "/pricing/24-months";

export default function PricingPlans() {
  const navigate = useNavigate();
  const showingTwentyFourMonths = useMatch(twentyFourMonthRoute);
  const [params, setParams] = useSearchParams();
  const requestedConnections = params.get("connections") ?? "";
  const selectedConnections = /^[1-5]$/.test(requestedConnections) ? Number(requestedConnections) : 1;

  if (showingTwentyFourMonths) {
    const color = connectionColors[selectedConnections - 1];
    const connectionLabel = `${selectedConnections} ${selectedConnections === 1 ? 'Connection' : 'Connections'}`;

    return (
      <section className="min-h-screen bg-dark-300 px-4 py-12">
        <div className="mx-auto max-w-2xl">
          <Link to="/pricing" className="mb-8 inline-flex items-center text-gray-400 transition-colors hover:text-white">
            <ArrowLeft aria-hidden="true" className="mr-2 h-5 w-5" />
            Back to Pricing
          </Link>

          <div className={`overflow-hidden rounded-2xl border bg-dark-100 shadow-2xl ${color.shell}`}>
            <header className={`border-b bg-gradient-to-br to-dark-100 p-6 sm:p-8 ${color.header}`}>
              <div className="mb-4 flex items-center gap-4">
                <div className={`shrink-0 rounded-xl p-3 shadow-lg sm:p-4 ${color.badge}`}>
                  <Award aria-hidden="true" className="h-7 w-7" />
                </div>
                <div>
                  <h1 className="text-3xl font-bold text-white">24-Month Plan</h1>
                  <p className="text-gray-400">One upfront payment for the full term</p>
                </div>
              </div>

              <div className="mb-6 flex items-baseline gap-2" aria-live="polite">
                <span className="text-5xl font-bold text-white">${twentyFourMonthPrices[selectedConnections - 1]}</span>
                <span className="text-xl text-gray-400">/ 24 months</span>
              </div>

              <fieldset className="mb-4">
                <legend className="mb-2 text-sm font-medium text-gray-300">Number of Connections</legend>
                <div className="flex flex-wrap gap-2">
                  {twentyFourMonthPrices.map((price, index) => {
                    const count = index + 1;
                    return (
                      <button
                        key={price}
                        type="button"
                        aria-pressed={selectedConnections === count}
                        onClick={() => setParams({ connections: String(count) }, { replace: true })}
                        className={`rounded-lg border px-3 py-2 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-400 ${
                          selectedConnections === count
                            ? connectionColors[index].selected
                            : 'border-gray-700 bg-dark-200 text-gray-300 hover:border-gray-400/70'
                        }`}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <p className="font-medium text-gray-400">{connectionLabel} • 24 Months</p>
            </header>

            <div className="bg-gradient-to-b from-dark-100 to-dark-200/50 p-6 sm:p-8">
              <h2 className={`mb-6 border-b pb-4 text-xl font-semibold text-white ${color.divider}`}>What's Included</h2>
              <ul className="mb-8 space-y-4">
                {[connectionLabel, 'Live TV and EPG Guide', 'Movies and Series', '4K / HD Streaming', '24/7 Support'].map(feature => (
                  <li key={feature} className="flex items-center rounded-lg p-2 text-gray-200 hover:bg-gray-400/10">
                    <Check aria-hidden="true" className={`mr-3 h-5 w-5 shrink-0 ${color.check}`} />
                    {feature}
                  </li>
                ))}
              </ul>

              <div className="space-y-4">
                <p className="rounded-xl bg-gradient-to-r from-gray-700 to-gray-600 px-6 py-4 text-center font-bold text-white">
                  Online checkout pending
                </p>
                <Link to="/pricing" className="block rounded-lg bg-dark-200 px-6 py-3 text-center text-white transition-colors hover:bg-dark-100">
                  Compare All Plans
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="w-full bg-gradient-to-b from-black via-zinc-950 to-black px-6 py-20 text-white">
      <div className="mx-auto max-w-7xl">
        <div className="mx-auto mb-14 max-w-3xl text-center">
          <p className="mb-3 text-sm font-semibold uppercase tracking-[0.3em] text-zinc-400">
            Pricing Plans
          </p>
          <h2 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Choose the plan that fits your setup
          </h2>
          <p className="mt-4 text-base text-zinc-400 sm:text-lg">
            Premium streaming plans with flexible device options and stronger
            savings as you move up.
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-2 xl:grid-cols-4">
          {pricingOptions.map((plan) => {
            const isHighlighted =
              plan.badge === "Most Popular" || plan.badge === "Best Value";

            return (
              <div
                key={plan.name}
                className={`relative overflow-hidden rounded-3xl border p-6 shadow-xl transition duration-300 hover:-translate-y-1 ${
                  isHighlighted
                    ? "border-red-500/80 bg-white/5"
                    : "border-white/10 bg-white/5"
                }`}
              >
                {plan.badge && (
                  <div className="absolute right-4 top-4 rounded-full border border-white/20 bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur">
                    {plan.badge}
                  </div>
                )}

                <div className="mb-6">
                  <h3 className={`text-2xl font-bold ${
                    isHighlighted ? "text-red-500" : "text-white"
                  }`}>{plan.name}</h3>
                  <p className="mt-2 text-sm text-zinc-400">{plan.duration}</p>
                  <p className="mt-3 text-sm text-zinc-300">
                    {plan.description}
                  </p>
                </div>

                <div className="mb-6 rounded-2xl border border-white/10 bg-black/20 p-4">
                  <p className="mb-3 text-xs uppercase tracking-[0.2em] text-zinc-400">
                    Device Pricing
                  </p>

                  <div className="space-y-3">
                    {plan.devices.map((device) => (
                      <div
                        key={device.count}
                        onClick={() =>
                          navigate(`/pricing/${plan.name.toLowerCase()}`, {
                            state: {
                              tier: plan.name.toLowerCase(),
                              months: plan.name === 'Bronze' ? 1 : plan.name === 'Silver' ? 3 : plan.name === 'Gold' ? 6 : 12,
                              connections: device.count,
                              duration: plan.duration
                            }
                          })
                        }
                        className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.03] px-3 py-3 cursor-pointer hover:bg-white/10 transition"
                      >
                        <span className="text-sm text-zinc-300">
                          {device.count} Connection
                          {device.count > 1 ? "s" : ""}
                        </span>
                        <span className="text-lg font-semibold text-white">
                          ${device.price}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mb-6">
                  <p className="mb-3 text-xs uppercase tracking-[0.2em] text-zinc-400">
                    Included
                  </p>

                  <ul className="space-y-3">
                    {features.map((feature) => (
                      <li
                        key={feature}
                        className="flex items-center gap-3 text-sm text-zinc-300"
                      >
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10">
                          <Check size={14} />
                        </span>
                        {feature}
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  onClick={() =>
                    navigate(`/pricing/${plan.name.toLowerCase()}`, {
                      state: {
                        tier: plan.name.toLowerCase(),
                        months: plan.name === 'Bronze' ? 1 : plan.name === 'Silver' ? 3 : plan.name === 'Gold' ? 6 : 12,
                        connections: 1,
                        duration: plan.duration
                      }
                    })
                  }
                  className={`w-full rounded-2xl px-4 py-3 text-sm font-semibold transition ${
                    isHighlighted
                      ? "bg-white text-black hover:bg-zinc-200"
                      : "bg-zinc-800 text-white hover:bg-zinc-700"
                  }`}
                >
                  Buy Now
                </button>
              </div>
            );
          })}
        </div>
        <section aria-labelledby="pricing-24-months" className="mt-8 rounded-3xl border border-white/10 bg-white/5 p-6 sm:p-8">
          <div className="mb-6">
            <h3 id="pricing-24-months" className="text-2xl font-bold">24 Months</h3>
            <p className="mt-2 text-sm text-zinc-300">One upfront payment for the full term. Online checkout for this plan is pending.</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {twentyFourMonthPrices.map((price, index) => (
              <li key={price}>
                <Link
                  to={`${twentyFourMonthRoute}?connections=${index + 1}`}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-3 transition focus-visible:outline focus-visible:outline-2 ${connectionColors[index].tile}`}
                >
                  <span className="text-sm text-zinc-300">{index + 1} {index === 0 ? 'connection' : 'connections'}</span>
                  <span className="font-semibold">${price}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}
