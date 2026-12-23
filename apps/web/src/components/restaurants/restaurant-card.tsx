import { Star } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  formatEtaLabel,
  formatPriceBand,
  formatRating,
  getLocalCuisineImage,
} from '@/lib/format';
import type { RestaurantSummary } from '@/lib/types';

export interface RestaurantCardProps {
  restaurant: RestaurantSummary;
  index?: number;
  imageSrcOverride?: string;
}

export function RestaurantCard({
  restaurant,
  index = 0,
  imageSrcOverride,
}: RestaurantCardProps) {
  const imageSrc = imageSrcOverride ?? getLocalCuisineImage(restaurant.cuisine?.slug, index);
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
      <Card className="h-full overflow-hidden transition-colors duration-200 hover:border-[#EA580C]/50">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#1F1F1F]">
          <Image
            src={imageSrc}
            alt={`${restaurant.name} — ${restaurant.cuisine.name}`}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#171717]/85 via-transparent to-transparent" />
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
            <h3 className="truncate font-serif text-[15px] font-semibold leading-snug text-[#F5F0E8] transition-colors group-hover:text-[#F97316]">
              {restaurant.name}
            </h3>
            <span className="shrink-0 text-xs font-medium tracking-wider text-[#F5F0E8]">
              {formatPriceBand(restaurant.priceBand)}
            </span>
          </div>

          <div className="mt-1 flex items-center gap-1.5 text-xs text-[#A8A29E]">
            <Star
              className="h-3.5 w-3.5 shrink-0 fill-[#EA580C] text-[#EA580C]"
              aria-hidden="true"
            />
            <span className="font-medium text-[#F5F0E8]">
              {formatRating(restaurant.rating)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{restaurant.cuisine.name}</span>
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-[#292524] pt-2 text-[11px] text-[#A8A29E]">
            <span>{etaLabel}</span>
            <span className="truncate pl-2">{restaurant.city}</span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
