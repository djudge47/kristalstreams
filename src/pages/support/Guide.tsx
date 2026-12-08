import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Copy, Download } from 'lucide-react';
import { apkPath, apkUrl, findInstallGuide, type InstallGuide } from '../../lib/device-install-guides';

const xtreamFields = [
  ['Any Name or Playlist Name', 'A name you choose, such as Kristal Streams.'],
  ['Username', 'The streaming username in your setup message.'],
  ['Password', 'The streaming password in your setup message.'],
  ['Server URL', 'The full server address provided, including http:// or https:// and the port if shown.'],
] as const;

function SmartersLoginFields() {
  return (
    <section id="player-login" aria-labelledby="player-login-heading" className="mt-4 scroll-mt-24">
      <h4 id="player-login-heading" className="font-semibold text-white">Match your setup message to the screen</h4>
      <p className="mt-2 text-sm leading-6 text-gray-300">Use the details from your streaming setup message. Your website email and password open your website dashboard.</p>
      <div className="mt-3 space-y-3">
        <div className="rounded-xl border border-gray-700 p-4">
          <p className="font-semibold text-white">I have a server address, username, and password</p>
          <p className="mt-1 text-sm text-gray-300">Choose <strong className="text-white">Login with Xtream Codes API</strong>.</p>
          <table className="mt-3 w-full border-collapse text-left text-sm leading-6">
            <caption className="sr-only">IPTV Smarters Xtream Codes field guide</caption>
            <thead><tr className="border-b border-gray-700 text-gray-200"><th scope="col" className="pb-1 pr-3">Field on screen</th><th scope="col" className="pb-1">What to enter</th></tr></thead>
            <tbody className="divide-y divide-gray-700 text-gray-300">
              {xtreamFields.map(([field, value]) => <tr key={field}><th scope="row" className="py-2 pr-3 align-top font-medium text-white">{field}</th><td className="py-2 align-top">{value}</td></tr>)}
            </tbody>
          </table>
        </div>
        <div className="rounded-xl border border-gray-700 p-4">
          <p className="font-semibold text-white">I have one playlist link</p>
          <p className="mt-1 text-sm leading-6 text-gray-300">Choose <strong className="text-white">Load Your Playlist or File/URL</strong>, then select <strong className="text-white">URL</strong>. Enter a playlist name and paste the full link into the playlist URL field.</p>
        </div>
      </div>
    </section>
  );
}

