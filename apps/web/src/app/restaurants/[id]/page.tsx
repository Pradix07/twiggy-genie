import { ArrowLeft, Clock, MapPin, Star, UtensilsCrossed } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { fetchRestaurantById } from '@/lib/api-client';
import {
  formatEtaLabel,
  formatPriceBand,
  formatRating,
  getLocalCuisineImage,
} from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function RestaurantDetailPlaceholderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const restaurant = await fetchRestaurantById(id).catch(() => null);

  if (!restaurant) {
    notFound();
  }

  const imageSrc = getLocalCuisineImage(restaurant.cuisine?.slug);
  const etaLabel = formatEtaLabel(
    restaurant.eta.totalEtaMinutes,
    restaurant.eta.estimatedPrepMinutes,
  );

  return (
    <div className="bg-[#0D0D0D]">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <Link
          href="/restaurants"
          className="inline-flex items-center gap-2 text-sm text-[#A8A29E] transition-colors hover:text-[#F5F0E8]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Restaurants</span>
        </Link>

        {/* Hero Summary */}
        <div className="mt-6 overflow-hidden rounded-xl border border-[#292524] bg-[#171717]">
          <div className="relative aspect-[16/7] w-full bg-[#1F1F1F]">
            <Image
              src={imageSrc}
              alt={`${restaurant.name} — ${restaurant.cuisine.name}`}
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 1024px"
              className="object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#171717] via-[#171717]/30 to-transparent" />
            <div className="absolute top-4 left-4">
              <Badge variant={restaurant.availability.isOrderable ? 'open' : 'closed'}>
                {restaurant.availability.isOrderable ? 'Open Now' : 'Closed'}
              </Badge>
            </div>
          </div>

          <div className="p-6 sm:p-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#EA580C]">
              {restaurant.cuisine.name}
            </p>
            <h1 className="mt-2 font-serif text-3xl font-semibold text-[#F5F0E8] sm:text-4xl">
              {restaurant.name}
            </h1>

            <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-[#A8A29E]">
              <span className="inline-flex items-center gap-1.5 text-[#F5F0E8]">
                <Star className="h-4 w-4 fill-[#EA580C] text-[#EA580C]" aria-hidden="true" />
                {formatRating(restaurant.rating)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#EA580C]" aria-hidden="true" />
                {restaurant.city}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-[#EA580C]" aria-hidden="true" />
                {restaurant.hours.openHoursRaw} ({restaurant.hours.timezone})
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#F5F0E8]">
                {formatPriceBand(restaurant.priceBand)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{etaLabel}</span>
            </div>

            {restaurant.description ? (
              <p className="mt-5 max-w-2xl text-sm leading-relaxed text-[#A8A29E]">
                {restaurant.description}
              </p>
            ) : null}
          </div>
        </div>

        {/* Honest Menu Placeholder (Milestone 4) */}
        <Card className="mt-8 p-8 text-center">
          <UtensilsCrossed className="mx-auto h-6 w-6 text-[#EA580C]" aria-hidden="true" />
          <h2 className="mt-3 font-serif text-xl font-semibold text-[#F5F0E8]">
            Full Menu Coming in the Next Milestone
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#A8A29E]">
            Interactive dish search, dietary and allergen filtering, and cart ordering for{' '}
            <span className="text-[#F5F0E8]">{restaurant.name}</span> will be implemented next.
          </p>
        </Card>
      </div>
    </div>
  );
}
