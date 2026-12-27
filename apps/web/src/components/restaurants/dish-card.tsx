'use client';

import { Clock, Flame, Plus, Star } from 'lucide-react';
import Image from 'next/image';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatPaiseToInr, formatRating } from '@/lib/format';
import { resolveDishImagePath } from '@/lib/image-manifest';
import type { MenuItem } from '@/lib/types';

export interface DishCardProps {
  dish: MenuItem;
  restaurantOpen: boolean;
  allergenLabels?: ReadonlyMap<string, string>;
  onAddToCart?: (dish: MenuItem) => void;
  adding?: boolean;
}

const VEG_INDICATOR_STYLES: Record<
  MenuItem['vegType'],
  { border: string; dot: string; label: string }
> = {
  veg: {
    border: 'border-emerald-500/80',
    dot: 'bg-emerald-500',
    label: 'Vegetarian',
  },
  egg: {
    border: 'border-amber-400/80',
    dot: 'bg-amber-400',
    label: 'Contains Egg',
  },
  nonveg: {
    border: 'border-red-500/80',
    dot: 'bg-red-500',
    label: 'Non-Vegetarian',
  },
};

function extractInitials(name: string): string {
  const words = name
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'TG';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function DishCard({
  dish,
  restaurantOpen,
  allergenLabels,
  onAddToCart,
  adding = false,
}: DishCardProps) {
  const indicator = VEG_INDICATOR_STYLES[dish.vegType] ?? VEG_INDICATOR_STYLES.veg;
  const priceLabel = formatPaiseToInr(dish.pricePaise);
  const spiceLevel = Math.max(0, Math.min(5, Math.trunc(dish.spiceLevel)));
  const resolvedSrc = resolveDishImagePath(dish.id, dish.name);
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(resolvedSrc) && !imgFailed;

  return (
    <Card
      className={`group flex flex-col justify-between p-4 transition-all duration-200 ${
        dish.isAvailable
          ? 'hover:-translate-y-0.5 hover:border-[#C07A58]/50'
          : 'border-[rgba(242,238,232,0.1)] opacity-75'
      }`}
    >
      <div className="flex gap-3.5">
        {/* Dish Thumbnail (Supplied exact photo) or Tasteful CSS Dark Plate Placeholder */}
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[rgba(242,238,232,0.14)] bg-[#14110E] sm:h-24 sm:w-24">
          {showImage && resolvedSrc ? (
            <Image
              src={resolvedSrc}
              alt={dish.name}
              fill
              sizes="96px"
              onError={() => setImgFailed(true)}
              className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div
              className="relative flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_center,rgba(192,122,88,0.16)_0%,rgba(20,17,14,1)_72%)]"
              aria-hidden="true"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#C07A58]/30 bg-[#1A1512] text-xs font-semibold tracking-wider text-[#F2C9B2]/80 sm:h-14 sm:w-14 sm:text-sm">
                {extractInitials(dish.name)}
              </div>
            </div>
          )}
        </div>

        {/* Dish Info */}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <span
                role="img"
                aria-label={indicator.label}
                title={indicator.label}
                className={`mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border ${indicator.border}`}
              >
                <span className={`h-2 w-2 rounded-full ${indicator.dot}`} />
              </span>

              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold leading-snug text-[#F2EEE8] sm:text-base">
                  {dish.name}
                </h3>

                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {dish.jainFriendly ? <Badge variant="accent">Jain</Badge> : null}
                  {!dish.isAvailable ? (
                    <Badge variant="closed">Unavailable</Badge>
                  ) : !restaurantOpen ? (
                    <Badge variant="closed">Restaurant closed</Badge>
                  ) : null}
                </div>
              </div>
            </div>

            <p className="shrink-0 text-sm font-semibold tabular-nums text-[#F2EEE8]">
              {priceLabel}
            </p>
          </div>

          {/* Metadata Row: Rating, Prep Time, Spice Level */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[#8E8277]">
            <span className="inline-flex items-center gap-1 text-[#F2EEE8]">
              <Star
                className="h-3.5 w-3.5 fill-[#C07A58] text-[#C07A58]"
                aria-hidden="true"
              />
              {formatRating(dish.rating)}
            </span>

            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#8E8277]" aria-hidden="true" />
              {dish.prepMinutes} min prep
            </span>

            <span
              className="inline-flex items-center gap-1"
              aria-label={`Spice level ${spiceLevel} out of 5`}
              title={`Spice level ${spiceLevel} / 5`}
            >
              <Flame
                className={`h-3.5 w-3.5 ${
                  spiceLevel > 0 ? 'text-[#C07A58]' : 'text-[#6D6258]'
                }`}
                aria-hidden="true"
              />
              <span>Spice {spiceLevel}/5</span>
            </span>
          </div>
        </div>
      </div>

      {/* Allergens Footer & Real Add to Cart */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(242,238,232,0.14)] pt-2.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {dish.allergens.length > 0 ? (
            <>
              <span className="text-[#8E8277]">Allergens:</span>
              {dish.allergens.map((id) => (
                <span
                  key={id}
                  className="rounded border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-2 py-0.5 capitalize text-[#8E8277]"
                >
                  {allergenLabels?.get(id) ?? id}
                </span>
              ))}
            </>
          ) : (
            <span className="text-[#8E8277]">No listed allergens</span>
          )}
        </div>
        {onAddToCart ? (
          <button
            type="button"
            disabled={!dish.isAvailable || !restaurantOpen || adding}
            onClick={() => onAddToCart(dish)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#C07A58]/50 bg-[#C07A58]/10 px-3 py-1 text-[11px] font-medium text-[#C07A58] transition-colors hover:bg-[#C07A58] hover:text-[#15120F] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            <span>{adding ? 'Adding…' : 'Add'}</span>
          </button>
        ) : null}
      </div>
    </Card>
  );
}
