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
// Only the four originally centered compositions receive the centered frame.
// Each side has its own 41-point gradient sampled from that exact artwork edge.
const centeredHeroEdges: Partial<Record<number, { left: readonly string[]; right: readonly string[]; bottom: readonly string[] }>> = {
  602: {
    left: ["#908c2c", "#8b862a", "#61571a", "#66591a", "#8c882a", "#938f2a", "#7b7727", "#645b1c", "#88822a", "#726d22", "#6a5d1e", "#776b24", "#767429", "#787327", "#6f6b25", "#7c7427", "#7f7c29", "#79772a", "#81812b", "#665c1d", "#787a27", "#82852f", "#8e9033", "#857d2c", "#7d8029", "#898b2f", "#696620", "#5c531b", "#717426", "#636023", "#6b6b21", "#717327", "#636324", "#626122", "#696c27", "#707829", "#6a6d24", "#55501b", "#54501e", "#49491b", "#45431b"],
    right: ["#19190e", "#12130c", "#11100c", "#14160d", "#16190e", "#17190e", "#191b0f", "#1b1e11", "#13140d", "#1b1d10", "#1d2013", "#13140e", "#13140f", "#262918", "#373533", "#393c31", "#363630", "#191e0f", "#10100b", "#1b2010", "#12140e", "#0e100e", "#0b0b0d", "#0f0f0e", "#0e0f0e", "#08060d", "#0b0a0c", "#05040b", "#393d32", "#2f312e", "#212220", "#13120e", "#181610", "#141210", "#221812", "#221512", "#8b7158", "#94693f", "#a28c75", "#b19c87", "#bca992"],
    bottom: ["#675e28", "#a67147", "#8c5834", "#9a7252", "#a98b6a", "#a88e6e", "#aa9376", "#a79174", "#a69176", "#9e866e", "#af9a81", "#b19a80", "#b5a085", "#baa387", "#c3ad93", "#bda589", "#9c7a5d", "#a73e33", "#9f4238", "#99352e", "#9d3b32", "#af5947", "#a3372e", "#a4392f", "#922d28", "#9a2e28", "#6d1f20", "#562b27", "#9f634a", "#816255", "#8c7468", "#b39b81", "#c2ad91", "#bea98e", "#bda688", "#bba588", "#c1b097", "#c5b49c", "#bbab94", "#b09b81", "#b49e85"],
  },
  605: {
    left: ["#15201c", "#151f1b", "#111d19", "#101c19", "#101c18", "#16211c", "#283029", "#2e352b", "#1d2822", "#1a251e", "#1e2b22", "#232e27", "#232d28", "#222d27", "#202b26", "#18231e", "#111d19", "#141f1b", "#1b2620", "#2f3429", "#48412d", "#544e34", "#393a28", "#21271d", "#24271c", "#2c2b20", "#322f23", "#2f3022", "#081816", "#081717", "#081817", "#091916", "#081916", "#091816", "#081714", "#081616", "#091815", "#081614", "#081614", "#091513", "#091513"],
    right: ["#474432", "#3e4331", "#444632", "#60583c", "#6e6343", "#5a563c", "#5d573e", "#615b3e", "#675c3e", "#6d5f42", "#6f6044", "#7d6c4c", "#7b674c", "#7d6a4d", "#8c7557", "#aa8c67", "#a78963", "#af926b", "#a88a64", "#aa8e65", "#a08460", "#a78a64", "#917958", "#524d39", "#4d4937", "#5c5442", "#695e48", "#2b352d", "#0c1e1d", "#0d1d1c", "#0d1d1c", "#0d1d1c", "#0e1e1d", "#0c1c1b", "#0c1c1b", "#0d1d1c", "#0c1c1b", "#0c1c1b", "#0c1b1b", "#0c1c1b", "#0d1b1a"],
    bottom: ["#091513", "#091614", "#0b1715", "#0c1917", "#091616", "#091817", "#091817", "#091818", "#091917", "#0a1a17", "#081a17", "#081817", "#081917", "#091918", "#091918", "#091918", "#091818", "#091818", "#0a1818", "#0c1b1a", "#0b1919", "#0a1818", "#0a1a19", "#0a1919", "#0a1a19", "#0b1b1a", "#0a1b1a", "#0a1c1b", "#0a1b1a", "#0a1c1a", "#0a1c1a", "#0b1c1b", "#0e1d1c", "#12221d", "#0e1d1c", "#0c1c1b", "#0d1b1b", "#0c1b1a", "#0c1c1b", "#0c1a1a", "#0c1b1b"],
  },
  608: {
    left: ["#f5c26f", "#f9e7c5", "#f0b868", "#ec9b15", "#eb9608", "#ec9507", "#eb9206", "#eb9206", "#e99202", "#eb9308", "#f2b34f", "#f9e3cb", "#efaa45", "#f3c17c", "#eea836", "#f4c17a", "#ee9810", "#ee970b", "#ed970b", "#ee980c", "#ed970c", "#ee990d", "#ee980d", "#ed990f", "#ee990e", "#ed9a0f", "#ed9a0e", "#f0a223", "#f9dcb0", "#f4c587", "#fae5be", "#f6c582", "#fbe7c6", "#f1b35c", "#ef9b0e", "#ef9907", "#ef9b09", "#ef9a06", "#f19b0a", "#f09b0a", "#ef9c0e"],
    right: ["#fde793", "#fff9d6", "#fde89d", "#fdedb8", "#f6bb2c", "#f3b119", "#f5b419", "#f1ac10", "#f5b115", "#f4ab10", "#f4b21a", "#f7bf40", "#f9c747", "#fef8d1", "#fde799", "#fef7d1", "#f7c13f", "#f5b825", "#f7b923", "#f5b621", "#f6bb27", "#f5b423", "#f8bc29", "#f7b827", "#f6ba29", "#f7be2c", "#f9cd53", "#fef9d7", "#fee99e", "#fef5ca", "#fde9a5", "#fde096", "#f8c030", "#f8b820", "#fabc20", "#f7b81a", "#f8bd1f", "#f7bb1d", "#f8bc1e", "#fcd044", "#fcd150"],
    bottom: ["#ef9c11", "#f2a71d", "#f4b747", "#f9d48d", "#f8c456", "#f5ba49", "#f2b12f", "#f8ce6c", "#f9d378", "#fadb94", "#fada8d", "#fce29f", "#fce5ad", "#bb963d", "#202234", "#161921", "#161622", "#1f2035", "#1a1e2f", "#171a27", "#34353a", "#141921", "#171d28", "#151b25", "#12181e", "#0b0c0f", "#141317", "#1b1d26", "#1d2027", "#cdac2d", "#fdd439", "#fbcc38", "#fbd360", "#fdf1ce", "#fcdc7d", "#fcdb86", "#fde49f", "#facc54", "#fac536", "#facb59", "#f9c342"],
  },
  609: {
    left: ["#23272a", "#1e2225", "#171b1f", "#121619", "#111518", "#14181b", "#2e3236", "#393d40", "#282c2f", "#1d2020", "#222527", "#232625", "#242524", "#292929", "#4a4a4a", "#9d9687", "#9f9486", "#524f47", "#4c3720", "#593b1f", "#644524", "#7e552c", "#7b552a", "#8c5928", "#6a4825", "#2b1f12", "#654320", "#432e16", "#332716", "#2d2214", "#231b12", "#644629", "#523c21", "#4e3822", "#352719", "#312517", "#221a0f", "#231a10", "#2d2316", "#2c2117", "#36291c"],
    right: ["#495463", "#323c43", "#373f49", "#363f48", "#39444e", "#434d59", "#242f35", "#2e393f", "#818287", "#cac2b5", "#b5aea8", "#83878d", "#848788", "#c4c4b5", "#e9e1c8", "#e8d8bf", "#e4d3bd", "#9b8978", "#725c4b", "#483d25", "#5f4d25", "#483a1d", "#4b3c1e", "#564420", "#594522", "#342c1b", "#3c331a", "#6e4f2c", "#b17d47", "#9a6f41", "#7e5934", "#5c4127", "#573f25", "#45351e", "#4e3822", "#5d4326", "#4e3920", "#4a3923", "#4d3721", "#6e4b26", "#40301a"],
    bottom: ["#322316", "#302213", "#2e2113", "#2b1f12", "#2f2013", "#271c11", "#4a341b", "#382918", "#422f18", "#3f2c1a", "#412d19", "#402d19", "#50341a", "#644427", "#4d3823", "#46321c", "#432f1c", "#49331e", "#5d3f26", "#8a5a30", "#694728", "#654629", "#5a3f27", "#302b27", "#38281a", "#533f2d", "#4e3822", "#895829", "#7e572f", "#44321d", "#483722", "#533f25", "#48361f", "#594024", "#543d21", "#48361d", "#4c371f", "#4f3a1e", "#48311a", "#44301a", "#43301b"],
  },
};
const edgeGradient = (direction: string, colors: readonly string[]) =>
  `linear-gradient(${direction}, ${colors.map((color, index) => `${color} ${(index * 100 / (colors.length - 1)).toFixed(2)}%`).join(', ')})`;

