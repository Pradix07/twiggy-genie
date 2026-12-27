'use client';

import { useMemo, useRef, type MouseEvent } from 'react';

export interface BrandPalette {
  name: string;
  primary: string;
  highlight: string;
  depth: string;
  glow: string;
  ring: string;
  monogram: string;
}

/**
 * Curated warm culinary palettes derived deterministically per restaurant.
 * Strictly avoids generic blue/purple AI gradients.
 */
const BRAND_PALETTES: readonly Omit<BrandPalette, 'monogram'>[] = [
  {
    name: 'terracotta',
    primary: '#EA580C',
    highlight: '#FDBA74',
    depth: '#5C2206',
    glow: 'rgba(234, 88, 12, 0.28)',
    ring: 'rgba(253, 186, 116, 0.25)',
  },
  {
    name: 'saffron',
    primary: '#D97706',
    highlight: '#FDE68A',
    depth: '#5A3104',
    glow: 'rgba(217, 119, 6, 0.26)',
    ring: 'rgba(253, 230, 138, 0.24)',
  },
  {
    name: 'copper',
    primary: '#C07A58',
    highlight: '#F2C9B2',
    depth: '#4A2B1D',
    glow: 'rgba(192, 122, 88, 0.30)',
    ring: 'rgba(242, 201, 178, 0.25)',
  },
  {
    name: 'crimson-spice',
    primary: '#DC4A38',
    highlight: '#FCA5A5',
    depth: '#5B1A12',
    glow: 'rgba(220, 74, 56, 0.26)',
    ring: 'rgba(252, 165, 165, 0.22)',
  },
  {
    name: 'cardamom-gold',
    primary: '#B8893D',
    highlight: '#F3DFB4',
    depth: '#473313',
    glow: 'rgba(184, 137, 61, 0.26)',
    ring: 'rgba(243, 223, 180, 0.24)',
  },
  {
    name: 'burnt-sienna',
    primary: '#C85A32',
    highlight: '#F5C2A9',
    depth: '#4F200F',
    glow: 'rgba(200, 90, 50, 0.28)',
    ring: 'rgba(245, 194, 169, 0.24)',
  },
] as const;

/**
 * Name-specific editorial brand palettes for signature Twiggy Genie kitchens.
 */
const SIGNATURE_NAME_PALETTES: ReadonlyArray<{
  match: string;
  palette: Omit<BrandPalette, 'monogram'>;
}> = [
  {
    match: 'sweet express',
    palette: {
      name: 'saffron-caramel',
      primary: '#D97706',
      highlight: '#FDE68A',
      depth: '#5C2D05',
      glow: 'rgba(217, 119, 6, 0.30)',
      ring: 'rgba(253, 230, 138, 0.28)',
    },
  },
  {
    match: 'biryani hub',
    palette: {
      name: 'deep-copper',
      primary: '#C85A26',
      highlight: '#F3C4A4',
      depth: '#4A1E0A',
      glow: 'rgba(200, 90, 38, 0.30)',
      ring: 'rgba(243, 196, 164, 0.26)',
    },
  },
  {
    match: 'tiffin hub',
    palette: {
      name: 'ivory-terracotta',
      primary: '#C07A58',
      highlight: '#F5ECE0',
      depth: '#472819',
      glow: 'rgba(192, 122, 88, 0.26)',
      ring: 'rgba(245, 236, 224, 0.25)',
    },
  },
  {
    match: 'green express',
    palette: {
      name: 'olive-gold',
      primary: '#7D8A45',
      highlight: '#E7D39C',
      depth: '#2A3015',
      glow: 'rgba(125, 138, 69, 0.26)',
      ring: 'rgba(231, 211, 156, 0.24)',
    },
  },
  {
    match: 'chaat hub',
    palette: {
      name: 'chilli-copper',
      primary: '#C93B2B',
      highlight: '#F5B2A1',
      depth: '#4C130C',
      glow: 'rgba(201, 59, 43, 0.28)',
      ring: 'rgba(245, 178, 161, 0.24)',
    },
  },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function extractMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^\d+$/.test(w));
  if (words.length === 0) return name.slice(0, 2).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function getRestaurantBrandPalette(
  restaurantId: string,
  restaurantName: string,
  cuisineSlug: string,
): BrandPalette {
  const lower = restaurantName.trim().toLowerCase();
  const named = SIGNATURE_NAME_PALETTES.find((entry) => lower.includes(entry.match));
  if (named) {
    return {
      ...named.palette,
      monogram: extractMonogram(restaurantName),
    };
  }
  const idx = hashString(`${restaurantId}:${cuisineSlug}`) % BRAND_PALETTES.length;
  return {
    ...BRAND_PALETTES[idx],
    monogram: extractMonogram(restaurantName),
  };
}

