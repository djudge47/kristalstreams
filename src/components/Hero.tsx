import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Info, Star } from 'lucide-react';

interface Content {
  id: number;
  title: string;
  image: string;
  poster: string;
  videoPreview: string;
  viewers: number;
  language: string;
  quality: string;
  category: 'classic' | 'new' | 'tv';
  releaseYear: number;
  rating: number;
  type: 'movie' | 'tv';
  imagePosition?: string;
  mobileImagePosition?: string;
}

const content: Content[] = [
  {
    id: 1,
    title: 'Sinners',
    image: 'https://image.tmdb.org/t/p/original/nAxGnGHOsfzufThz20zgmRwKur3.jpg',
    mobileImagePosition: 'center top',
    poster: 'https://image.tmdb.org/t/p/w780/705nQHqe4JGdEisrQmVYmXyjs1U.jpg',
    videoPreview: 'https://assets.mixkit.co/videos/preview/mixkit-dark-city-street-at-night-4007-large.mp4',
    viewers: 920000,
    language: 'Multi',
    quality: '4K',
    category: 'new',
    releaseYear: 2025,
    rating: 8.5,
    type: 'movie'
  },
  {
    id: 2,
    title: 'Avengers: Doomsday',
    image: 'https://image.tmdb.org/t/p/original/rGyYhezSXlgk3sqOgGSNooJSXLJ.jpg',
    mobileImagePosition: 'center top',
    poster: 'https://image.tmdb.org/t/p/w780/s2Fkuq0tj7mjAHEdbfQkFkdbeRI.jpg',
    videoPreview: 'https://assets.mixkit.co/videos/preview/mixkit-explosion-with-fire-2771-large.mp4',
    viewers: 1850000,
    language: 'Multi',
    quality: '4K',
    category: 'new',
    releaseYear: 2026,
    rating: 9.0,
    type: 'movie'
  },
  {
    id: 3,
    title: 'The Mandalorian & Grogu',
    image: 'https://image.tmdb.org/t/p/original/arjGfQaakBlmfWQGNdG2nFxrpMQ.jpg',
    mobileImagePosition: 'center top',
    poster: 'https://image.tmdb.org/t/p/w780/7QujwMB124KqSPbWlLRHBO5wygE.jpg',
    videoPreview: 'https://assets.mixkit.co/videos/preview/mixkit-red-desert-landscape-2361-large.mp4',
    viewers: 1100000,
    language: 'Multi',
    quality: '4K',
    category: 'new',
    releaseYear: 2026,
    rating: 8.9,
    type: 'movie'
  },
  {
    id: 4,
    title: 'Severance',
    image: 'https://image.tmdb.org/t/p/original/ixgFmf1X59PUZam2qbAfskx2gQr.jpg',
    mobileImagePosition: 'center top',
    poster: 'https://image.tmdb.org/t/p/w780/Rb7sga832Cyqvafd7CqOzbwdK4.jpg',
    videoPreview: 'https://assets.mixkit.co/videos/preview/mixkit-city-night-lights-in-the-background-9566-large.mp4',
    viewers: 780000,
    language: 'Multi',
    quality: '4K',
    category: 'tv',
    releaseYear: 2025,
    rating: 8.7,
    type: 'tv'
  },
  {
    id: 5,
    title: 'Andor Season 2',
    image: 'https://image.tmdb.org/t/p/original/6YncDyLRRVHp98fvGYOXXv2hflu.jpg',
    mobileImagePosition: 'center top',
    poster: 'https://image.tmdb.org/t/p/w780/ugkhd9olFiJwDgO3tK1ZrPxUdxQ.jpg',
    videoPreview: 'https://assets.mixkit.co/videos/preview/mixkit-post-apocalyptic-city-streets-4004-large.mp4',
    viewers: 860000,
    language: 'Multi',
    quality: '4K',
    category: 'tv',
    releaseYear: 2025,
    rating: 8.8,
    type: 'tv'
  },
  {
    id: 6,
    title: 'Superman',
    image: 'https://image.tmdb.org/t/p/original/eU7IfdWq8KQy0oNd4kKXS0QUR08.jpg',
    imagePosition: 'center top',
    mobileImagePosition: 'center top',
    poster: 'https://image.tmdb.org/t/p/w780/wPLysNDLffQLOVebZQCbXJEv6E6.jpg',
    videoPreview: 'https://assets.mixkit.co/videos/preview/mixkit-clouds-and-blue-sky-2408-large.mp4',
    viewers: 1400000,
    language: 'Multi',
    quality: '4K',
    category: 'new',
    releaseYear: 2025,
    rating: 7.8,
    type: 'movie'
  },
  {
    id: 7,
    title: 'The White Lotus S3',
    image: 'https://image.tmdb.org/t/p/original/qVBIAcZkK5j6WRq7JehJcOMbdgb.jpg',
    mobileImagePosition: 'center top',
    poster: 'https://image.tmdb.org/t/p/w780/3mpkSKUAkN1UGqrrigmxWbe9q9D.jpg',
    videoPreview: 'https://assets.mixkit.co/videos/preview/mixkit-medieval-castle-on-a-hill-4544-large.mp4',
    viewers: 690000,
    language: 'Multi',
    quality: '4K',
    category: 'tv',
    releaseYear: 2025,
    rating: 8.2,
    type: 'tv'
  }
];

