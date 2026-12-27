'use client';

import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

export interface CarouselDishSlide {
  id: string;
  name: string;
  cuisine: string;
  cuisineSlug: string;
  note: string;
  imageSrc: string;
  imageAlt: string;
  href: string;
}

export const SIGNATURE_CAROUSEL_SLIDES: readonly CarouselDishSlide[] = [
  {
    id: 'butter-chicken',
    name: 'Butter Chicken',
    cuisine: 'North Indian',
    cuisineSlug: 'north-indian',
    note: 'Velvety tomato-makhani simmer in hammered copper',
    imageSrc: '/images/dishes/butter-chicken.jpg',
    imageAlt: 'Butter Chicken served in a hammered copper bowl on dark charcoal slate',
    href: '/restaurants?cuisine=north-indian',
  },
  {
    id: 'hyderabadi-biryani',
    name: 'Hyderabadi Biryani',
    cuisine: 'Biryani',
    cuisineSlug: 'biryani',
    note: 'Saffron-layered long-grain basmati sealed on dum',
    imageSrc: '/images/hero-biryani.jpg',
    imageAlt: 'Aromatic Hyderabadi Chicken Biryani in a matte black ceramic bowl',
    href: '/restaurants?cuisine=biryani',
  },
  {
    id: 'paneer-butter-masala',
    name: 'Paneer Butter Masala',
    cuisine: 'North Indian',
    cuisineSlug: 'north-indian',
    note: 'Golden seared cottage cheese in spiced cream reduction',
    imageSrc: '/images/dishes/paneer-butter-masala.jpg',
    imageAlt: 'Paneer Butter Masala in a ceramic bowl on warm espresso wood',
    href: '/restaurants?cuisine=north-indian',
  },
  {
    id: 'schezwan-fried-rice',
    name: 'Schezwan Fried Rice',
    cuisine: 'Indo-Chinese',
    cuisineSlug: 'chinese',
    note: 'Smoky wok-tossed rice with roasted red chilli glaze',
    imageSrc: '/images/dishes/schezwan-fried-rice.jpg',
    imageAlt: 'Wok-tossed Schezwan Fried Rice in dark stoneware with chopsticks',
    href: '/restaurants?cuisine=chinese',
  },
  {
    id: 'mysore-masala-dosa',
    name: 'Mysore Masala Dosa',
    cuisine: 'South Indian',
    cuisineSlug: 'south-indian',
    note: 'Crisp fermented crepe brushed with fiery red chutney',
    imageSrc: '/images/dishes/mysore-masala-dosa.jpg',
    imageAlt: 'Golden crisp Mysore Masala Dosa served on a banana leaf with chutneys',
    href: '/restaurants?cuisine=south-indian',
  },
  {
    id: 'dal-makhani',
    name: 'Dal Makhani',
    cuisine: 'North Indian',
    cuisineSlug: 'north-indian',
    note: 'Overnight-simmered black lentils finished with white butter',
    imageSrc: '/images/dishes/dal-makhani.jpg',
    imageAlt: 'Slow-simmered Dal Makhani with cream swirl in a brass handi',
    href: '/restaurants?cuisine=north-indian',
  },
  {
    id: 'vada-pav',
    name: 'Mumbai Vada Pav',
    cuisine: 'Street Food',
    cuisineSlug: 'street-food',
    note: 'Crisp batata vada, garlic chutney & blistered green chilli',
    imageSrc: '/images/dishes/vada-pav.jpg',
    imageAlt: 'Classic Mumbai Vada Pav on dark slate with garlic chutney and green chilli',
    href: '/restaurants?cuisine=street-food',
  },
  {
    id: 'veg-manchurian',
    name: 'Veg Manchurian',
    cuisine: 'Indo-Chinese',
    cuisineSlug: 'chinese',
    note: 'Caramelized crisp vegetable dumplings in garlic-soy reduction',
    imageSrc: '/images/dishes/veg-manchurian.jpg',
    imageAlt: 'Glossy Indo-Chinese Veg Manchurian in a matte black ceramic bowl',
    href: '/restaurants?cuisine=chinese',
  },
  {
    id: 'gulab-jamun',
    name: 'Gulab Jamun',
    cuisine: 'Desserts',
    cuisineSlug: 'desserts',
    note: 'Warm khoya dumplings steeped in cardamom rose syrup',
    imageSrc: '/images/dishes/gulab-jamun.jpg',
    imageAlt: 'Warm Gulab Jamun garnished with pistachios in a dark bowl',
    href: '/restaurants?cuisine=desserts',
  },
];