const heroMatteFor = (item: Content) => {
  const [top, middle, bottom] = heroEdgeColors[item.id] ?? ['#0a0a0a', '#0a0a0a', '#0a0a0a'];
  const edge = centeredHeroEdges[item.id];
  const backgroundImage = `linear-gradient(to bottom, ${top}, ${middle} 50%, ${bottom})`;
  return {
    backgroundImage,
    '--hero-edge-source': `url("${item.image}")`,
    '--hero-image-brightness': item.brightness ?? 1,
    '--hero-image-saturation': item.saturation ?? 1,
    ...(edge ? {
      '--hero-edge-left': edgeGradient('to bottom', edge.left),
      '--hero-edge-right': edgeGradient('to bottom', edge.right),
      '--hero-edge-bottom': edgeGradient('to right', edge.bottom),
    } : {}),
  } as React.CSSProperties;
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
    const desktop = window.matchMedia('(min-width: 768px)').matches;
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
        // Decode the active artwork before revealing a new layer. The hidden
        // desktop/mobile variant may still be loading on a slower phone.
        const activeArtwork = () => window.matchMedia('(min-width: 768px)').matches
          ? images.find(image => image.classList.contains('hero-desktop-image'))
          : images.find(image => image.classList.contains('hero-mobile-poster'));
        const visible = activeArtwork();
        if (!visible) throw new Error('Incoming hero image unavailable');
        await visible.decode();
        if (cancelled) return;
        // If the viewport changed during decoding, wait for the newly visible artwork.
        const resized = activeArtwork();
        if (resized && resized !== visible) await resized.decode();
        if (cancelled) return;
        if (!activeArtwork()?.naturalWidth) throw new Error('Incoming hero image unavailable');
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
    <section className="featured-hero relative flex h-[85vh] w-full items-center overflow-hidden">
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
          top: 0;
          right: 0;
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

        /* Center only the originally centered designs. The image is still
           full-size, sharp and contained; side extensions use its real edge colors. */
        .hero-centered-matte .hero-wide-frame {
          left: 50%;
          right: auto;
          transform: translateX(-50%);
        }
        /* Reflect the exact image edge at the join, then soften only the
           decorative extension as it reaches the outside of the screen. The
           original image remains an untouched, proportional layer above it. */
        .hero-wide-frame .hero-desktop-image { z-index: 1; }
        .hero-wide-frame .hero-title-art { z-index: 2; }
        .hero-edge-fill {
          position: absolute;
          display: none;
          z-index: 0;
          overflow: hidden;
          isolation: isolate;
          pointer-events: none;
          filter: saturate(var(--hero-image-saturation, 1)) brightness(var(--hero-image-brightness, 1));
        }
        .hero-edge-fill::before,
        .hero-edge-fill::after {
          content: '';
          position: absolute;
          pointer-events: none;
        }
        .hero-edge-fill::before {
          background-image: var(--hero-edge-source);
          background-size: 100% 100%;
          background-repeat: no-repeat;
        }
        .hero-edge-fill::after {
          inset: 0;
          -webkit-backdrop-filter: blur(22px);
          backdrop-filter: blur(22px);
        }
        @supports (width: 1cqh) {
          @container (min-aspect-ratio: 16 / 9) {
            .hero-edge-left, .hero-edge-right {
              display: block;
              top: 0;
              height: 100%;
              width: calc((100cqw - 100%) / 2 + 1px);
            }
            .hero-desktop-matte:not(.hero-centered-matte) .hero-edge-left {
              width: calc(100cqw - 100% + 1px);
            }
            .hero-edge-left {
              right: calc(100% - 1px);
              background-image: var(--hero-edge-left);
            }
            .hero-edge-right {
              left: calc(100% - 1px);
              background-image: var(--hero-edge-right);
            }
            .hero-edge-left::before, .hero-edge-right::before {
              top: 0;
              height: 100%;
              width: min(100cqw, calc(100cqh * 16 / 9));
              transform: scaleX(-1);
            }
            .hero-edge-left::before { right: 0; }
            .hero-edge-right::before { left: 0; }
            .hero-edge-left::after {
              background: linear-gradient(to right, rgba(10,10,10,0.15), transparent);
              mask-image: linear-gradient(to right, #000 0%, #000 38%, transparent 100%);
            }
            .hero-edge-right::after {
              background: linear-gradient(to left, rgba(10,10,10,0.15), transparent);
              mask-image: linear-gradient(to left, #000 0%, #000 38%, transparent 100%);
            }
          }
          @container (max-aspect-ratio: 16 / 9) {
            .hero-edge-bottom {
              display: block;
              top: calc(100% - 1px);
              left: 0;
              width: 100%;
              height: calc(100cqh - 100% + 1px);
              background-image: var(--hero-edge-bottom);
            }
            .hero-edge-bottom::before {
              top: 0;
              left: 0;
              width: 100%;
              height: calc(100cqw * 9 / 16);
              transform: scaleY(-1);
            }
            .hero-edge-bottom::after {
              background: linear-gradient(to bottom, transparent, rgba(10,10,10,0.5));
              mask-image: linear-gradient(to bottom, transparent 0%, #000 65%);
            }
          }
        }

        .hero-mobile-poster {
          display: none;
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-position: center;
          object-fit: contain;
        }
        .hero-artwork { position: absolute; inset: 0; }
        .hero-copy-mobile { display: none; }
        .hero-copy-desktop { display: block; }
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
        @media (min-width: 768px) {
          .hero-title-art { display: block; }
        }
        @media (max-width: 1023px) {
          .hero-title-art {
            right: 2%;
            top: 16%;
            width: min(27%, 300px);
          }
        }
        .hero-desktop-image { display: block; }
        .hero-desktop-matte { display: block; }

        /* Reserve the image's own frame in document flow on every phone.
           Never depend on the overall hero's percentage height or orientation. */
        @media (max-width: 767px) {
          .featured-hero {
            display: block;
            height: auto;
            background-color: #000;
          }
          .hero-artwork {
            position: relative;
            inset: auto;
            width: 100%;
            aspect-ratio: 2 / 3;
            background: #000;
            overflow: hidden;
          }
          .hero-mobile-poster { display: block; }
          .hero-desktop-matte, .hero-desktop-image, .hero-title-art { display: none; }
          .hero-cinematic-overlay, .hero-bottom-fade { display: none; }
          .hero-copy-desktop { display: none; }
          .hero-copy-mobile { display: block; }
        }
      `}</style>
      <div className="hero-artwork">
        <div className="absolute inset-0">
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
                  className="hero-mobile-poster"
                  onError={event => {
                    if (event.currentTarget.getAttribute('src') !== item.image) event.currentTarget.src = item.image;
                  }}
                  style={imageStyleFor(item)}
                />
                <div
                  className={`hero-desktop-matte absolute inset-0 ${centeredHeroEdges[item.id] ? 'hero-centered-matte' : ''}`}
                  data-hero-placement={centeredHeroEdges[item.id] ? 'centered' : 'right-aligned'}
                  style={heroMatteFor(item)}
                >
                  <div className="hero-wide-frame">
                    <img
                      src={item.image}
                      alt={item.title}
                      loading="eager"
                      decoding="async"
                      className="hero-desktop-image absolute inset-0 h-full w-full object-contain"
                      style={imageStyleFor(item)}
                    />
                    <div className="hero-edge-fill hero-edge-left" aria-hidden="true" />
                    {centeredHeroEdges[item.id] && (
                      <div className="hero-edge-fill hero-edge-right" aria-hidden="true" />
                    )}
                    <div className="hero-edge-fill hero-edge-bottom" aria-hidden="true" />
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
          <div className="hero-copy-desktop max-w-2xl space-y-8 lg:space-y-12">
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
                Free Trial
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

          <div className="hero-copy-mobile mb-10 space-y-4 pt-5 pb-8">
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
                Free Trial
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