const Hero: React.FC = () => {
  const navigate = useNavigate();
  const [currentContent, setCurrentContent] = useState<Content>(content[0]);
  const [incomingContent, setIncomingContent] = useState<Content | null>(null);
  const [isFading, setIsFading] = useState(false);
  const incomingLayerRef = useRef<HTMLDivElement>(null);

  // Never change the src of the visible image. Mount the next slide invisibly
  // and decode it before allowing the new layer to fade in.
  const requestSlide = useCallback((item: Content) => {
    if (incomingContent || item.id === currentContent.id) return;
    setIsFading(false);
    setIncomingContent(item);
  }, [currentContent.id, incomingContent]);

  useEffect(() => {
    if (incomingContent) return;
    const nextIndex = (content.findIndex(item => item.id === currentContent.id) + 1) % content.length;
    const next = content[nextIndex];
    const preload = new Image();
    const desktop = window.matchMedia('(orientation: landscape), (min-width: 1024px)').matches;
    preload.src = desktop ? next.image : next.poster;
    const timer = window.setTimeout(() => requestSlide(next), 8000);
    return () => window.clearTimeout(timer);
  }, [currentContent.id, incomingContent, requestSlide]);

  useEffect(() => {
    if (!incomingContent) return;
    const layer = incomingLayerRef.current;
    if (!layer) return;
    let cancelled = false;
    let firstFrame = 0;
    let secondFrame = 0;
    const abort = window.setTimeout(() => {
      if (!cancelled) {
        cancelled = true;
        setIncomingContent(null);
        setIsFading(false);
      }
    }, 15000);

    const prepare = async () => {
      try {
        const images = Array.from(layer.querySelectorAll('img'));
        // Decode both variants so a resize or rotation cannot reveal an unloaded layer.
        const results = await Promise.allSettled(images.map(image => image.decode()));
        if (cancelled) return;
        const visible = images.find(image => window.getComputedStyle(image).display !== 'none');
        const visibleIndex = visible ? images.indexOf(visible) : -1;
        if (visibleIndex < 0 || results[visibleIndex].status === 'rejected' || !visible?.naturalWidth) {
          throw new Error('Incoming hero image unavailable');
        }
        window.clearTimeout(abort);
        // Give the browser a fully transparent painted frame before changing opacity.
        firstFrame = window.requestAnimationFrame(() => {
          secondFrame = window.requestAnimationFrame(() => {
            if (!cancelled) setIsFading(true);
          });
        });
      } catch {
        if (!cancelled) {
          window.clearTimeout(abort);
          setIncomingContent(null);
          setIsFading(false);
        }
      }
    };
    void prepare();
    return () => {
      cancelled = true;
      window.clearTimeout(abort);
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [incomingContent]);

  const finishTransition = useCallback(() => {
    if (!incomingContent || !isFading) return;
    // The keyed incoming layer is retained as the new current layer.
    setCurrentContent(incomingContent);
    setIncomingContent(null);
    setIsFading(false);
  }, [incomingContent, isFading]);

  useEffect(() => {
    if (!incomingContent || !isFading) return;
    // Transitionend handles the normal path; the timer covers reduced motion
    // and browsers that suspend transition events in background tabs.
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(finishTransition, reducedMotion ? 0 : 1000);
    return () => window.clearTimeout(timer);
  }, [incomingContent, isFading, finishTransition]);

  const handleDotClick = (index: number) => requestSlide(content[index]);

  const handleStartWatching = () => {
    navigate('/free-trial');
  };

  const handleLearnMore = () => {
    const featuresSection = document.getElementById('features');
    if (featuresSection) {
      featuresSection.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // Keep source detail intact, with gentle exposure correction only.
  const cinematicProfiles: Record<number, { brightness: number; saturation: number }> = {
    1: { brightness: 1.12, saturation: 1.00 },
    2: { brightness: 1.02, saturation: 1.01 },
    3: { brightness: 0.98, saturation: 0.98 },
    4: { brightness: 1.04, saturation: 1.01 },
    5: { brightness: 1.12, saturation: 1.00 },
    6: { brightness: 0.98, saturation: 1.00 },
    7: { brightness: 1.08, saturation: 1.02 },
  };
  const imageStyleFor = (item: Content) => {
    const profile = cinematicProfiles[item.id] ?? cinematicProfiles[1];
    return {
      '--hero-image-position-mobile': item.mobileImagePosition ?? 'center top',
      '--hero-image-position-desktop': item.imagePosition ?? 'center center',
      '--hero-image-brightness': profile.brightness,
      '--hero-image-saturation': profile.saturation,
    } as React.CSSProperties;
  };

  return (
    <section className="relative mt-16 flex h-[82vh] w-full items-end overflow-hidden sm:h-[85vh] sm:items-center">
      <style>{`
        /* The artwork remains unblurred and the scrim stays near the text. */
        .hero-desktop-image,
        .hero-mobile-poster {
          filter: saturate(var(--hero-image-saturation, 1)) brightness(var(--hero-image-brightness, 1));
          image-rendering: auto;
        }

        .hero-slide-layer { opacity: 1; }
        .hero-slide-layer[data-hero-state="incoming"] { transition: opacity 650ms ease-in-out; }
        @media (prefers-reduced-motion: reduce) {
          .hero-slide-layer[data-hero-state="incoming"] { transition: none; }
        }

        .hero-cinematic-overlay {
          background-image: linear-gradient(to bottom, transparent 0%, transparent 40%, rgba(10,10,10,0.18) 55%, rgba(10,10,10,0.72) 80%, #0a0a0a 100%);
        }

        @media (min-width: 640px) {
          /* A localized text scrim rather than a blanket over the entire artwork. */
          .hero-cinematic-overlay {
            background-image: linear-gradient(to right,
              rgba(10,10,10,0.88) 0%,
              rgba(10,10,10,0.78) 18%,
              rgba(10,10,10,0.52) 30%,
              rgba(10,10,10,0.23) 41%,
              rgba(10,10,10,0.04) 52%,
              transparent 60%,
              transparent 100%);
          }

        }

        .hero-bottom-fade {
          background-image: linear-gradient(to bottom, transparent 0%, transparent 76%, rgba(10,10,10,0.18) 88%, #0a0a0a 100%);
        }

        .hero-desktop-image {
          object-position: var(--hero-image-position-desktop, center center);
        }

        .hero-mobile-poster {
          object-position: var(--hero-image-position-mobile, center top);
        }
        .hero-mobile-poster { display: block; }
        .hero-desktop-image { display: none; }

        @media (orientation: landscape), (min-width: 1024px) {
          .hero-mobile-poster { display: none; }
          .hero-desktop-image { display: block; }
        }
      `}</style>
      <div className="absolute inset-0">
        <div className="relative h-full w-full">
          {[currentContent, ...(incomingContent ? [incomingContent] : [])].map((item) => {
            const incoming = item.id === incomingContent?.id;
            return (
              <div
                key={item.id}
                ref={incoming ? incomingLayerRef : undefined}
                data-hero-state={incoming ? 'incoming' : 'current'}
                data-hero-title={item.title}
                aria-hidden={incoming ? true : undefined}
                className="hero-slide-layer absolute inset-0 pointer-events-none"
                style={{ opacity: incoming && !isFading ? 0 : 1, zIndex: incoming ? 1 : 0 }}
                onTransitionEnd={(event) => {
                  if (incoming && event.target === event.currentTarget && event.propertyName === 'opacity') finishTransition();
                }}
              >
                <img
                  src={item.poster}
                  alt={item.title}
                  loading="eager"
                  decoding="async"
                  className="hero-mobile-poster absolute inset-0 h-full w-full object-cover sm:hidden"
                  style={imageStyleFor(item)}
                />
                <img
                  src={item.image}
                  alt={item.title}
                  loading="eager"
                  decoding="async"
                  className="hero-desktop-image absolute inset-0 hidden h-full w-full object-cover sm:block"
                  style={imageStyleFor(item)}
                />
              </div>
            );
          })}
          <div
            aria-hidden="true"
            className="hero-cinematic-overlay pointer-events-none absolute inset-0 z-[2]"
          />
          <div aria-hidden="true" className="hero-bottom-fade pointer-events-none absolute inset-0 z-[2]"></div>
        </div>
      </div>

      <div className="container relative z-10 mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:gap-16">
          <div className="hidden max-w-2xl space-y-8 sm:block lg:space-y-12">
            <div className="space-y-6">
              <h1 className="text-4xl font-bold leading-tight text-white drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)] lg:text-5xl">
                Premium Streaming Experience
                <span className="mt-4 block text-2xl text-primary lg:text-3xl">
                  21,000+ Channels • Movies • Sports • Shows
                </span>
              </h1>
              
              <p className="mt-6 text-lg leading-relaxed text-gray-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                Experience crystal-clear HD and 4K streaming with our global content library. 
                Watch anywhere, anytime, on any device.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm text-gray-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] md:gap-8 md:text-base">
              <div className="space-y-4">
                <div className="flex items-center">
                  <Star className="mr-4 h-5 w-5 text-primary" />
                  <span>Live Sports Events</span>
                </div>
                <div className="flex items-center">
                  <Star className="mr-4 h-5 w-5 text-primary" />
                  <span>Premium Movie Channels</span>
                </div>
              </div>
              <div className="space-y-4">
                <div className="flex items-center">
                  <Star className="mr-4 h-5 w-5 text-primary" />
                  <span>International Content</span>
                </div>
                <div className="flex items-center">
                  <Star className="mr-4 h-5 w-5 text-primary" />
                  <span>24/7 Customer Support</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-6">
              <button
                onClick={handleStartWatching}
                className="group flex items-center justify-center rounded-lg bg-primary px-10 py-5 text-lg font-medium text-white transition-all duration-300 hover:scale-105 hover:bg-red-700"
              >
                <Play size={22} className="mr-3 transition-transform duration-200 group-hover:scale-110" />
                Trial Availability
              </button>
              <button
                onClick={handleLearnMore}
                className="group flex items-center justify-center rounded-lg bg-gray-800/80 px-10 py-5 text-lg font-medium text-white backdrop-blur-sm transition-all duration-300 hover:scale-105 hover:bg-gray-700"
              >
                <Info size={22} className="mr-3 transition-transform duration-200 group-hover:rotate-12" />
                Learn More
              </button>
            </div>
          </div>

          <div className="mb-12 space-y-4 pb-6 sm:hidden">
            <div className="inline-flex items-center rounded-full border border-white/15 bg-black/35 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/85 shadow-lg shadow-black/30">
              {currentContent.category === 'tv' ? 'Featured Series' : 'Featured Movie'}
            </div>

            <div className="max-w-[82%] space-y-2">
              <h1 className="text-3xl font-bold leading-[0.95] text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.95)]">
                {currentContent.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                <span>{currentContent.releaseYear}</span>
                <span className="h-1 w-1 rounded-full bg-primary"></span>
                <span>{currentContent.quality}</span>
                <span className="h-1 w-1 rounded-full bg-primary"></span>
                <span>{currentContent.type === 'tv' ? 'TV Series' : 'Movie'}</span>
              </div>
            </div>

            <div className="max-w-sm space-y-2">
              <h2 className="text-xl font-bold leading-tight text-white">
                Premium Streaming Experience
              </h2>
              <p className="text-xs font-semibold leading-relaxed text-primary">
                21,000+ Channels &bull; Movies &bull; Sports &bull; Shows
              </p>
              <p className="text-sm leading-relaxed text-gray-300">
                Crystal-clear HD and 4K streaming. Watch anywhere, anytime, on your favorite device.
              </p>
            </div>

            <div className="grid w-full grid-cols-2 gap-3 pt-1">
              <button
                onClick={handleStartWatching}
                className="flex flex-1 items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-black/30 transition hover:bg-red-700"
              >
                <Play size={16} className="mr-2" />
                Trial Availability
              </button>
              <button onClick={() => navigate('/pricing')}
                className="flex flex-1 items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-black/30 transition hover:bg-red-700">
                <Info size={16} className="mr-2" />
                View Plans
              </button>
            </div>
          </div>

          <div className="hidden lg:block"></div>
        </div>

        <div className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 gap-2 sm:bottom-8">
          {content.map((item, index) => (
            <button
              key={item.id}
              onClick={() => handleDotClick(index)}
              className={`h-1.5 rounded-full transition-all duration-300 sm:h-2 ${
                item.id === currentContent.id ? 'w-7 bg-primary sm:w-8' : 'w-1.5 bg-white/50 hover:bg-white/80 sm:w-2'
              }`}
              aria-label={`Show ${item.title}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export default Hero;
