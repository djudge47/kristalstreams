import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Newspaper, Calendar, TrendingUp, ExternalLink, ArrowLeft, ArrowRight, Image as ImageIcon } from 'lucide-react';
import { NEWS_EDITION, newsArticles, categories } from '../data/newsArticles';
import type { NewsArticle } from '../data/newsArticles';

const StoryImage = ({ article, detail = false }: { article: NewsArticle; detail?: boolean }) => {
  const [failed, setFailed] = useState(false);
  const height = detail ? 'h-64 sm:h-[28rem]' : 'aspect-[16/9]';
  const fit = detail || article.photo.fit === 'contain' ? 'object-contain' : 'object-cover';
  return (
    <div className={`relative w-full ${height} overflow-hidden bg-[#16181c]`}>
      {failed ? <div className="absolute inset-0 flex items-center justify-center text-gray-600" aria-hidden="true"><ImageIcon className="w-12 h-12" /></div> : <img src={article.image} alt={article.photo.alt} onError={() => setFailed(true)} loading={detail || article.featured ? 'eager' : 'lazy'} decoding="async" className={`h-full w-full ${fit} object-center`} />}
    </div>
  );
};

const PhotoCredit = ({ article, detail = false }: { article: NewsArticle; detail?: boolean }) => (
  <div className="text-xs text-gray-400 leading-relaxed">
    {detail && <p className="text-sm text-gray-300 mb-1">{article.photo.caption}</p>}
    Photo: <a href={article.photo.source} target="_blank" rel="noopener noreferrer" className="underline hover:text-white">{article.photo.credit}</a>
    {' · '}<a href={article.photo.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-white">{article.photo.license}</a>
    {detail && <span> · Resized and converted to WebP. Card images may be cropped for display.</span>}
  </div>
);

const StoryCard = ({ article, featured }: { article: NewsArticle; featured?: boolean }) => (
  <article className={`group flex flex-col bg-dark-100 rounded-xl overflow-hidden border ${featured ? 'border-primary/30' : 'border-gray-800'} hover:border-primary transition-colors duration-300 card-hover`}>
    <Link to={`/news?article=${encodeURIComponent(article.id)}`} className="block flex-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
      <StoryImage article={article} />
      <div className="px-5 pt-2 text-xs leading-5 text-gray-400">{article.photo.caption}</div>
      <div className="px-5 pt-4 pb-4">
        <div className="flex flex-wrap gap-2 items-center mb-3">
          <span className="px-2 py-1 bg-primary/20 text-primary rounded-full text-xs font-medium">{article.category}</span>
          <span className="text-xs text-gray-400">{article.sourceDate}</span>
        </div>
        <h3 className="text-lg font-semibold text-white mb-2 group-hover:text-primary transition-colors">{article.title}</h3>
        <p className="text-gray-400 text-sm leading-6">{article.excerpt}</p>
        <span className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-primary">Read story <ArrowRight size={15} aria-hidden="true" /></span>
      </div>
    </Link>
    <div className="px-5 py-3 border-t border-gray-800"><PhotoCredit article={article} /></div>
  </article>
);

const News: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const selectedCategory = categories.includes(params.get('category') || '') ? params.get('category')! : 'All';
  const selectedArticle = newsArticles.find(article => article.id === params.get('article'));
  const featured = selectedCategory === 'All' ? newsArticles.filter(article => article.featured) : [];
  const filtered = newsArticles.filter(article => selectedCategory === 'All' ? !article.featured : article.category === selectedCategory);

  useEffect(() => { window.scrollTo(0, 0); }, [selectedArticle?.id]);

  if (selectedArticle) {
    return (
      <main className="min-h-screen py-24 bg-dark-300">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            <Link to="/news" className="inline-flex gap-2 items-center text-primary hover:text-red-500 mb-6 font-medium"><ArrowLeft size={18} aria-hidden="true" /> Back to News</Link>
            <article className="bg-dark-100 rounded-xl overflow-hidden border border-gray-800">
              <StoryImage article={selectedArticle} detail key={selectedArticle.id} />
              <div className="px-5 sm:px-8 pt-3"><PhotoCredit article={selectedArticle} detail /></div>
              <div className="p-5 sm:p-8">
                <div className="flex flex-wrap items-center gap-3 mb-4">
                  <span className="px-3 py-1 bg-primary/20 text-primary rounded-full text-sm font-medium">{selectedArticle.category}</span>
                  <span className="flex items-center gap-2 text-gray-400 text-sm"><Calendar size={16} aria-hidden="true" />{selectedArticle.sourceDate}</span>
                </div>
                <h1 className="text-2xl sm:text-4xl font-bold text-white mb-5">{selectedArticle.title}</h1>
                <p className="text-sm text-gray-400 mb-6">Kristal Streams news desk · Reviewed {NEWS_EDITION}</p>
                <div className="space-y-5 text-gray-300 text-base sm:text-lg leading-relaxed">
                  {selectedArticle.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
                </div>
                <section className="mt-8 border-t border-gray-800 pt-6" aria-labelledby="sources-title">
                  <h2 id="sources-title" className="text-xl font-semibold text-white mb-3">Original sources</h2>
                  <ul className="space-y-3">
                    {selectedArticle.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex gap-2 items-center text-primary hover:underline break-words">{source.name}<ExternalLink size={15} className="shrink-0" aria-hidden="true" /></a></li>)}
                  </ul>
                </section>
              </div>
            </article>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen py-24 bg-dark-300">
      <div className="container mx-auto px-4">
        <div className="max-w-7xl mx-auto">
          <header className="text-center mb-12">
            <div className="flex items-center justify-center mb-5">
              <Newspaper className="text-primary w-10 h-10 sm:w-12 sm:h-12 mr-3 shrink-0" aria-hidden="true" />
              <h1 className="text-3xl md:text-5xl font-bold text-white">IPTV News</h1>
            </div>
            <p className="text-lg text-gray-400 max-w-3xl mx-auto">Streaming updates, device compatibility, live sports schedules and practical viewing tips.</p>
            <p className="mt-3 text-sm font-semibold text-primary">Latest edition · {NEWS_EDITION}</p>
          </header>
          {featured.length > 0 && (
            <section className="mb-12" aria-labelledby="featured-title">
              <div className="flex items-center mb-6"><TrendingUp className="text-primary w-6 h-6 mr-2" aria-hidden="true" /><h2 id="featured-title" className="text-2xl font-bold text-white">Featured stories</h2></div>
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">{featured.map(article => <StoryCard key={article.id} article={article} featured />)}</div>
            </section>
          )}
          <section aria-labelledby="latest-title">
            <div className="mb-6">
              <h2 id="latest-title" className="text-2xl font-bold text-white mb-4">{selectedCategory === 'All' ? 'More news and tips' : selectedCategory}</h2>
              <div className="flex flex-wrap gap-3" aria-label="Filter news by category">
                {categories.map(category => <button type="button" key={category} aria-pressed={selectedCategory === category} onClick={() => setParams(category === 'All' ? {} : {category}, {replace:true})} className={`min-h-11 px-4 py-2 rounded-lg transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${selectedCategory === category ? 'bg-primary text-white' : 'bg-dark-100 text-gray-300 hover:bg-dark-200'}`}>{category}</button>)}
              </div>
            </div>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">{filtered.map(article => <StoryCard key={article.id} article={article} />)}</div>
          </section>
          <aside className="mt-12 rounded-xl bg-dark-100 border border-gray-800 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div><h2 className="text-lg font-semibold text-white">Need help with your streaming device?</h2><p className="text-sm text-gray-400 mt-1">Find setup guides and account support for your current device.</p></div>
            <Link to="/support" className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-white shrink-0">Support Center <ArrowRight size={16} aria-hidden="true" /></Link>
          </aside>
        </div>
      </div>
    </main>
  );
};

export default News;
