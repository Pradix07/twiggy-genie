import { ArrowRight, Star } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { RestaurantCardIdentity } from '@/components/restaurants/restaurant-hero-3d';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatEtaLabel, formatPriceBand, formatRating } from '@/lib/format';
import { getRestaurantImagePath } from '@/lib/image-manifest';
import type { RestaurantSummary } from '@/lib/types';

export interface RestaurantCardProps {
  restaurant: RestaurantSummary;
  index?: number;
  imageSrcOverride?: string;
}

export function RestaurantCard({ restaurant, imageSrcOverride }: RestaurantCardProps) {
  const imageSrc = imageSrcOverride ?? getRestaurantImagePath(restaurant.id);
  const etaLabel = formatEtaLabel(
    restaurant.eta.totalEtaMinutes,
    restaurant.eta.estimatedPrepMinutes,
  );

  return (
    <Link
      href={`/restaurants/${encodeURIComponent(restaurant.id)}`}
      className="group block rounded-xl focus:outline-none"
      aria-label={`View ${restaurant.name} (${restaurant.cuisine.name})`}
    >
      <Card className="flex h-full flex-col overflow-hidden transition-all duration-300 hover:-translate-y-0.5 hover:border-[#C07A58]/55">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#13100D]">
          {imageSrc ? (
            <>
              <Image
                src={imageSrc}
                alt={`${restaurant.name} — ${restaurant.cuisine.name}`}
                fill
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#1D1915]/85 via-transparent to-transparent" />
            </>
          ) : (
            <RestaurantCardIdentity
              restaurantId={restaurant.id}
              name={restaurant.name}
              cuisineName={restaurant.cuisine.name}
              cuisineSlug={restaurant.cuisine.slug}
            />
          )}
          <div className="absolute top-2.5 left-2.5">
            <Badge
              variant={restaurant.availability.isOrderable ? 'open' : 'closed'}
              className="backdrop-blur-[2px]"
            >
              {restaurant.availability.isOrderable ? 'Open Now' : 'Closed'}
            </Badge>
          </div>
        </div>

        <div className="flex flex-1 flex-col p-3.5">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[15px] font-semibold leading-snug text-[#F2EEE8] transition-colors group-hover:text-[#D18A66]">
              {restaurant.name}
            </h3>
            <span className="shrink-0 text-xs font-medium tracking-wider text-[#F2EEE8]">
              {formatPriceBand(restaurant.priceBand)}
            </span>
          </div>

          <div className="mt-1 flex items-center gap-1.5 text-xs text-[#8E8277]">
            <Star
              className="h-3.5 w-3.5 shrink-0 fill-[#C07A58] text-[#C07A58]"
              aria-hidden="true"
            />
            <span className="font-medium text-[#F2EEE8]">{formatRating(restaurant.rating)}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{restaurant.cuisine.name}</span>
          </div>

          {restaurant.description ? (
            <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[#8E8277]/90">
              {restaurant.description}
            </p>
          ) : null}

          <div className="mt-auto flex items-center justify-between border-t border-[rgba(242,238,232,0.12)] pt-2.5 text-[11px] text-[#8E8277]">
            <span className="truncate">
              {etaLabel} · {restaurant.city}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 pl-2 font-medium text-[#C07A58] transition-transform group-hover:translate-x-0.5">
              <span>Menu</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
