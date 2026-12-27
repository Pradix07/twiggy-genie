import { Star, UtensilsCrossed } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  formatEtaLabel,
  formatPriceBand,
  formatRating,
} from '@/lib/format';
import { getRestaurantImagePath } from '@/lib/image-manifest';
import type { RestaurantSummary } from '@/lib/types';

export interface RestaurantCardProps {
  restaurant: RestaurantSummary;
  index?: number;
  imageSrcOverride?: string;
}

export function RestaurantCard({
  restaurant,
  imageSrcOverride,
}: RestaurantCardProps) {
  const imageSrc = imageSrcOverride ?? getRestaurantImagePath(restaurant.id);
  const etaLabel = formatEtaLabel(
    restaurant.eta.totalEtaMinutes,
    restaurant.eta.estimatedPrepMinutes,
  );

  return (
    <Link
      href={`/restaurants/${encodeURIComponent(restaurant.id)}`}
      className="group block rounded-lg focus:outline-none"
      aria-label={`View ${restaurant.name} (${restaurant.cuisine.name})`}
    >
      <Card className="h-full overflow-hidden transition-colors duration-200 hover:border-[#C07A58]/50">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#1A1613]">
          {imageSrc ? (
            <Image
              src={imageSrc}
              alt={`${restaurant.name} — ${restaurant.cuisine.name}`}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div
              className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#1A1613] text-[#6D6258]"
              aria-hidden="true"
            >
              <UtensilsCrossed className="h-6 w-6" />
              <span className="text-[10px] font-medium uppercase tracking-[0.18em]">
                {restaurant.cuisine.name}
              </span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#1D1915]/85 via-transparent to-transparent" />
          <div className="absolute top-2.5 left-2.5">
            <Badge
              variant={restaurant.availability.isOrderable ? 'open' : 'closed'}
              className="backdrop-blur-[2px]"
            >
              {restaurant.availability.isOrderable ? 'Open Now' : 'Closed'}
            </Badge>
          </div>
        </div>

        <div className="flex flex-col p-3.5">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate font-medium text-[15px] font-semibold leading-snug text-[#F2EEE8] transition-colors group-hover:text-[#D18A66]">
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
            <span className="font-medium text-[#F2EEE8]">
              {formatRating(restaurant.rating)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{restaurant.cuisine.name}</span>
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-[rgba(242,238,232,0.14)] pt-2 text-[11px] text-[#8E8277]">
            <span>{etaLabel}</span>
            <span className="truncate pl-2">{restaurant.city}</span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
