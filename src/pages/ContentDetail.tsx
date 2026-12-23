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
      <div className="mx-auto max-w-6xl px-4 pt-28 sm:px-6 sm:pt-32">
        <Link to="/" className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm text-gray-200 hover:text-white"><ArrowLeft size={18} aria-hidden="true" />Back to Home</Link>
        <article className="grid gap-6 rounded-2xl border border-gray-800 bg-dark-100 p-5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:grid-rows-[auto_1fr] sm:gap-x-8 sm:p-8 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]" aria-labelledby="catalog-title">
          <header className="min-w-0 sm:col-start-2 sm:row-start-1">
            <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-red-300">Catalog Preview</p>
            <h1 id="catalog-title" className="mb-3 text-3xl font-bold text-white sm:text-5xl">{content.title}</h1>
            <p className="text-gray-200">{content.category} · {content.releaseYear} · {content.type === 'special' ? 'Award Show' : content.type === 'tv' ? 'Series' : content.type === 'sports' ? 'Sports' : content.type === 'live' ? 'Live TV' : 'Movie'}</p>
            {content.featuredLabel && <p className="mt-2 text-sm text-gray-300">{content.featuredLabel}</p>}
          </header>
          <figure className="relative isolate mx-auto aspect-[2/3] w-full max-w-[16rem] self-start overflow-hidden rounded-lg bg-dark-300 sm:col-start-1 sm:row-span-2 sm:row-start-1">
            <img src={content.image} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover blur-xl" />
            <img src={content.image} alt={content.title} className="relative block h-full w-full object-contain" />
          </figure>
          <div className="min-w-0 space-y-5 sm:col-start-2 sm:row-start-2">
            <section aria-labelledby="title-preview-overview">
              <h2 id="title-preview-overview" className="mb-2 text-xl font-semibold text-white">What it’s about</h2>
              <p className="max-w-prose leading-7 text-gray-300">{content.description}</p>
              {content.sourceUrl && <a href={content.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm text-primary underline">Official title information</a>}
            </section>
            <section aria-labelledby="title-preview-cast" className="border-t border-gray-700 pt-5">
              <h2 id="title-preview-cast" className="mb-2 text-xl font-semibold text-white">{content.type === 'special' ? 'Host' : 'Principal cast'}</h2>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-gray-200">
                {content.cast.map(name => <li key={name} className="text-sm leading-6">{name}</li>)}
              </ul>
            </section>
          </div>
        </article>
        <section aria-labelledby="viewing-information" className="mt-6 rounded-xl border border-primary/30 bg-dark-100 p-6 sm:p-8">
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