function SetupGuide({ guide }: { guide: InstallGuide }) {
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => {
    if (guide.slug === 'iptv-smarters' && window.location.hash === '#player-login') {
      document.getElementById('player-login')?.scrollIntoView();
    }
  }, [guide.slug]);
  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(apkUrl);
      setCopyStatus('APK address copied.');
    } catch {
      setCopyStatus('Copy the APK address shown above.');
    }
  };

  return (
    <main className="min-h-screen bg-dark-300 px-4 py-16 sm:py-24">
      <div className="mx-auto max-w-5xl">
        <Link to="/support/devices" className="mb-6 inline-flex min-h-11 items-center gap-2 text-gray-300 hover:text-white"><ArrowLeft size={18} aria-hidden="true" />All device guides</Link>
        <header className="rounded-3xl border border-red-500/25 bg-gradient-to-br from-[#241719] via-[#19191d] to-[#141418] p-7 sm:p-10">
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl">{guide.title}</h1>
          <p className="mt-3 max-w-2xl text-lg text-gray-300">{guide.description}</p>
          <nav aria-label="On this page" className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-red-300">
            <a href="#before" className="py-2 underline underline-offset-4">Before you start</a>
            <a href="#steps" className="py-2 underline underline-offset-4">Setup steps</a>
            {guide.slug === 'iptv-smarters' && <a href="#player-login" className="py-2 underline underline-offset-4">Login fields</a>}
            <a href="#troubleshooting" className="py-2 underline underline-offset-4">Troubleshooting</a>
          </nav>
        </header>
        <section id="before" className="mt-8 scroll-mt-24 rounded-2xl border border-gray-800 bg-dark-100 p-6">
          <h2 className="text-xl font-semibold text-white">Before you start</h2>
          <p className="mt-2 leading-7 text-gray-300">{guide.checklist}</p>
          {guide.store && <a href={guide.store.url} className="mt-3 inline-flex min-h-11 items-center font-semibold text-red-300 underline underline-offset-4">{guide.store.label}</a>}
          {guide.group === 'apk' && <>
            <p className="mt-3 text-sm leading-6 text-gray-300">Updating an existing installation? Keep your saved users and settings. Ask support to verify your installed version before replacing it.</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <a href={apkPath} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 font-semibold text-white"><Download size={18} aria-hidden="true" />Download APK</a>
              <button type="button" onClick={copyUrl} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-600 px-4 font-semibold text-white"><Copy size={16} aria-hidden="true" />Copy APK address</button>
            </div>
            <p className="mt-3 break-all font-mono text-sm text-gray-200">{apkUrl}</p>
            {copyStatus && <p role="status" className="mt-2 text-sm text-gray-200">{copyStatus}</p>}
          </>}
        </section>
        <section id="steps" className="mt-10 scroll-mt-24">
          <h2 className="mb-5 text-2xl font-semibold text-white">Setup steps</h2>
          <ol className="space-y-3">
            {guide.steps.map((step, index) => (
              <li key={step.title} className="flex gap-3 rounded-2xl border border-gray-800 bg-dark-100 p-5 sm:gap-4">
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-sm font-semibold text-red-200">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-white">{step.title}</h3>
                  <p className="mt-1 leading-7 text-gray-300">{step.detail}</p>
                  {guide.slug === 'iptv-smarters' && index === 2 && <SmartersLoginFields />}
                  {step.checkpoint && <p className="mt-3 flex items-start gap-2 text-sm leading-6 text-emerald-200"><CheckCircle2 size={16} className="mt-1 shrink-0" aria-hidden="true" /><span><strong>What you should see:</strong> {step.checkpoint}</span></p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
        <section id="troubleshooting" className="mt-10 scroll-mt-24">
          <h2 className="mb-5 text-2xl font-semibold text-white">Troubleshooting</h2>
          <div className="divide-y divide-gray-800 overflow-hidden rounded-2xl border border-gray-800 bg-dark-100">
            {guide.troubleshooting.map(step => (
              <details key={step.title} className="px-5 py-4">
                <summary className="cursor-pointer font-semibold text-white">{step.title}</summary>
                <p className="mt-3 leading-7 text-gray-300">{step.detail}</p>
              </details>
            ))}
          </div>
        </section>
        {['samsung-tv', 'lg-tv', 'other-smart-tv', 'android-google-tv', 'onn-google-tv', 'iphone-ipad', 'apple-tv', 'iptv-smarters', 'tivimate'].includes(guide.slug) && (
          <nav aria-label="TV player setup guides" className="mt-8 flex flex-wrap gap-3">
            {guide.slug !== 'iptv-smarters' && <Link to="/support/guide/iptv-smarters" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">IPTV Smarters setup</Link>}
            {['other-smart-tv', 'android-google-tv', 'onn-google-tv', 'iptv-smarters'].includes(guide.slug) && <Link to="/support/guide/tivimate" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">TiviMate setup</Link>}
            {guide.slug === 'other-smart-tv' && <>
              <Link to="/support/guide/samsung-tv" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">Samsung TV guide</Link>
              <Link to="/support/guide/lg-tv" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">LG TV guide</Link>
              <Link to="/support/guide/roku" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">Roku guide</Link>
            </>}
          </nav>
        )}
        {['samsung-tv', 'lg-tv', 'roku', 'other-smart-tv', 'apple-tv', 'console-setup'].includes(guide.slug) && (
          <nav aria-label="HDMI device guides" className="mt-8 flex flex-wrap gap-3">
            <Link to="/support/guide/fire-tv" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">Fire TV guide</Link>
            <Link to="/support/guide/onn-google-tv" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">onn. guide</Link>
            <Link to="/support/guide/android-google-tv" className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-4 font-semibold text-white">Google TV guide</Link>
          </nav>
        )}
        <aside className="mt-8 flex items-start gap-3 rounded-2xl border border-gray-700 p-5">
          <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-red-300" aria-hidden="true" />
          <p className="text-gray-300">Still need help? <Link to="/client/support/new" className="font-semibold text-red-300 underline underline-offset-4">Open a support ticket</Link> with your device model, operating system, and the step where you got stuck.</p>
        </aside>
      </div>
    </main>
  );
}

export default function Guide() {
  const { slug } = useParams<{ slug: string }>();
  if (slug === 'tv-setup' || slug === 'mobile-setup') return <Navigate to={slug === 'tv-setup' ? '/support/guide/other-smart-tv' : '/support/guide/android-phone-tablet'} replace />;
  const guide = findInstallGuide(slug);
  if (guide) return <SetupGuide key={guide.slug} guide={guide} />;
  return (
    <main className="min-h-screen bg-dark-300 px-4 py-32 text-center">
      <h1 className="mb-4 text-3xl font-bold text-white">Guide not found</h1>
      <Link to="/support/devices" className="text-red-300 underline">Browse device setup guides</Link>
    </main>
  );
}
