import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { liveTvPosterItems, catalogSliderItems as trendingContent } from '../lib/catalog-preview';
import { loopStart, moveLoop, orderedLoop, settleLoop } from '../lib/slider-loop';

const TrendingSlider: React.FC = () => {
  const [position, setPosition] = useState(loopStart);
  const [itemsPerPage, setItemsPerPage] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches ? 1 : 4);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const ordered = orderedLoop(trendingContent, position);
  const settle = useCallback(() => setPosition(previous => settleLoop(previous, trendingContent.length)), []);

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 767px)');
    const update = () => {
      const count = mobile.matches ? 1 : 4;
      setItemsPerPage(count);
      settle();
    };
    update();
    mobile.addEventListener('change', update);
    return () => mobile.removeEventListener('change', update);
  }, [settle]);

  const move = useCallback((direction: -1 | 1) => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPosition(previous => moveLoop(previous, direction, trendingContent.length, reducedMotion));
  }, []);

  useEffect(() => {
    if (!position.animate) return;
    const timer = window.setTimeout(settle, 600);
    return () => window.clearTimeout(timer);
  }, [position.animate, settle]);

  useEffect(() => {
    const interval = setInterval(() => move(1), 5000);
    return () => clearInterval(interval);
  }, [move]);

  const handlePrevious = () => move(-1);
  const handleNext = () => move(1);

  return (
    <section className="py-16 bg-dark-300">
      <div className="container mx-auto px-4">
        <h2 className="mb-3 text-2xl font-bold text-white">Catalog Preview</h2>
        <p className="mb-8 text-sm text-gray-300">Browse example titles. Check your streaming player for current availability. <Link to="/support/getting-started" className="text-primary underline">Streaming setup</Link></p>
        
        <div className="relative">
          <div
            className="overflow-hidden"
            style={{ touchAction: 'pan-y' }}
            onTouchStart={(event) => {
              const touch = event.touches[0];
              touchStart.current = { x: touch.clientX, y: touch.clientY };
              swiped.current = false;
            }}
            onTouchEnd={(event) => {
              if (!touchStart.current) return;
              const touch = event.changedTouches[0];
              const dx = touch.clientX - touchStart.current.x;
              const dy = touch.clientY - touchStart.current.y;
              touchStart.current = null;
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                swiped.current = true;
                if (dx < 0) handleNext();
                else handlePrevious();
              }
            }}
            onTouchCancel={() => { touchStart.current = null; }}
            onClickCapture={(event) => {
              if (swiped.current) {
                event.preventDefault();
                event.stopPropagation();
                swiped.current = false;
              }
            }}
          >
            <div
              className={position.animate ? "flex w-full motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-in-out" : "flex w-full"}
              style={{ transform: `translateX(-${position.offset * (100 / itemsPerPage)}%)` }}
              onTransitionEnd={(event) => {
                if (event.target === event.currentTarget && event.propertyName === 'transform') settle();
              }}
            >
              {ordered.map((item, index) => (
                <div
                  key={item.id}
                  className="min-w-0 basis-full flex-none px-0 md:basis-1/4 md:px-2"
                  aria-hidden={index < position.offset || index >= position.offset + itemsPerPage ? true : undefined}
                >
                  <Link
                    className="relative block group focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    tabIndex={index >= position.offset && index < position.offset + itemsPerPage ? 0 : -1}
                    to={`/content/${item.type}/${item.id}`}
                  >
                    <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-black">
                      <img
                        src={item.image}
                        alt={item.title}
                        width={item.posterWidth}
                        height={item.posterHeight}
                        className="block h-full w-full object-contain"
                        loading="eager"
                        decoding="async"
                        style={{ filter: `brightness(${item.brightness ?? 1}) saturate(${item.saturation ?? 1})` }}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                        <div className="absolute bottom-0 left-0 right-0 p-4">
                          <div className="text-white font-medium text-sm">
                            {item.title}
                          </div>
                          <div className="flex items-center text-xs text-gray-400 mt-1">
                            <span>{item.category}</span>
                            <span className="mx-1">•</span>
                            <span>{item.releaseYear}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="mt-2">
                      <h3 className="text-white font-medium text-sm truncate">{item.title}</h3>
                      <div className="flex items-center text-xs text-gray-400 mt-1">
                        <span>{item.type === 'live' ? 'Live TV' : item.type === 'tv' ? 'TV Series' : 'Movie'}</span>
                        <span className="mx-1">•</span>
                        <span>{item.featuredLabel ?? item.releaseYear}</span>
                      </div>
                    </div>
                  </Link>
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={handlePrevious}
            className="absolute left-0 top-1/3 -translate-y-1/2 translate-x-2 md:--translate-x-2 md:translate-x-4 bg-black/50 hover:bg-black/75 text-white p-2 rounded-full transition-all duration-200"
            aria-label="Previous slides"
          >
            <ChevronLeft size={24} />
          </button>

          <button
            onClick={handleNext}
            className="absolute right-0 top-1/3 -translate-y-1/2 -translate-x-2 md:translate-x-4 bg-black/50 hover:bg-black/75 text-white p-2 rounded-full transition-all duration-200"
            aria-label="Next slides"
          >
            <ChevronRight size={24} />
          </button>
        </div>

        <section className="mt-10" aria-labelledby="live-tv-posters-title">
          <h3 id="live-tv-posters-title" className="mb-4 text-lg font-semibold text-white">Live TV</h3>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {liveTvPosterItems.map(item => (
              <Link
                key={item.id}
                to={`/content/${item.type}/${item.id}`}
                className="group block min-w-0 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <div className="relative isolate aspect-[2/3] overflow-hidden rounded-lg bg-black">
                  <img src={item.image} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover blur-lg" />
                  <img
                    src={item.image}
                    alt={item.title}
                    width={item.posterWidth}
                    height={item.posterHeight}
                    className="relative block h-full w-full object-contain"
                    loading="eager"
                    decoding="async"
                    style={item.contrast === undefined ? undefined : { filter: `brightness(${item.brightness ?? 1}) saturate(${item.saturation ?? 1}) contrast(${item.contrast})` }}
                  />
                </div>
                <h4 className="mt-2 text-sm font-medium text-white group-hover:text-primary">{item.title}</h4>
                <p className="mt-1 text-xs text-gray-400">{item.category} · {item.featuredLabel ?? item.releaseYear}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
};

export default TrendingSlider;
