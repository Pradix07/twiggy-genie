import { ArrowLeft, Clock, MapPin, Star } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RestaurantHero3D } from '@/components/restaurants/restaurant-hero-3d';
import { RestaurantMenu } from '@/components/restaurants/restaurant-menu';
import { Badge } from '@/components/ui/badge';
import { fetchAllergens, fetchRestaurantById, fetchRestaurantMenu } from '@/lib/api-client';
import { formatEtaLabel, formatPriceBand, formatRating } from '@/lib/format';
import type { AllergenSummary, MenuItem, PaginationMeta } from '@/lib/types';

export const dynamic = 'force-dynamic';

const EMPTY_META: PaginationMeta = {
  page: 1,
  limit: 25,
  total: 0,
  totalPages: 0,
  hasNext: false,
  hasPrev: false,
};

export default async function RestaurantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [restaurantResult, menuResult, allergensResult] = await Promise.allSettled([
    fetchRestaurantById(id),
    fetchRestaurantMenu(id, { sortBy: 'name', sortOrder: 'asc', page: 1, limit: 25 }),
    fetchAllergens(),
  ]);

  const restaurant = restaurantResult.status === 'fulfilled' ? restaurantResult.value : null;
  if (!restaurant) {
    notFound();
  }

  let initialItems: MenuItem[] = [];
  let initialMeta: PaginationMeta = EMPTY_META;
  let initialMenuError: string | null = null;
  if (menuResult.status === 'fulfilled' && menuResult.value) {
    initialItems = menuResult.value.items;
    initialMeta = menuResult.value.meta;
  } else if (menuResult.status === 'rejected') {
    initialMenuError = 'Unable to load menu right now. Please try again.';
  }

  const allergens: AllergenSummary[] =
    allergensResult.status === 'fulfilled' ? allergensResult.value : [];

  const etaLabel = formatEtaLabel(
    restaurant.eta.totalEtaMinutes,
    restaurant.eta.estimatedPrepMinutes,
  );

  // Restaurant-specific top-rated recommendations derived strictly from THIS restaurant's dishes.
  const signaturePicks = [...initialItems]
    .filter((d) => d.isAvailable)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3);

  return (
    <div className="bg-[#15120F]">
      <div className="mx-auto max-w-6xl px-4 pt-24 pb-20 sm:px-6 sm:pt-28 lg:px-8">
        <Link
          href="/restaurants"
          className="inline-flex items-center gap-2 text-sm text-[#8E8277] transition-colors hover:text-[#F2EEE8]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Restaurants</span>
        </Link>

        {/* Dimensional 3D Branded Restaurant Hero */}
        <div className="mt-5 overflow-hidden rounded-2xl border border-[rgba(242,238,232,0.14)] bg-[#1D1915]">
          <div className="relative">
            <RestaurantHero3D
              restaurantId={restaurant.id}
              name={restaurant.name}
              cuisineName={restaurant.cuisine.name}
              cuisineSlug={restaurant.cuisine.slug}
              city={restaurant.city}
              isOpen={restaurant.availability.isOrderable}
            />
            <div className="absolute top-4 left-4 z-20">
              <Badge variant={restaurant.availability.isOrderable ? 'open' : 'closed'}>
                {restaurant.availability.isOrderable ? 'Open Now' : 'Closed'}
              </Badge>
            </div>
            <div className="absolute top-4 right-4 z-20">
              <Badge variant="neutral">{restaurant.id}</Badge>
            </div>
          </div>

          <div className="p-5 sm:p-7">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-sm text-[#8E8277]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#F2EEE8]">
                <Star className="h-4 w-4 fill-[#C07A58] text-[#C07A58]" aria-hidden="true" />
                {formatRating(restaurant.rating)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#C07A58]" aria-hidden="true" />
                {restaurant.city}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-[#C07A58]" aria-hidden="true" />
                {restaurant.hours.openHoursRaw} ({restaurant.hours.timezone})
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#F2EEE8]">
                {formatPriceBand(restaurant.priceBand)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{etaLabel}</span>
            </div>

            {restaurant.description ? (
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[#8E8277]">
                {restaurant.description}
              </p>
            ) : null}

            {signaturePicks.length > 0 ? (
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[rgba(242,238,232,0.12)] pt-4">
                <span className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[#C07A58]">
                  Top Picks Here:
                </span>
                {signaturePicks.map((pick) => (
                  <span
                    key={pick.id}
                    className="rounded-full border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-3 py-1 text-xs text-[#F2EEE8]"
                  >
                    {pick.name} · ★ {formatRating(pick.rating)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Live Restaurant-Scoped Menu & Dish Browsing */}
        <RestaurantMenu
          restaurantId={restaurant.id}
          restaurantName={restaurant.name}
          restaurantOpen={restaurant.availability.isOrderable}
          initialItems={initialItems}
          initialMeta={initialMeta}
          allergens={allergens}
          initialError={initialMenuError}
        />
      </div>
    </div>
  );
}
