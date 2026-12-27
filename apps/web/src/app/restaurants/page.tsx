import type { Metadata } from 'next';
import { RestaurantDiscovery } from '@/components/restaurants/restaurant-discovery';
import { fetchCuisines, fetchRestaurants } from '@/lib/api-client';
import type { CuisineSummary, PaginationMeta, RestaurantSummary } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Restaurants — Twiggy Genie',
  description:
    'Discover restaurants by cuisine, rating, price band, and live opening hours.',
};

const EMPTY_META: PaginationMeta = {
  page: 1,
  limit: 12,
  total: 0,
  totalPages: 0,
  hasNext: false,
  hasPrev: false,
};

export default async function RestaurantsPage({
  searchParams,
}: {
  searchParams: Promise<{ cuisine?: string }>;
}) {
  const params = await searchParams;
  const initialCuisine =
    typeof params?.cuisine === 'string' ? params.cuisine.trim().toLowerCase() : '';

  let initialItems: RestaurantSummary[] = [];
  let initialMeta: PaginationMeta = EMPTY_META;
  let initialCuisines: CuisineSummary[] = [];
  let initialApiError: string | null = null;

  const [restaurantsResult, cuisinesResult] = await Promise.allSettled([
    fetchRestaurants({
      cuisine: initialCuisine || undefined,
      sortBy: 'rating',
      sortOrder: 'desc',
      page: 1,
      limit: 12,
    }),
    fetchCuisines(),
  ]);

  if (restaurantsResult.status === 'fulfilled') {
    initialItems = restaurantsResult.value.items;
    initialMeta = restaurantsResult.value.meta;
  } else {
    initialApiError =
      'Unable to connect to the Twiggy Genie API. Please ensure the backend service is running on port 4000.';
  }

  if (cuisinesResult.status === 'fulfilled') {
    initialCuisines = cuisinesResult.value;
  }

  return (
    <div className="bg-[#15120F]">
      <div className="mx-auto max-w-7xl px-4 pt-24 pb-16 sm:px-6 sm:pt-28 lg:px-8">
        {/* Editorial Heading */}
        <header className="mb-6 max-w-2xl scroll-mt-20">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#C07A58]">
            Curated Catalog
          </p>
          <h1 className="mt-2 font-medium text-3xl font-semibold leading-[1.15] tracking-tight text-[#F2EEE8] sm:text-4xl">
            Explore <span className="text-[#C07A58]">Restaurants</span>
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#8E8277]">
            Filter by cuisine, price band, and live opening hours powered by authoritative
            restaurant schedules.
          </p>
        </header>

        <RestaurantDiscovery
          initialItems={initialItems}
          initialMeta={initialMeta}
          initialCuisines={initialCuisines}
          initialCuisine={initialCuisine}
          initialApiError={initialApiError}
        />
      </div>
    </div>
  );
}
