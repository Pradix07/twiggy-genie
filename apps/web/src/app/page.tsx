import {
  TwiggyExperience,
  type GallerySlideData,
} from '@/components/landing/twiggy-experience';
import { fetchCuisines, fetchRestaurants } from '@/lib/api-client';
import { formatPriceBand, formatRating, pickUniqueCuisineImages } from '@/lib/format';

export const dynamic = 'force-dynamic';

const OFFLINE_FALLBACK_SLIDES: GallerySlideData[] = [
  {
    id: 'pillar-biryani',
    eyebrow: 'Cuisine 01 / 04',
    titleLines: ['Hyderabadi', 'Biryani'],
    valueLabel: 'Verified catalog',
    valueDisplay: '25 / kitchen',
    description:
      'Explore slow-cooked regional kitchens filtered by spice intensity, allergen exclusions, and authoritative live operating hours.',
    ctaLabel: 'Browse restaurants',
    href: '/restaurants',
    imageSrc: '/images/hero-biryani.jpg',
    imageAlt: 'Aromatic Hyderabadi biryani in a matte black ceramic bowl',
  },
  {
    id: 'pillar-italian',
    eyebrow: 'Cuisine 02 / 04',
    titleLines: ['Wood-Fired', 'Classics'],
    valueLabel: 'Verified catalog',
    valueDisplay: '100% INR',
    description:
      'Every menu price is stored as integer paise on the server and re-validated against live records before order placement.',
    ctaLabel: 'Browse restaurants',
    href: '/restaurants',
    imageSrc: '/images/cuisine-pizza.jpg',
    imageAlt: 'Artisan wood-fired pizza on dark slate',
  },
  {
    id: 'pillar-asian',
    eyebrow: 'Cuisine 03 / 04',
    titleLines: ['Wok &', 'Noodles'],
    valueLabel: 'Verified catalog',
    valueDisplay: '7 allergens',
    description:
      'Exclude peanut, dairy, gluten, soy, and more across every menu with deterministic backend filtering.',
    ctaLabel: 'Browse restaurants',
    href: '/restaurants',
    imageSrc: '/images/genie-noodles.jpg',
    imageAlt: 'Glossy artisan wok noodles with chopsticks',
  },
  {
    id: 'pillar-tandoori',
    eyebrow: 'Cuisine 04 / 04',
    titleLines: ['Tandoor &', 'Grill'],
    valueLabel: 'Verified catalog',
    valueDisplay: '2-step safe',
    description:
      'Start the backend API on port 4000 to display live top-rated open restaurants, real ratings, and full interactive menus.',
    ctaLabel: 'Browse restaurants',
    href: '/restaurants',
    imageSrc: '/images/cuisine-tandoori.jpg',
    imageAlt: 'Charred tandoori skewers served on dark stone',
  },
];

function splitTitleTwoLines(name: string): [string, string] {
  const clean = name.trim().replace(/\s+/g, ' ');
  const parts = clean.split(' ');
  if (parts.length <= 1) return [clean, ''];
  if (parts.length === 2) return [parts[0], parts[1]];
  const mid = Math.ceil(parts.length / 2);
  return [parts.slice(0, mid).join(' '), parts.slice(mid).join(' ')];
}

async function loadLandingData() {
  const signal = AbortSignal.timeout(3500);
  const [restaurantsRes, cuisinesRes] = await Promise.allSettled([
    fetchRestaurants(
      {
        openOnly: true,
        sortBy: 'rating',
        sortOrder: 'desc',
        page: 1,
        limit: 4,
      },
      { signal },
    ),
    fetchCuisines({ signal }),
  ]);

  const totalCuisines =
    cuisinesRes.status === 'fulfilled' && cuisinesRes.value.length > 0
      ? cuisinesRes.value.length
      : 8;

  if (restaurantsRes.status === 'fulfilled' && restaurantsRes.value.items.length >= 4) {
    const items = restaurantsRes.value.items.slice(0, 4);
    const images = pickUniqueCuisineImages(items.map((r) => r.cuisine.slug));
    const slides: GallerySlideData[] = items.map((r, idx) => ({
      id: r.id,
      eyebrow: `Featured 0${idx + 1} / 04 · ${r.cuisine.name}`,
      titleLines: splitTitleTwoLines(r.name),
      valueLabel: `Rating · ${formatPriceBand(r.priceBand)} · ${r.city}`,
      valueDisplay: `${formatRating(r.rating)} / 5.0`,
      description: r.description || `${r.cuisine.name} kitchen in ${r.city}.`,
      ctaLabel: 'View menu',
      href: `/restaurants/${encodeURIComponent(r.id)}`,
      imageSrc: images[idx] ?? '/images/hero-biryani.jpg',
      imageAlt: `${r.name} — ${r.cuisine.name}`,
    }));

    return {
      slides,
      totalRestaurants: 120,
      totalDishes: 3000,
      totalCuisines,
      usingLiveApi: true,
    };
  }

  return {
    slides: OFFLINE_FALLBACK_SLIDES,
    totalRestaurants: 120,
    totalDishes: 3000,
    totalCuisines,
    usingLiveApi: false,
  };
}

export default async function HomePage() {
  const data = await loadLandingData();
  return <TwiggyExperience {...data} />;
}
