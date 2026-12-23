/**
 * Formatting helpers for Twiggy Genie.
 * Authoritative monetary values from apps/api are integer paise (₹1 = 100 paise).
 */

export function formatPaiseToInr(paise: number, options?: { decimals?: boolean }): string {
  const safePaise = Number.isFinite(paise) ? paise : 0;
  const inr = safePaise / 100;
  const hasFraction = Math.round(safePaise) % 100 !== 0;
  const showDecimals = options?.decimals ?? hasFraction;

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(inr);
}

export function formatPriceBand(priceBand: number): string {
  const clamped = Math.max(1, Math.min(3, Math.trunc(priceBand || 1)));
  return '₹'.repeat(clamped);
}

export function formatRating(rating: number): string {
  if (!Number.isFinite(rating)) return '—';
  return rating.toFixed(1);
}

export function formatEtaLabel(
  totalEtaMinutes: number | null,
  estimatedPrepMinutes: number | null,
): string {
  if (totalEtaMinutes !== null && Number.isFinite(totalEtaMinutes)) {
    const low = Math.max(5, Math.round(totalEtaMinutes - 5));
    const high = Math.round(totalEtaMinutes + 5);
    return `${low}–${high} min`;
  }
  if (estimatedPrepMinutes !== null && Number.isFinite(estimatedPrepMinutes)) {
    return `~${Math.round(estimatedPrepMinutes)} min prep`;
  }
  return 'ETA unavailable';
}

const CUISINE_IMAGE_MAP: Record<string, string> = {
  'north-indian': '/images/cuisine-curry.jpg',
  'south-indian': '/images/cuisine-dosa.jpg',
  biryani: '/images/hero-biryani.jpg',
  chinese: '/images/genie-noodles.jpg',
  asian: '/images/genie-noodles.jpg',
  italian: '/images/cuisine-pizza.jpg',
  pizza: '/images/cuisine-pizza.jpg',
  tandoori: '/images/cuisine-tandoori.jpg',
  mughlai: '/images/cuisine-tandoori.jpg',
  'street-food': '/images/cuisine-tandoori.jpg',
  desserts: '/images/cuisine-dosa.jpg',
};

const CUISINE_IMAGE_POOL = [
  '/images/cuisine-curry.jpg',
  '/images/cuisine-pizza.jpg',
  '/images/genie-noodles.jpg',
  '/images/cuisine-tandoori.jpg',
  '/images/cuisine-dosa.jpg',
  '/images/hero-biryani.jpg',
] as const;

/**
 * Maps a restaurant's canonical cuisine slug deterministically to a local
 * high-resolution food photograph (zero unreliable external image URLs).
 */
export function getLocalCuisineImage(cuisineSlug?: string | null, index = 0): string {
  if (cuisineSlug) {
    const normalized = cuisineSlug.trim().toLowerCase();
    if (CUISINE_IMAGE_MAP[normalized]) {
      return CUISINE_IMAGE_MAP[normalized];
    }
  }
  return CUISINE_IMAGE_POOL[Math.abs(index) % CUISINE_IMAGE_POOL.length];
}

/**
 * Assigns distinct local food photographs to a list of restaurants so featured
 * grids avoid adjacent duplicates even when top-rated restaurants share a cuisine.
 */
export function pickUniqueCuisineImages(cuisineSlugs: Array<string | null | undefined>): string[] {
  const usedInWindow = new Set<string>();
  return cuisineSlugs.map((slug, index) => {
    if (usedInWindow.size >= CUISINE_IMAGE_POOL.length) {
      usedInWindow.clear();
    }
    const preferred = getLocalCuisineImage(slug, index);
    if (!usedInWindow.has(preferred)) {
      usedInWindow.add(preferred);
      return preferred;
    }
    const unused = CUISINE_IMAGE_POOL.find((img) => !usedInWindow.has(img));
    const chosen = unused ?? CUISINE_IMAGE_POOL[index % CUISINE_IMAGE_POOL.length];
    usedInWindow.add(chosen);
    return chosen;
  });
}

export function cn(...classes: Array<string | undefined | null | false>): string {
  return classes.filter(Boolean).join(' ');
}
