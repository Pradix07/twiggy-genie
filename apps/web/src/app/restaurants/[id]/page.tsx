import { ArrowLeft, Clock, MapPin, Star, UtensilsCrossed } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RestaurantMenu } from '@/components/restaurants/restaurant-menu';
import { Badge } from '@/components/ui/badge';
import { fetchAllergens, fetchRestaurantById, fetchRestaurantMenu } from '@/lib/api-client';
import {
  formatEtaLabel,
  formatPriceBand,
  formatRating,
} from '@/lib/format';
import { getRestaurantImagePath } from '@/lib/image-manifest';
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

  const imageSrc = getRestaurantImagePath(restaurant.id);
  const etaLabel = formatEtaLabel(
    restaurant.eta.totalEtaMinutes,
    restaurant.eta.estimatedPrepMinutes,
  );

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

        {/* Restaurant Hero Summary */}
        <div className="mt-5 overflow-hidden rounded-xl border border-[rgba(242,238,232,0.14)] bg-[#1D1915]">
          <div className="relative aspect-[16/6] w-full bg-[#1A1613]">
            {imageSrc ? (
              <Image
                src={imageSrc}
                alt={`${restaurant.name} — ${restaurant.cuisine.name}`}
                fill
                priority
                sizes="(max-width: 1152px) 100vw, 1152px"
                className="object-cover object-center"
              />
            ) : (
              <div
                className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#1A1613] text-[#6D6258]"
                aria-hidden="true"
              >
                <UtensilsCrossed className="h-7 w-7" />
                <span className="text-xs font-medium uppercase tracking-[0.2em]">
                  {restaurant.cuisine.name}
                </span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#1D1915] via-[#1D1915]/30 to-transparent" />
            <div className="absolute top-4 left-4">
              <Badge variant={restaurant.availability.isOrderable ? 'open' : 'closed'}>
                {restaurant.availability.isOrderable ? 'Open Now' : 'Closed'}
              </Badge>
            </div>
          </div>

          <div className="p-5 sm:p-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#C07A58]">
              {restaurant.cuisine.name}
            </p>
            <h1 className="mt-1.5 font-medium text-2xl font-semibold leading-[1.15] text-[#F2EEE8] sm:text-4xl">
              {restaurant.name}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-[#8E8277]">
              <span className="inline-flex items-center gap-1.5 text-[#F2EEE8]">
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
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#8E8277]">
                {restaurant.description}
              </p>
            ) : null}
          </div>
        </div>

        {/* Live Menu & Dish Browsing */}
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
