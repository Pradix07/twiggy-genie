'use client';

import Lenis from 'lenis';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { CurvedFoodCarousel } from '@/components/landing/curved-food-carousel';

export interface GallerySlideData {
  id: string;
  eyebrow: string;
  titleLines: [string, string];
  valueLabel: string;
  valueDisplay: string;
  description: string;
  ctaLabel: string;
  href: string;
  imageSrc: string;
  imageAlt: string;
}

interface ProcessStageData {
  badge: string;
  eyebrowTop: string;
  eyebrowBottom: string;
  headingLines: [string, string];
  paragraph: string;
  bullets: [string, string, string];
  imageSrc: string;
  captionTop: string;
  captionBottom: string;
}

const PROCESS_STAGES: readonly ProcessStageData[] = [
  {
    badge: '01',
    eyebrowTop: 'Stage',
    eyebrowBottom: 'Discover',
    headingLines: ['It starts with cravings,', 'not guesswork.'],
    paragraph:
      'Browse 120 restaurants and 3,000 dishes by cuisine, price band, rating, and authoritative opening hours in Asia/Kolkata — including late-night overnight kitchens.',
    bullets: ['Live schedule checks', 'Canonical cuisines', 'Deterministic ETA'],
    imageSrc: '/images/cuisine-curry.jpg',
    captionTop: 'Twiggy Genie',
    captionBottom: 'Live discovery',
  },
  {
    badge: '02',
    eyebrowTop: 'Stage',
    eyebrowBottom: 'Filter',
    headingLines: ['Allergens and spice', 'checked first.'],
    paragraph:
      'Every dish carries structured vegetarian, egg, and Jain flags, spice intensity, and canonical allergen relations — never just free-text notes.',
    bullets: ['7 allergen exclusions', 'Veg, egg & Jain tags', 'Spice level limits'],
    imageSrc: '/images/cuisine-dosa.jpg',
    captionTop: 'Twiggy Genie',
    captionBottom: 'Safety verified',
  },
  {
    badge: '03',
    eyebrowTop: 'Stage',
    eyebrowBottom: 'Approve',
    headingLines: ['Every rupee previewed', 'before you place.'],
    paragraph:
      'Prices are stored as integer paise and verified against the live catalog before checkout. Nothing is ever placed without explicit human confirmation.',
    bullets: ['Authoritative INR totals', 'Single-use confirmations', 'High-value guard'],
    imageSrc: '/images/cuisine-pizza.jpg',
    captionTop: 'Twiggy Genie',
    captionBottom: 'Human approval',
  },
  {
    badge: '04',
    eyebrowTop: 'Stage',
    eyebrowBottom: 'Enjoy',
    headingLines: ['Tracked from kitchen', 'to final handover.'],
    paragraph:
      'Follow every state transition from placed to accepted, preparing, out for delivery, and delivered — with atomic idempotency protecting every order.',
    bullets: ['Full status history', 'Idempotent placement', 'Clean cancellation rules'],
    imageSrc: '/images/genie-noodles.jpg',
    captionTop: 'Twiggy Genie',
    captionBottom: 'End-to-end flow',
  },
];

const SCRAMBLE_GLYPHS = '!<>-_\\/[]{}=+*^?#ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function clamp(v: number, lo = 0, hi = 1): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function easeIO(x: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * x);
}

function smoothstep(x: number): number {
  return x * x * (3 - 2 * x);
}

function isSmallViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= 820 || window.innerHeight > window.innerWidth;
}

function SplitHeadline({
  line1,
  line2,
  line1Class,
  line2Class,
}: {
  line1: string;
  line2: string;
  line1Class: string;
  line2Class: string;
}) {
  return (
    <h1>
      <span className={line1Class}>
        {Array.from(line1).map((ch, idx) => (
          <span key={`l1-${idx}`} className="tg-ch" data-line="0" data-idx={idx}>
            {ch}
          </span>
        ))}
      </span>
      <span className={line2Class}>
        {Array.from(line2).map((ch, idx) => (
          <span key={`l2-${idx}`} className="tg-ch" data-line="1" data-idx={idx}>
            {ch}
          </span>
        ))}
      </span>
    </h1>
  );
}