export interface RestaurantHero3DProps {
  restaurantId: string;
  name: string;
  cuisineName: string;
  cuisineSlug: string;
  city: string;
  isOpen: boolean;
}

/**
 * Motion 2: Dimensional 3D typography wordmark hero built purely with CSS perspective,
 * layered extrusion shadows, warm lighting, SVG geometric orbit rings, and
 * zero-re-render pointer parallax driven via CSS custom properties on a DOM ref.
 */
export function RestaurantHero3D({
  restaurantId,
  name,
  cuisineName,
  cuisineSlug,
  city,
  isOpen,
}: RestaurantHero3DProps) {
  const palette = useMemo(
    () => getRestaurantBrandPalette(restaurantId, name, cuisineSlug),
    [restaurantId, name, cuisineSlug],
  );
  const stageRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const py = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    stage.style.setProperty('--tg-rx', `${(-py * 10).toFixed(2)}deg`);
    stage.style.setProperty('--tg-ry', `${(px * 12).toFixed(2)}deg`);
    stage.style.setProperty('--tg-gx', `${(50 + px * 18).toFixed(1)}%`);
    stage.style.setProperty('--tg-gy', `${(48 + py * 14).toFixed(1)}%`);
  };

  const handleMouseLeave = () => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.style.setProperty('--tg-rx', '0deg');
    stage.style.setProperty('--tg-ry', '0deg');
    stage.style.setProperty('--tg-gx', '50%');
    stage.style.setProperty('--tg-gy', '48%');
  };

  const extrudedShadow = [
    `0 1px 0 ${palette.depth}`,
    `0 2px 0 ${palette.depth}`,
    `0 3px 0 ${palette.depth}`,
    `0 4px 0 ${palette.depth}`,
    `0 5px 0 ${palette.depth}`,
    `0 6px 0 ${palette.depth}`,
    `0 7px 0 rgba(0,0,0,0.65)`,
    `0 16px 36px rgba(0,0,0,0.74)`,
    `0 0 42px ${palette.glow}`,
  ].join(', ');

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative flex min-h-[250px] w-full flex-col items-center justify-center overflow-hidden bg-[#120F0C] px-6 py-12 sm:min-h-[320px] sm:py-16"
      style={{
        perspective: '1150px',
        ['--tg-rx' as string]: '0deg',
        ['--tg-ry' as string]: '0deg',
        ['--tg-gx' as string]: '50%',
        ['--tg-gy' as string]: '48%',
      }}
    >
      {/* Pointer-tracked radial warm ambient spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          background: `radial-gradient(ellipse 65% 60% at var(--tg-gx, 50%) var(--tg-gy, 48%), ${palette.glow} 0%, rgba(18,15,12,0) 72%)`,
        }}
      />

      {/* Architectural SVG orbit lines */}
      <svg
        aria-hidden="true"
        viewBox="0 0 600 260"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
        preserveAspectRatio="xMidYMid slice"
      >
        <ellipse
          cx="300"
          cy="130"
          rx="238"
          ry="80"
          fill="none"
          stroke={palette.ring}
          strokeWidth="1"
          strokeDasharray="6 8"
          className="tg-orbit-slow"
        />
        <ellipse
          cx="300"
          cy="130"
          rx="186"
          ry="58"
          fill="none"
          stroke={palette.ring}
          strokeWidth="0.75"
        />
        <line
          x1="40"
          y1="210"
          x2="560"
          y2="210"
          stroke="rgba(242,238,232,0.08)"
          strokeWidth="1"
        />
      </svg>

      {/* Faint giant background monogram */}
      <span
        aria-hidden="true"
        className="pointer-events-none select-none text-[130px] font-black leading-none tracking-tighter opacity-[0.048] sm:text-[220px]"
        style={{ color: palette.highlight, position: 'absolute' }}
      >
        {palette.monogram}
      </span>

      {/* Floating 3D Wordmark Stage */}
      <div
        className="tg-float-3d relative z-10 flex max-w-full flex-col items-center text-center transition-transform duration-200 ease-out will-change-transform"
        style={{
          transformStyle: 'preserve-3d',
          transform: 'rotateX(var(--tg-rx, 0deg)) rotateY(var(--tg-ry, 0deg))',
        }}
      >
        <div
          className="mb-3 inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-[10px] font-semibold uppercase tracking-[0.28em]"
          style={{
            borderColor: palette.ring,
            backgroundColor: 'rgba(21,18,15,0.78)',
            color: palette.highlight,
            transform: 'translateZ(20px)',
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: isOpen ? '#34D399' : '#8E8277' }}
          />
          <span>{cuisineName}</span>
          <span aria-hidden="true" className="opacity-45">
            ·
          </span>
          <span>{city}</span>
        </div>

        <h1
          className="max-w-full break-words px-2 text-[clamp(2.2rem,6.2vw,4.9rem)] font-bold leading-[1.03] tracking-[-0.03em]"
          style={{
            color: '#F5EFE7',
            textShadow: extrudedShadow,
            transform: 'translateZ(42px)',
          }}
        >
          {name}
        </h1>

        <div
          aria-hidden="true"
          className="mt-4 h-[2px] w-28 rounded-full"
          style={{
            background: `linear-gradient(90deg, transparent, ${palette.primary}, ${palette.highlight}, ${palette.primary}, transparent)`,
            transform: 'translateZ(14px)',
          }}
        />
      </div>

      {/* Subtle bottom gradient blend into detail card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#1D1915] to-transparent"
      />
    </div>
  );
}

export interface RestaurantCardIdentityProps {
  restaurantId: string;
  name: string;
  cuisineName: string;
  cuisineSlug: string;
}

/**
 * Compact 3D branded marquee banner used on restaurant discovery cards so
 * every restaurant displays its own dimensional identity without stock photos.
 */
export function RestaurantCardIdentity({
  restaurantId,
  name,
  cuisineName,
  cuisineSlug,
}: RestaurantCardIdentityProps) {
  const palette = useMemo(
    () => getRestaurantBrandPalette(restaurantId, name, cuisineSlug),
    [restaurantId, name, cuisineSlug],
  );

  return (
    <div
      className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#13100D] px-4 text-center"
      style={{ perspective: '680px' }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          opacity: 0.85,
          background: `radial-gradient(ellipse 80% 75% at 50% 50%, ${palette.glow} 0%, rgba(19,16,13,0) 72%)`,
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute select-none text-[72px] font-black leading-none tracking-tighter opacity-[0.06]"
        style={{ color: palette.highlight }}
      >
        {palette.monogram}
      </span>
      <p
        className="relative z-10 line-clamp-2 text-lg font-bold leading-tight tracking-[-0.02em] text-[#F5EFE7] transition-transform duration-300 group-hover:scale-105 sm:text-xl"
        style={{
          textShadow: `0 1px 0 ${palette.depth}, 0 2px 0 ${palette.depth}, 0 3px 0 ${palette.depth}, 0 8px 18px rgba(0,0,0,0.68)`,
        }}
      >
        {name}
      </p>
      <span
        className="relative z-10 mt-1.5 text-[10px] font-medium uppercase tracking-[0.26em]"
        style={{ color: palette.highlight }}
      >
        {cuisineName}
      </span>
    </div>
  );
}
