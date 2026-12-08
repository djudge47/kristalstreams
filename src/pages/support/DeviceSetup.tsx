import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Download, MonitorSmartphone } from 'lucide-react';
import { installGuides } from '../../lib/device-install-guides';

const groups = [
  { id: 'apk', title: 'Install the Android APK', description: 'Choose the guide for the operating system on your device.' },
  { id: 'other', title: 'Set up other devices', description: 'Find the supported options for your TV, phone, computer, or console.' },
] as const;

export default function DeviceSetup() {
  return (
    <main className="min-h-screen bg-dark-300 px-4 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <Link to="/support" className="mb-6 inline-flex min-h-11 items-center gap-2 text-gray-300 hover:text-white"><ArrowLeft size={18} aria-hidden="true" />Support</Link>
        <header className="rounded-3xl border border-red-500/25 bg-gradient-to-br from-[#241719] via-[#19191d] to-[#141418] p-7 sm:p-12">
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-white sm:text-5xl">Set up Kristal Streams</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-gray-300">Find the guide for your device, follow the install steps, and verify your first stream.</p>
          <nav aria-label="Device guide categories" className="mt-7 flex flex-wrap gap-3">
            {groups.map(group => <a key={group.id} href={'#' + group.id} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-600 px-4 font-semibold text-white hover:border-red-400">{group.title}<ArrowRight size={16} aria-hidden="true" /></a>)}
            <Link to="/support/guide/iptv-smarters" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-600 px-4 font-semibold text-white hover:border-red-400">IPTV Smarters setup<ArrowRight size={16} aria-hidden="true" /></Link>
          </nav>
        </header>
        {groups.map(group => (
          <section key={group.id} id={group.id} aria-labelledby={group.id + '-heading'} className="mt-12 scroll-mt-24">
            <h2 id={group.id + '-heading'} className="text-2xl font-semibold text-white sm:text-3xl">{group.title}</h2>
            <p className="mb-5 mt-2 text-gray-300">{group.description}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {installGuides.filter(guide => guide.group === group.id).map(guide => (
                <Link key={guide.slug} to={'/support/guide/' + guide.slug} className="group flex min-w-0 gap-3 rounded-2xl border border-gray-800 bg-dark-100 p-5 hover:border-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300">
                  {group.id === 'apk' ? <Download size={20} className="mt-0.5 shrink-0 text-red-300" aria-hidden="true" /> : <MonitorSmartphone size={20} className="mt-0.5 shrink-0 text-gray-300" aria-hidden="true" />}
                  <div className="flex-1">
                    <h3 className="font-semibold text-white">{guide.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-gray-300">{guide.description}</p>
                  </div>
                  <ArrowRight size={17} className="mt-0.5 shrink-0 text-gray-400 group-hover:text-red-300" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        ))}
        <p className="mt-10 text-gray-300">Need help identifying your device? <Link to="/client/support/new" className="font-semibold text-red-300 underline underline-offset-4">Send support the brand, model, and operating system.</Link></p>
      </div>
    </main>
  );
}