const TRENDING_CUISINES: ReadonlyArray<{ label: string; slug: string }> = [
  { label: 'North Indian', slug: 'north-indian' },
  { label: 'South Indian', slug: 'south-indian' },
  { label: 'Biryani', slug: 'biryani' },
  { label: 'Chinese', slug: 'chinese' },
  { label: 'Street Food', slug: 'street-food' },
  { label: 'Desserts', slug: 'desserts' },
  { label: 'Healthy', slug: 'healthy' },
  { label: 'Seafood', slug: 'seafood' },
];

function shortestCircularOffset(index: number, current: number, count: number): number {
  let diff = index - current;
  while (diff > count / 2) diff -= count;
  while (diff < -count / 2) diff += count;
  return diff;
}

export interface CurvedFoodCarouselProps {
  slides?: readonly CarouselDishSlide[];
}

/**
 * Motion 1: Curved 3D perspective food carousel driven by a single shared
 * continuous damped progress value. Zero WebGL, GPU transform/opacity only,
 * drag/swipe + magnetic snap, keyboard arrows, autoplay with hover pause,
 * and full prefers-reduced-motion compliance.
 */
export function CurvedFoodCarousel({
  slides = SIGNATURE_CAROUSEL_SLIDES,
}: CurvedFoodCarouselProps) {
  const count = slides.length;
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const sectionRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const progressRef = useRef(0);
  const targetRef = useRef(0);
  const dragRef = useRef<{ active: boolean; startX: number; startTarget: number; moved: boolean }>({
    active: false,
    startX: 0,
    startTarget: 0,
    moved: false,
  });
  const reducedRef = useRef(false);

  const applyArcTransforms = useCallback(
    (progress: number, isNarrow: boolean) => {
      const spacingX = isNarrow ? 215 : 310;
      const depthZ = isNarrow ? 150 : 220;
      const curveY = isNarrow ? 18 : 26;

      for (let i = 0; i < count; i += 1) {
        const el = cardRefs.current[i];
        if (!el) continue;

        const d = shortestCircularOffset(i, progress, count);
        const absD = Math.abs(d);

        if (absD > 3.15) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          el.style.zIndex = '0';
          el.style.transform = 'translate3d(-50%, -50%, -600px) scale(0.55)';
          continue;
        }

        const tx = d * spacingX * (1 - Math.min(absD, 3) * 0.085);
        const tz = -absD * absD * (depthZ * 0.36);
        const ty = Math.pow(absD, 1.55) * curveY;
        const rotY = Math.max(-44, Math.min(44, -d * 21));
        const scale = Math.max(0.62, 1 - absD * 0.16);
        const opacity = absD > 2.35 ? Math.max(0, 1 - (absD - 2.35) / 0.8) : 1;
        const brightness = Math.max(0.42, 1 - absD * 0.24);
        const zIndex = Math.round(100 - absD * 20);

        el.style.zIndex = String(zIndex);
        el.style.opacity = opacity.toFixed(3);
        el.style.filter = absD < 0.08 ? 'none' : `brightness(${brightness.toFixed(3)})`;
        el.style.pointerEvents = absD <= 2.3 ? 'auto' : 'none';
        el.style.transform = `translate3d(calc(-50% + ${tx.toFixed(1)}px), calc(-50% + ${ty.toFixed(1)}px), ${tz.toFixed(1)}px) rotateY(${rotY.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
      }
    },
    [count],
  );

  useEffect(() => {
    const mq =
      typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    reducedRef.current = Boolean(mq?.matches);

    let rafId = 0;
    let lastWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;

    const tick = () => {
      const diff = targetRef.current - progressRef.current;
      if (reducedRef.current || Math.abs(diff) < 0.0015) {
        progressRef.current = targetRef.current;
      } else {
        progressRef.current += diff * (dragRef.current.active ? 0.26 : 0.11);
      }

      const wrapped = ((progressRef.current % count) + count) % count;
      applyArcTransforms(wrapped, lastWidth < 768);
      rafId = requestAnimationFrame(tick);
    };

    const onResize = () => {
      lastWidth = window.innerWidth;
    };

    window.addEventListener('resize', onResize, { passive: true });
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [applyArcTransforms, count]);

  const stepBy = useCallback(
    (delta: number) => {
      targetRef.current += delta;
      const idx = ((Math.round(targetRef.current) % count) + count) % count;
      setActiveIndex(idx);
    },
    [count],
  );

  const jumpTo = useCallback(
    (index: number) => {
      const currentWrapped = ((targetRef.current % count) + count) % count;
      const delta = shortestCircularOffset(index, currentWrapped, count);
      targetRef.current += delta;
      setActiveIndex(index);
    },
    [count],
  );

  // Subtle autoplay (pauses on hover, focus, drag, or reduced motion)
  useEffect(() => {
    if (paused || reducedRef.current) return;
    const id = window.setInterval(() => {
      if (!dragRef.current.active && document.visibilityState === 'visible') {
        stepBy(1);
      }
    }, 4600);
    return () => window.clearInterval(id);
  }, [paused, stepBy]);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startTarget: targetRef.current,
      moved: false,
    };
    setPaused(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 6) {
      dragRef.current.moved = true;
    }
    const sensitivity = window.innerWidth < 768 ? 220 : 300;
    targetRef.current = dragRef.current.startTarget - dx / sensitivity;
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const snapped = Math.round(targetRef.current);
    targetRef.current = snapped;
    const idx = ((snapped % count) + count) % count;
    setActiveIndex(idx);
    dragRef.current.active = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setPaused(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepBy(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepBy(1);
    }
  };

  const activeSlide = slides[activeIndex] ?? slides[0];

  return (
    <section
      ref={sectionRef}
      id="showcase"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      aria-label="Signature dishes 3D showcase"
      className="relative scroll-mt-20 overflow-hidden border-t border-[rgba(242,238,232,0.08)] bg-[#120F0C] py-20 outline-none sm:py-28"
    >
      {/* Warm ambient radial stage glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 58% 48% at 50% 56%, rgba(192,122,88,0.16) 0%, rgba(18,15,12,0) 72%)',
        }}
      />

      {/* Editorial Heading */}
      <div className="relative z-10 mx-auto max-w-4xl px-6 text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-[#C07A58]">
          Signature Table
        </p>
        <h2 className="mt-3 text-[clamp(2rem,4.6vw,3.6rem)] font-medium leading-[1.06] tracking-[-0.03em] text-[#F2EEE8]">
          Your cravings. Your AI.{' '}
          <span className="text-[#C07A58]">Your next favourite meal.</span>
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#8E8277] sm:text-[15px]">
          Drag, swipe, or step through freshly photographed classics from our verified catalog of
          120 kitchens and 3,000 dishes.
        </p>
      </div>

      {/* Curved 3D Arc Stage */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative mx-auto mt-10 h-[320px] w-full max-w-[1440px] cursor-grab select-none touch-pan-y active:cursor-grabbing sm:mt-12 sm:h-[400px]"
        style={{ perspective: '1300px', transformStyle: 'preserve-3d' }}
      >
        {slides.map((slide, i) => {
          const isActive = i === activeIndex;
          return (
            <div
              key={slide.id}
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
              onClick={() => {
                if (!dragRef.current.moved && !isActive) {
                  jumpTo(i);
                }
              }}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${count}: ${slide.name}`}
              aria-current={isActive ? 'true' : undefined}
              className="absolute top-1/2 left-1/2 w-[250px] overflow-hidden rounded-2xl border bg-[#1A1612] shadow-[0_28px_70px_rgba(0,0,0,0.65)] will-change-transform sm:w-[360px]"
              style={{
                borderColor: isActive
                  ? 'rgba(242,201,178,0.42)'
                  : 'rgba(242,238,232,0.12)',
                aspectRatio: '4 / 3',
                backfaceVisibility: 'hidden',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={slide.imageSrc}
                alt={slide.imageAlt}
                draggable={false}
                className="h-full w-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#120F0C]/90 via-[#120F0C]/35 to-transparent"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#F2C9B2]">
                    {slide.cuisine}
                  </p>
                  <p className="mt-0.5 text-base font-medium leading-tight text-[#F5EFE7] sm:text-lg">
                    {slide.name}
                  </p>
                </div>
                <span className="text-[10px] tabular-nums text-[#F2EEE8]/65">
                  0{i + 1}
                </span>
              </div>
            </div>
          );
        })}

        {/* Navigation Arrows */}
        <button
          type="button"
          onClick={() => stepBy(-1)}
          aria-label="Previous dish"
          className="absolute top-1/2 left-4 z-[150] flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[rgba(242,238,232,0.18)] bg-[#15120F]/75 text-[#F2EEE8] backdrop-blur-md transition-colors hover:border-[#C07A58] hover:text-[#F2C9B2] sm:left-8"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => stepBy(1)}
          aria-label="Next dish"
          className="absolute top-1/2 right-4 z-[150] flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[rgba(242,238,232,0.18)] bg-[#15120F]/75 text-[#F2EEE8] backdrop-blur-md transition-colors hover:border-[#C07A58] hover:text-[#F2C9B2] sm:right-8"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Active Dish Spotlight Caption & Action */}
      <div className="relative z-10 mx-auto mt-6 flex max-w-2xl flex-col items-center px-6 text-center">
        <p className="min-h-[1.4em] text-sm text-[#B8ABA0]">{activeSlide.note}</p>

        {/* Dot Indicators */}
        <div className="mt-4 flex items-center gap-2" role="tablist" aria-label="Choose featured dish">
          {slides.map((slide, i) => {
            const active = i === activeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Show ${slide.name}`}
                onClick={() => jumpTo(i)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  active
                    ? 'w-7 bg-[#C07A58]'
                    : 'w-1.5 bg-[rgba(242,238,232,0.22)] hover:bg-[rgba(242,238,232,0.45)]'
                }`}
              />
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href={activeSlide.href}
            className="inline-flex items-center gap-2 rounded-full bg-[#C07A58] px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#15120F] transition-colors hover:bg-[#D18A66]"
          >
            <span>Explore {activeSlide.cuisine}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link
            href="/suggestions"
            className="inline-flex items-center gap-2 rounded-full border border-[rgba(242,238,232,0.18)] bg-[#1D1915]/80 px-5 py-2.5 text-xs font-medium uppercase tracking-[0.14em] text-[#F2EEE8] transition-colors hover:border-[#C07A58]/60 hover:text-[#F2C9B2]"
          >
            Smart Suggestions
          </Link>
        </div>

        {/* Trending Cuisine Shortcuts */}
        <div className="mt-9 flex flex-wrap items-center justify-center gap-2">
          {TRENDING_CUISINES.map((c) => (
            <Link
              key={c.slug}
              href={`/restaurants?cuisine=${encodeURIComponent(c.slug)}`}
              className="rounded-full border border-[rgba(242,238,232,0.12)] bg-[#1A1612]/70 px-3.5 py-1.5 text-[11px] font-medium tracking-wide text-[#A89B8F] transition-colors hover:border-[#C07A58]/50 hover:text-[#F2EEE8]"
            >
              {c.label}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
