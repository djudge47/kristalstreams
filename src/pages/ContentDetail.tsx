import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Play } from 'lucide-react';
import { findCatalogPreview } from '../lib/catalog-preview';

export default function ContentDetail() {
  const { type, id } = useParams<{ type: string; id: string }>();
  const content = findCatalogPreview(type, id);
  if (!content) return (
    <div className="min-h-screen bg-dark-300 px-4 py-32 text-center">
      <h1 className="mb-4 text-3xl font-bold text-white">Title preview not found</h1>
      <p className="mb-6 text-gray-300">Choose an example title from the catalog preview.</p>
      <Link to="/" className="text-primary underline">Back to Home</Link>
    </div>
  );
  return (
    <div className="min-h-screen bg-dark-300 pb-16">
      <header className="container mx-auto px-4 pb-8 pt-28 sm:pt-32">
        <Link to="/" className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm text-gray-200 hover:text-white"><ArrowLeft size={18} aria-hidden="true" />Back to Home</Link>
        <div className="grid items-center gap-6 rounded-2xl border border-gray-800 bg-dark-100 p-5 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] sm:gap-8 sm:p-8">
          <div className="min-w-0">
            <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-red-300">Catalog Preview</p>
            <h1 className="mb-3 text-3xl font-bold text-white sm:text-5xl">{content.title}</h1>
            <p className="text-gray-200">{content.category} · {content.releaseYear} · {content.type === 'tv' ? 'Series' : content.type === 'sports' ? 'Sports' : 'Movie'}</p>
          </div>
          <figure className="mx-auto w-full max-w-[16rem] sm:order-first">
            <img src={content.image} alt={content.title} className="mx-auto block h-auto max-h-[min(55svh,24rem)] max-w-full rounded-lg object-contain" />
          </figure>
        </div>
      </header>
      <div className="container mx-auto space-y-8 px-4">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-labelledby="title-preview-overview" className="rounded-2xl border border-gray-800 bg-dark-100 p-6 sm:p-8">
            <h2 id="title-preview-overview" className="mb-3 text-2xl font-bold text-white">What it’s about</h2>
            <p className="max-w-prose leading-7 text-gray-300">{content.description}</p>
          </section>
          <section aria-labelledby="title-preview-cast" className="rounded-2xl border border-gray-800 bg-dark-100 p-6 sm:p-8">
            <h2 id="title-preview-cast" className="mb-3 text-2xl font-bold text-white">Principal cast</h2>
            <ul className="flex flex-wrap gap-2">
              {content.cast.map(name => <li key={name} className="rounded-lg border border-gray-700 px-3 py-2 text-sm text-gray-200">{name}</li>)}
            </ul>
          </section>
        </div>
        <section aria-labelledby="viewing-information" className="rounded-xl border border-primary/30 bg-dark-100 p-6 sm:p-8">
          <h2 id="viewing-information" className="mb-3 text-xl font-semibold text-white">How to watch your service</h2>
          <p className="mb-5 max-w-3xl text-gray-300">This page shows example title information. Streaming is accessed through the player and login supplied for your service. Check that player for current title availability.</p>
          <div className="flex flex-wrap gap-4">
            <Link to="/support/getting-started" className="rounded-lg bg-primary px-5 py-3 font-semibold text-white hover:bg-red-700">Streaming Setup</Link>
            <Link to="/client/subscription" className="rounded-lg border border-gray-600 px-5 py-3 font-semibold text-white hover:border-primary">My Subscription</Link>
            <Link to="/player-demo" className="inline-flex items-center gap-2 rounded-lg border border-gray-600 px-5 py-3 text-white hover:border-primary"><Play size={18} aria-hidden="true" />Try the Sample Player</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
