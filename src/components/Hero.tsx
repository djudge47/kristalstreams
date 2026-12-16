import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Info, Star } from 'lucide-react';

import { catalogPreviewItems } from '../lib/catalog-preview';
import { wrapIndex } from '../lib/slider-loop';

const content = catalogPreviewItems.map(item => ({
  ...item, image: item.heroImage ?? item.image, poster: item.image,
  label: item.type === 'live' ? 'Live TV • CBS' : item.type === 'tv' ? 'Featured Series' : 'Featured Movie',
}));
type Content = typeof content[number];

// Sampled from the left edge of each unmodified wide hero artwork. The
// matte fills only unused frame area; it is not a second, cropped image.
const heroEdgeColors: Record<number, readonly [string, string, string]> = {
  601: ['#9c5317', '#7c3b0a', '#6a3008'],
  602: ['#7e7428', '#7f7435', '#7f7052'],
  603: ['#705e3c', '#86773f', '#639275'],
  604: ['#050505', '#050505', '#050505'],
  605: ['#17221d', '#242b21', '#091716'],
  606: ['#cfd6c6', '#ffd7a4', '#d69a63'],
  607: ['#525d2e', '#4e7553', '#6a4f3d'],
  608: ['#efa117', '#ee9a0d', '#f1a416'],
  609: ['#202324', '#66482c', '#342616'],
};
const heroMatteFor = (item: Content) => {
  const [top, middle, bottom] = heroEdgeColors[item.id] ?? ['#0a0a0a', '#0a0a0a', '#0a0a0a'];
  return { backgroundImage: `linear-gradient(to bottom, ${top}, ${middle} 50%, ${bottom})` };
};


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
    const nextIndex = wrapIndex(content.findIndex(item => item.id === currentContent.id) + 1, content.length);
    const next = content[nextIndex];
    const preload = new Image();
    const desktop = window.matchMedia('(orientation: landscape), (min-width: 640px)').matches;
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
  const imageStyleFor = (item: Content) => ({
    '--hero-image-brightness': item.brightness ?? 1,
    '--hero-image-saturation': item.saturation ?? 1,
  } as React.CSSProperties);

  return (
    <section className="featured-hero relative mt-16 flex h-[82vh] w-full items-end overflow-hidden sm:h-[85vh] sm:items-center">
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

        /*
         * Preserve the approved full-height hero. Fit the complete, native
         * 16:9 artwork into that space, with a color-matched extension on the
         * left when the viewport is wider than the source. Never crop or stretch.
         * Keep the Michael title inside the same proportional artwork frame.
         */
        .hero-desktop-matte {
          display: none;
          container-type: size;
        }
        .hero-wide-frame {
          position: absolute;
          top: 50%;
          right: 0;
          transform: translateY(-50%);
          width: min(100%, 145.777778vh);
          aspect-ratio: 16 / 9;
        }
        @media (min-width: 640px) {
          .hero-wide-frame { width: min(100%, 151.111111vh); }
        }
        @supports (width: 1cqh) {
          .hero-wide-frame { width: min(100cqw, calc(100cqh * 16 / 9)); }
        }
        .hero-desktop-image {
          object-fit: contain;
          object-position: center center;
        }

        .hero-mobile-poster {
          object-position: center top;
          object-fit: contain;
        }
        /* Keep the film title separate from the headline and within its own slide. */
        .hero-title-art {
          display: none;
          position: absolute;
          right: 4%;
          top: 73%;
          width: min(34%, 460px);
          height: auto;
          transform: translateY(-50%);
          mix-blend-mode: screen;
          filter: contrast(1.15);
          clip-path: inset(30% 0 28% 0);
          pointer-events: none;
        }
        @media (orientation: landscape), (min-width: 640px) {
          .hero-title-art { display: block; }
        }
        @media (max-width: 1023px) {
          .hero-title-art {
            right: 2%;
            top: 16%;
            width: min(27%, 300px);
          }
        }
        .hero-mobile-poster { display: block; }
        @media (orientation: portrait) and (max-width: 639px) {
          .featured-hero {
            height: auto;
            padding-top: 150%;
            background-color: #0a0a0a;
          }
          .hero-mobile-poster {
            width: 100%;
            height: auto;
            object-fit: contain;
          }
          /* Fade only near the poster base; the entire artwork remains visible. */
          .hero-cinematic-overlay {
            background-image: linear-gradient(to bottom, transparent 0%, transparent 84%, #0a0a0a 100%);
            height: 150vw;
          }
          .hero-bottom-fade { display: none; }
        }
        .hero-desktop-image { display: none; }

        @media (orientation: landscape), (min-width: 640px) {
          .hero-mobile-poster { display: none; }
          .hero-desktop-matte, .hero-desktop-image { display: block; }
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
                  width={item.posterWidth}
                  height={item.posterHeight}
                  loading="eager"
                  decoding="async"
                  className="hero-mobile-poster absolute inset-x-0 top-0 h-[64%] w-full object-contain sm:hidden"
                  style={imageStyleFor(item)}
                />
                <div className="hero-desktop-matte absolute inset-0" style={heroMatteFor(item)}>
                  <div className="hero-wide-frame">
                    <img
                      src={item.image}
                      alt={item.title}
                      loading="eager"
                      decoding="async"
                      className="hero-desktop-image absolute inset-0 h-full w-full object-contain"
                      style={imageStyleFor(item)}
                    />
                    {item.heroTitleImage && (
                      <img
                        src={item.heroTitleImage}
                        alt=""
                        aria-hidden="true"
                        width={400}
                        height={400}
                        loading="eager"
                        decoding="async"
                        className="hero-title-art"
                      />
                    )}
                  </div>
                </div>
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
              <button onClick={() => navigate(`/content/${currentContent.type}/${currentContent.id}`)} className="max-w-full rounded-md bg-black/45 px-3 py-2 text-left text-sm font-semibold text-white hover:bg-black/65">
                <span className="text-primary">{currentContent.label}</span> · {currentContent.title}
              </button>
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
              {currentContent.label}
            </div>

            <div className="max-w-[82%] space-y-2">
              <h1 className="text-3xl font-bold leading-[0.95] text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.95)]">
                {currentContent.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                <span>{currentContent.releaseYear}</span>
                <span className="h-1 w-1 rounded-full bg-primary"></span>
                <span>{currentContent.featuredLabel}</span>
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
              aria-current={item.id === currentContent.id ? true : undefined}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export default Hero;