export interface TwiggyExperienceProps {
  slides: GallerySlideData[];
  totalRestaurants: number;
  totalDishes: number;
  totalCuisines: number;
  usingLiveApi: boolean;
}

export function TwiggyExperience({
  slides,
  totalRestaurants,
  totalDishes,
  totalCuisines,
  usingLiveApi,
}: TwiggyExperienceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const sketchRef = useRef<HTMLImageElement | null>(null);
  const finishedRef = useRef<HTMLImageElement | null>(null);
  const scrimLRef = useRef<HTMLDivElement | null>(null);
  const cellsRef = useRef<HTMLCanvasElement | null>(null);
  const copyARef = useRef<HTMLDivElement | null>(null);
  const copyBRef = useRef<HTMLDivElement | null>(null);

  const galleryRef = useRef<HTMLElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const slideTxtRefs = useRef<Array<HTMLDivElement | null>>([]);
  const slideCardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const slideTitleRefs = useRef<Array<HTMLHeadingElement | null>>([]);
  const slideValRefs = useRef<Array<HTMLDivElement | null>>([]);
  const galProgRef = useRef<HTMLDivElement | null>(null);

  const stageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pcardRef = useRef<HTMLDivElement | null>(null);
  const pcardCapRef = useRef<HTMLDivElement | null>(null);

  const bandRef = useRef<HTMLElement | null>(null);
  const bandImgRef = useRef<HTMLDivElement | null>(null);
  const bandWashRef = useRef<HTMLDivElement | null>(null);

  const lenisRef = useRef<Lenis | null>(null);
  const activeSlideRef = useRef<number>(0);

  useEffect(() => {
    const copyAEl = copyARef.current;
    const copyBEl = copyBRef.current;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const prevRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    if (!window.location.hash) {
      window.scrollTo(0, 0);
    }

    // Smooth scroll with Lenis (disabled under reduced motion)
    let lenis: Lenis | null = null;
    if (!reduced) {
      try {
        lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 1 });
        lenisRef.current = lenis;
      } catch {
        lenis = null;
      }
    }

    // IntersectionObserver for Proof / Process / Band line masks and fade-ups
    const rootEl = rootRef.current;
    const ioTargets = rootEl ? Array.from(rootEl.querySelectorAll('.tg-rv, .tg-reveal')) : [];
    let observer: IntersectionObserver | null = null;
    if (reduced) {
      for (const el of ioTargets) el.classList.add('in');
    } else if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add('in');
              observer?.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.25 },
      );
      for (const el of ioTargets) observer.observe(el);
    }

    // Character blur timers helper
    const copyTimers = new WeakMap<HTMLElement, number[]>();
    const copyState = new WeakMap<HTMLElement, boolean>();

    const clearCopyTimers = (block: HTMLElement) => {
      const existing = copyTimers.get(block);
      if (existing) {
        for (const id of existing) window.clearTimeout(id);
      }
      copyTimers.set(block, []);
    };

    const charsIn = (block: HTMLElement | null, on: boolean) => {
      if (!block) return;
      if (copyState.get(block) === on) return;
      copyState.set(block, on);
      clearCopyTimers(block);

      const chars = Array.from(block.querySelectorAll<HTMLElement>('.tg-ch'));
      const fades = Array.from(block.querySelectorAll<HTMLElement>('.tg-fadeup'));

      if (reduced) {
        for (const el of chars) el.classList.toggle('in', on);
        for (const el of fades) el.classList.toggle('in', on);
        return;
      }

      if (!on) {
        for (const el of chars) el.classList.remove('in');
        for (const el of fades) el.classList.remove('in');
        return;
      }

      const ids: number[] = [];
      for (const el of chars) {
        const li = Number(el.dataset.line ?? '0');
        const idx = Number(el.dataset.idx ?? '0');
        ids.push(
          window.setTimeout(() => el.classList.add('in'), li * 30 + idx * 8),
        );
      }
      fades.forEach((el, k) => {
        ids.push(window.setTimeout(() => el.classList.add('in'), 120 + k * 120));
      });
      copyTimers.set(block, ids);
    };

    // Staggered vertical-bar load reveal (#cells)
    const cellsCanvas = cellsRef.current;
    const cellsCtx = cellsCanvas ? cellsCanvas.getContext('2d') : null;
    let introDone = reduced;
    let barStarted = false;
    let barStartMs = 0;
    let barFinished = reduced;
    const allTimeouts: number[] = [];

    const resizeCells = () => {
      if (!cellsCanvas) return;
      cellsCanvas.width = window.innerWidth;
      cellsCanvas.height = window.innerHeight;
    };

    const drawCells = (elapsedMs: number) => {
      if (!cellsCanvas || !cellsCtx) return;
      const W = cellsCanvas.width;
      const H = cellsCanvas.height;
      const small = isSmallViewport();
      const GC = small ? 5 : 10;
      const STAG = small ? 90 : 52;
      const BAR = 280;
      const DUR = (GC - 1) * STAG + BAR;

      cellsCtx.clearRect(0, 0, W, H);
      cellsCtx.fillStyle = '#F4EDE4';

      for (let c = 0; c < GC; c += 1) {
        const p = easeIO(clamp((elapsedMs - c * STAG) / BAR));
        if (p < 1) {
          const x0 = Math.round((c * W) / GC);
          const x1 = Math.round(((c + 1) * W) / GC);
          const y0 = Math.round(p * H);
          cellsCtx.fillRect(x0, y0, x1 - x0, H - y0);
        }
      }

      return DUR;
    };

    const startBarReveal = () => {
      if (barStarted || reduced || !cellsCanvas) return;
      barStarted = true;
      const small = isSmallViewport();
      const GC = small ? 5 : 10;
      const STAG = small ? 90 : 52;
      const BAR = 280;
      const DUR = (GC - 1) * STAG + BAR;

      allTimeouts.push(
        window.setTimeout(() => {
          barStartMs = performance.now();
        }, 150),
      );
      allTimeouts.push(
        window.setTimeout(() => {
          introDone = true;
        }, 150 + DUR - 250),
      );
      allTimeouts.push(
        window.setTimeout(() => {
          barFinished = true;
          if (cellsCanvas) cellsCanvas.style.display = 'none';
        }, 150 + DUR + 100),
      );
    };

    if (reduced) {
      if (cellsCanvas) cellsCanvas.style.display = 'none';
      charsIn(copyARef.current, true);
    } else {
      resizeCells();
      drawCells(0);
      const sketchImg = sketchRef.current;
      if (sketchImg && sketchImg.complete && sketchImg.naturalWidth > 0) {
        startBarReveal();
      } else if (sketchImg) {
        const onLoad = () => startBarReveal();
        sketchImg.addEventListener('load', onLoad, { once: true });
        allTimeouts.push(window.setTimeout(startBarReveal, 2500));
      } else {
        startBarReveal();
      }
    }

    // Glitch-scramble title & numeric value animation
    let activeSlideIdx = -1;
    let titleAnimRaf = 0;
    let valAnimRaf = 0;

    const triggerSlideEffects = (idx: number) => {
      if (idx === activeSlideIdx || !slides[idx]) return;
      activeSlideIdx = idx;
      activeSlideRef.current = idx;

      const titleEl = slideTitleRefs.current[idx];
      const valEl = slideValRefs.current[idx];
      const targetTitle = `${slides[idx].titleLines[0]}\n${slides[idx].titleLines[1]}`;
      const targetVal = slides[idx].valueDisplay;

      if (reduced) {
        if (titleEl) {
          titleEl.textContent = targetTitle;
          titleEl.style.textShadow = '';
        }
        if (valEl) valEl.textContent = targetVal;
        return;
      }

      if (titleAnimRaf) cancelAnimationFrame(titleAnimRaf);
      if (valAnimRaf) cancelAnimationFrame(valAnimRaf);

      const startT = performance.now();
      const totalChars = targetTitle.length;
      const tickTitle = (now: number) => {
        const k = clamp((now - startT) / 340);
        if (titleEl) {
          if (k >= 1) {
            titleEl.textContent = targetTitle;
            titleEl.style.textShadow = '';
          } else {
            let out = '';
            for (let i = 0; i < totalChars; i += 1) {
              const ch = targetTitle[i];
              if (ch === '\n' || ch === ' ') {
                out += ch;
              } else if (i / totalChars < k * 1.15 - 0.1) {
                out += ch;
              } else {
                out += SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
              }
            }
            titleEl.textContent = out;
            titleEl.style.textShadow = `${((1 - k) * 3).toFixed(2)}px 0 rgba(242,238,232,.35)`;
          }
        }
        if (k < 1) {
          titleAnimRaf = requestAnimationFrame(tickTitle);
        }
      };
      titleAnimRaf = requestAnimationFrame(tickTitle);

      const startV = performance.now();
      const tickVal = (now: number) => {
        const k = clamp((now - startV) / 1000);
        if (valEl) {
          if (k >= 1) {
            valEl.textContent = targetVal;
          } else {
            let out = '';
            for (let i = 0; i < targetVal.length; i += 1) {
              const ch = targetVal[i];
              if (!/\d/.test(ch) || i / Math.max(1, targetVal.length) < k) {
                out += ch;
              } else {
                out += String(Math.floor(Math.random() * 10));
              }
            }
            valEl.textContent = out;
          }
        }
        if (k < 1) {
          valAnimRaf = requestAnimationFrame(tickVal);
        }
      };
      valAnimRaf = requestAnimationFrame(tickVal);
    };

    // Process wipe state
    let activeStage = 0;
    const wipeTimeoutIds: number[] = [];

    const applyStageWipe = (idx: number) => {
      if (idx === activeStage) return;
      activeStage = idx;
      const card = pcardRef.current;
      const cap = pcardCapRef.current;
      const st = PROCESS_STAGES[idx];
      if (!card || !st) return;

      if (cap) {
        cap.innerHTML = '';
        const l1 = document.createElement('div');
        l1.textContent = st.captionTop;
        const l2 = document.createElement('div');
        l2.textContent = st.captionBottom;
        cap.appendChild(l1);
        cap.appendChild(l2);
      }

      const lay = document.createElement('div');
      lay.className = reduced ? 'tg-lay' : 'tg-lay wipe';
      lay.style.backgroundImage = `url(${st.imageSrc})`;
      card.appendChild(lay);

      if (reduced) {
        const existing = Array.from(card.querySelectorAll('.tg-lay'));
        for (const el of existing.slice(0, -1)) el.remove();
        return;
      }

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          lay.classList.add('go');
        });
      });

      const tid = window.setTimeout(() => {
        const existing = Array.from(card.querySelectorAll('.tg-lay'));
        for (const el of existing.slice(0, -1)) el.remove();
      }, 420);
      wipeTimeoutIds.push(tid);
    };

    // Per-frame animation callbacks
    let heroPShow = 0;
    let lastTs = performance.now();

    const heroFrame = (now: number) => {
      if (barStartMs > 0 && !barFinished) {
        drawCells(now - barStartMs);
      }

      const heroEl = heroRef.current;
      if (!heroEl) return;
      const rect = heroEl.getBoundingClientRect();
      const vh = window.innerHeight;
      if (rect.bottom < 0 || rect.top > vh) return;

      const maxScroll = Math.max(1, rect.height - vh);
      const raw = clamp(-rect.top / maxScroll);
      const heroP = clamp(raw / 0.82);

      const dt = clamp((now - lastTs) / 1000, 0, 0.05);
      lastTs = now;
      if (reduced) {
        heroPShow = heroP;
      } else {
        heroPShow += (heroP - heroPShow) * (1 - Math.exp(-9 * dt));
        if (Math.abs(heroP - heroPShow) < 0.001) heroPShow = heroP;
      }

      const buildMix = smoothstep(clamp((heroPShow - 0.14) / 0.42));
      const glideMix = smoothstep(clamp((heroPShow - 0.42) / 0.58));
      const small = isSmallViewport();

      const sketchEl = sketchRef.current;
      const finishedEl = finishedRef.current;
      if (sketchEl) {
        const sketchScale = 1 + buildMix * 0.05;
        const sketchX = small ? 0 : -glideMix * 6;
        sketchEl.style.opacity = String(1 - buildMix);
        sketchEl.style.transform = `translate3d(${sketchX.toFixed(2)}%, 0, 0) scale(${sketchScale.toFixed(4)})`;
        sketchEl.style.objectPosition = small ? '74% 50%' : '72% 50%';
      }

      if (finishedEl) {
        const finScale = 1.05 - glideMix * 0.05;
        const finX = small ? 0 : (1 - glideMix) * 5;
        finishedEl.style.opacity = String(buildMix);
        finishedEl.style.transform = `translate3d(${finX.toFixed(2)}%, 0, 0) scale(${finScale.toFixed(4)})`;
        finishedEl.style.objectPosition = small
          ? `${(64 - glideMix * 32).toFixed(1)}% 50%`
          : '34% 50%';
      }

      const scrimLEl = scrimLRef.current;
      if (scrimLEl) {
        const sOp = 1 - clamp((heroPShow - 0.18) / 0.34);
        scrimLEl.style.opacity = sOp.toFixed(3);
      }

      const copyA = copyARef.current;
      const copyB = copyBRef.current;
      if (copyA) {
        const a = 1 - clamp((heroP - 0.47) / 0.09);
        copyA.style.opacity = a.toFixed(3);
        copyA.style.filter = a < 1 ? `blur(${((1 - a) * 6).toFixed(2)}px)` : '';
        if (introDone && heroP < 0.44) {
          charsIn(copyA, true);
        } else if (heroP > 0.56) {
          charsIn(copyA, false);
        }
      }

      if (copyB) {
        const showB = heroP > 0.58;
        copyB.classList.toggle('on', showB);
        charsIn(copyB, showB);
      }
    };

    const galleryFrame = () => {
      const galEl = galleryRef.current;
      if (!galEl) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const small = isSmallViewport();
      const count = slides.length;
      const pitch = small ? vw : vw * 0.8;
      const travel = pitch * Math.max(0, count - 1);
      const targetHeight = Math.round((vh + travel) * (small ? 1.1 : 1));
      if (Math.abs(galEl.offsetHeight - targetHeight) > 2) {
        galEl.style.height = `${targetHeight}px`;
      }

      const rect = galEl.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > vh) return;

      const maxScroll = Math.max(1, rect.height - vh);
      const p = clamp(-rect.top / maxScroll);
      const x = -p * travel;
      const rest = small ? vw / 2 : vw * 0.63;

      for (let i = 0; i < count; i += 1) {
        const slideEl = slideRefs.current[i];
        if (!slideEl) continue;
        const slideX = i * pitch + x;
        slideEl.style.transform = `translate3d(${slideX.toFixed(1)}px, 0, 0)`;

        const txtEl = slideTxtRefs.current[i];
        if (txtEl) {
          const op = clamp(1 - (Math.abs(slideX) / Math.max(1, pitch)) * 1.1, 0.12, 1);
          txtEl.style.opacity = op.toFixed(3);
        }

        const cardEl = slideCardRefs.current[i];
        if (cardEl) {
          const cardRect = cardEl.getBoundingClientRect();
          const cl = cardRect.left + cardRect.width / 2;
          const d = (cl - rest) / Math.max(1, vw);
          const rot = clamp(d < 0 ? d * 120 : d * 70, -62, 32);
          cardEl.style.transformOrigin = d < 0 ? '100% 50%' : '0% 50%';
          cardEl.style.transform = `perspective(${(vw * 0.9).toFixed(0)}px) rotateY(${rot.toFixed(2)}deg)`;
        }
      }

      if (galProgRef.current) {
        galProgRef.current.style.width = `${(p * 100).toFixed(2)}%`;
      }

      const mid = vh / 2;
      if (rect.top <= mid && rect.bottom >= mid) {
        const nearest = Math.round(p * Math.max(0, count - 1));
        triggerSlideEffects(clamp(nearest, 0, count - 1));
      }
    };

    const processFrame = () => {
      const stages = stageRefs.current;
      const vh = window.innerHeight;
      const small = isSmallViewport();
      const targetY = small ? vh * 0.7 : vh * 0.5;
      let bestIdx = activeStage;
      let bestDist = Infinity;

      for (let i = 0; i < stages.length; i += 1) {
        const el = stages[i];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const center = small ? r.top + vh * 0.25 : r.top + r.height / 2;
        const dist = Math.abs(center - targetY);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      if (bestIdx !== activeStage) {
        applyStageWipe(bestIdx);
      }
    };

    const bandFrame = () => {
      const bandEl = bandRef.current;
      if (!bandEl) return;
      const rect = bandEl.getBoundingClientRect();
      const vh = window.innerHeight;
      if (rect.bottom < 0 || rect.top > vh) return;

      if (bandImgRef.current) {
        bandImgRef.current.style.transform = `translate3d(0, ${(rect.top * 0.05).toFixed(1)}px, 0)`;
      }
      if (bandWashRef.current) {
        const washOp = 0.55 * (1 - clamp((vh - rect.top) / (vh * 0.75)));
        bandWashRef.current.style.opacity = washOp.toFixed(3);
      }
    };

    const onResize = () => {
      if (!barFinished) resizeCells();
      galleryFrame();
    };
    window.addEventListener('resize', onResize, { passive: true });

    let rafId = 0;
    const loop = (now: number) => {
      try {
        lenis?.raf(now);
      } catch {
        // Keep main loop alive
      }
      try {
        heroFrame(now);
      } catch {
        // Keep main loop alive
      }
      try {
        galleryFrame();
      } catch {
        // Keep main loop alive
      }
      try {
        processFrame();
      } catch {
        // Keep main loop alive
      }
      try {
        bandFrame();
      } catch {
        // Keep main loop alive
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      if (titleAnimRaf) cancelAnimationFrame(titleAnimRaf);
      if (valAnimRaf) cancelAnimationFrame(valAnimRaf);
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      for (const id of allTimeouts) window.clearTimeout(id);
      for (const id of wipeTimeoutIds) window.clearTimeout(id);
      if (copyAEl) clearCopyTimers(copyAEl);
      if (copyBEl) clearCopyTimers(copyBEl);
      lenis?.destroy();
      lenisRef.current = null;
      window.history.scrollRestoration = prevRestoration;
    };
  }, [slides]);

  const scrollToSlide = (delta: -1 | 1) => {
    const galEl = galleryRef.current;
    if (!galEl || slides.length <= 1) return;
    const nextIdx = clamp(activeSlideRef.current + delta, 0, slides.length - 1);
    const maxScroll = Math.max(1, galEl.offsetHeight - window.innerHeight);
    const galTop = galEl.getBoundingClientRect().top + window.scrollY;
    const targetY = galTop + (nextIdx / (slides.length - 1)) * maxScroll;

    if (lenisRef.current) {
      lenisRef.current.scrollTo(targetY, { duration: 1.1 });
    } else {
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    }
  };

  return (
    <div ref={rootRef} className="bg-[#15120F]">
      {/* 1. Pinned Hero (#hero) */}
      <section id="hero" ref={heroRef} className="tg-hero" aria-label="Twiggy Genie hero">
        <div className="tg-hero-stick">
          <div className="tg-hero-media">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={sketchRef}
              id="heroPlate"
              src="/images/hero-sketch.jpg"
              alt="Architectural sepia pencil-and-wash sketch of a steaming copper handi of Hyderabadi biryani"
              className="tg-hero-layer"
              style={{ objectPosition: '72% 50%' }}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={finishedRef}
              id="heroFinished"
              src="/images/hero-finished.jpg"
              alt="Finished warm-lit matte black bowl and brushed copper handi of Hyderabadi biryani with raita"
              className="tg-hero-layer"
              style={{ opacity: 0, objectPosition: '34% 50%' }}
            />
            <div ref={scrimLRef} className="tg-hero-scrim-l" />
            <div className="tg-hero-scrim-b" />
          </div>

          <canvas ref={cellsRef} id="cells" className="tg-cells" aria-hidden="true" />

          {/* Copy A (shown at top, left side) */}
          <div ref={copyARef} className="tg-copy">
            <p className="tg-copy-sub tg-fadeup">
              Curated dining, built for effortless ordering. Verified schedules, allergen-safe
              menus, and transparent INR pricing.
            </p>
            <SplitHeadline
              line1="Curated flavors"
              line2="crafted to order —"
              line1Class="tg-l1"
              line2Class="tg-l2"
            />
          </div>

          {/* Copy B (shown at end of scroll, right side) */}
          <div ref={copyBRef} className="tg-copy tg-copy-b">
            <p className="tg-copy-sub tg-fadeup">
              From first craving to final handover, Genie checks every kitchen schedule, allergen,
              and rupee before you approve.
            </p>
            <SplitHeadline
              line1="— and every meal"
              line2="approved by you."
              line1Class="tg-l1"
              line2Class="tg-l2"
            />
            <div className="tg-copy-cta tg-fadeup">
              <Link href="/restaurants" className="tg-btn-ink">
                Explore restaurants
              </Link>
              <a href="#gallery" className="tg-link-muted">
                See featured
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Proof Section (#proof) */}
      <section id="proof" className="tg-proof">
        <div className="tg-proof-top">
          <h2 className="tg-rv">
            <span className="tg-ln">
              <span>Verified, allergen-safe,</span>
            </span>
            <span className="tg-ln">
              <span className="tg-dim">
                and ready <span className="tg-acc">tonight.</span>
              </span>
            </span>
          </h2>
          <p className="tg-proof-copy tg-fadeup tg-reveal" style={{ transitionDelay: '0.1s' }}>
            A live catalog built from authoritative operating schedules, structured allergen
            records, and server-verified INR pricing. Every restaurant is real, every menu is
            checked.
          </p>
        </div>

        <div className="tg-stats">
          <div className="tg-stat tg-fadeup tg-reveal" style={{ transitionDelay: '0.15s' }}>
            <b>{totalRestaurants.toLocaleString('en-IN')}</b>
            <span>Partner restaurants</span>
          </div>
          <div className="tg-stat tg-fadeup tg-reveal" style={{ transitionDelay: '0.23s' }}>
            <b>{totalDishes.toLocaleString('en-IN')}</b>
            <span>Curated dishes</span>
          </div>
          <div className="tg-stat tg-fadeup tg-reveal" style={{ transitionDelay: '0.31s' }}>
            <b>{totalCuisines}</b>
            <span>Canonical cuisines</span>
          </div>
          <div className="tg-stat tg-fadeup tg-reveal" style={{ transitionDelay: '0.39s' }}>
            <b>100%</b>
            <span>Human-approved</span>
          </div>
        </div>
      </section>

      {/* 2b. Curved 3D Signature Food Showcase Carousel */}
      <CurvedFoodCarousel />

      {/* 3. Pinned 3D Horizontal Gallery (#gallery) */}
      <section
        id="gallery"
        ref={galleryRef}
        className="tg-gallery"
        aria-label={usingLiveApi ? 'Featured live restaurants' : 'Featured cuisines'}
      >
        <div className="tg-gallery-stick">
          <div className="tg-gallery-track">
            {slides.map((slide, i) => (
              <div
                key={slide.id}
                ref={(el) => {
                  slideRefs.current[i] = el;
                }}
                className="tg-slide"
              >
                <div
                  ref={(el) => {
                    slideTxtRefs.current[i] = el;
                  }}
                  className="tg-slide-txt"
                >
                  <div className="tg-eyebrow">{slide.eyebrow}</div>
                  <h3
                    ref={(el) => {
                      slideTitleRefs.current[i] = el;
                    }}
                  >
                    {`${slide.titleLines[0]}\n${slide.titleLines[1]}`}
                  </h3>
                  <hr />
                  <div className="tg-eyebrow">{slide.valueLabel}</div>
                  <div
                    ref={(el) => {
                      slideValRefs.current[i] = el;
                    }}
                    className="tg-slide-val"
                  >
                    {slide.valueDisplay}
                  </div>
                  <p className="tg-slide-desc">{slide.description}</p>
                  <Link href={slide.href} className="tg-slide-more">
                    {slide.ctaLabel} →
                  </Link>
                </div>

                <div
                  ref={(el) => {
                    slideCardRefs.current[i] = el;
                  }}
                  className="tg-slide-card"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={slide.imageSrc} alt={slide.imageAlt} />
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => scrollToSlide(-1)}
            aria-label="Previous slide"
            className="tg-gal-arrow tg-gal-prev"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M12.5 4 6.5 10l6 6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => scrollToSlide(1)}
            aria-label="Next slide"
            className="tg-gal-arrow tg-gal-next"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M7.5 4l6 6-6 6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <div className="tg-gal-prog" aria-hidden="true">
            <div ref={galProgRef} className="tg-gal-prog-bar" />
          </div>
        </div>
      </section>

      {/* 4. Four-Stage Sticky Process (#process) */}
      <section id="process" className="tg-process">
        <div className="tg-proc-intro">
          <h2 className="tg-rv">
            <span className="tg-ln">
              <span>From craving to table,</span>
            </span>
            <span className="tg-ln">
              <span className="tg-dim">
                one careful <span className="tg-acc">stage at a time.</span>
              </span>
            </span>
          </h2>
          <p className="tg-fadeup tg-reveal" style={{ transitionDelay: '0.1s' }}>
            Every order passes through authoritative schedule checks, allergen filtering, live INR
            pricing preview, and explicit human confirmation.
          </p>
        </div>

        <div className="tg-proc">
          <div>
            {PROCESS_STAGES.map((stage, i) => (
              <div
                key={stage.badge}
                ref={(el) => {
                  stageRefs.current[i] = el;
                }}
                className="tg-stage"
              >
                <div className="tg-stage-badge tg-fadeup tg-reveal">
                  <b>{stage.badge}</b>
                  <span className="tg-eyebrow">
                    {stage.eyebrowTop} / {stage.eyebrowBottom}
                  </span>
                </div>
                <h3 className="tg-rv">
                  <span className="tg-ln">
                    <span>{stage.headingLines[0]}</span>
                  </span>
                  <span className="tg-ln">
                    <span>{stage.headingLines[1]}</span>
                  </span>
                </h3>
                <p className="tg-fadeup tg-reveal" style={{ transitionDelay: '0.1s' }}>
                  {stage.paragraph}
                </p>
                <ul className="tg-stage-list tg-fadeup tg-reveal" style={{ transitionDelay: '0.18s' }}>
                  {stage.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="tg-pcol">
            <div ref={pcardRef} className="tg-pcard">
              <div
                className="tg-lay"
                style={{ backgroundImage: `url(${PROCESS_STAGES[0].imageSrc})` }}
              />
              <div ref={pcardCapRef} className="tg-pcard-cap">
                <div>{PROCESS_STAGES[0].captionTop}</div>
                <div>{PROCESS_STAGES[0].captionBottom}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Sand Strip & Parallax Band (#band) */}
      <div className="tg-strip" aria-hidden="true" />
      <section id="band" ref={bandRef} className="tg-band">
        <div
          ref={bandImgRef}
          className="tg-band-img"
          style={{ backgroundImage: 'url(/images/band-table.jpg)' }}
        />
        <div className="tg-band-shade" />
        <div ref={bandWashRef} className="tg-band-wash" style={{ opacity: 0.55 }} />

        <h2 className="tg-rv">
          <span className="tg-ln">
            <span>Twiggy Genie</span>
          </span>
          <span className="tg-ln">
            <span>Built for better dining</span>
          </span>
        </h2>

        <div className="tg-band-stat tg-fadeup tg-reveal" style={{ transitionDelay: '0.15s' }}>
          <b>{totalDishes.toLocaleString('en-IN')}</b>
          <span>Curated dishes</span>
        </div>
      </section>
    </div>
  );
}
