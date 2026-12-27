'use client';

import { Check, Clock, Flame, Plus, ShieldAlert, Star, X } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  const [modalOpen, setModalOpen] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const prevAddingRef = useRef(adding);
  const showImage = Boolean(resolvedSrc) && !imgFailed;

  useEffect(() => {
    setMounted(true);
  }, []);

  // Subtle confirmation animation once an add-to-cart request finishes.
  useEffect(() => {
    if (prevAddingRef.current && !adding) {
      setJustAdded(true);
      const t = window.setTimeout(() => setJustAdded(false), 1600);
      prevAddingRef.current = adding;
      return () => window.clearTimeout(t);
    }
    prevAddingRef.current = adding;
    return undefined;
  }, [adding]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modalOpen]);

  const closeModal = () => {
    setModalOpen(false);
    triggerRef.current?.focus();
  };

  const handleAddClick = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    if (!onAddToCart) return;
    onAddToCart(dish);
  };

  const canOrder = dish.isAvailable && restaurantOpen;

  return (
    <>
      <Card
        className={`group flex flex-col justify-between p-4 transition-all duration-300 ${
          dish.isAvailable
            ? 'hover:-translate-y-0.5 hover:border-[#C07A58]/55 hover:shadow-[0_18px_36px_rgba(0,0,0,0.42)]'
            : 'border-[rgba(242,238,232,0.1)] opacity-75'
        }`}
      >
        <div
          ref={triggerRef}
          role="button"
          tabIndex={0}
          aria-label={`Inspect ${dish.name}, ${priceLabel}`}
          onClick={() => setModalOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setModalOpen(true);
            }
          }}
          className="flex cursor-pointer gap-3.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#C07A58]"
        >
          {/* Dish Thumbnail (Supplied/generated exact photo) or Tasteful CSS Dark Plate Placeholder */}
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[rgba(242,238,232,0.14)] bg-[#14110E] sm:h-24 sm:w-24">
            {showImage && resolvedSrc ? (
              <Image
                src={resolvedSrc}
                alt={dish.name}
                fill
                sizes="96px"
                onError={() => setImgFailed(true)}
                className="object-cover object-center transition-transform duration-500 group-hover:scale-110"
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
              disabled={!canOrder || adding}
              onClick={handleAddClick}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
                justAdded
                  ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
                  : 'border-[#C07A58]/50 bg-[#C07A58]/10 text-[#C07A58] hover:bg-[#C07A58] hover:text-[#15120F]'
              }`}
            >
              {justAdded ? (
                <>
                  <Check className="h-3 w-3" aria-hidden="true" />
                  <span>Added</span>
                </>
              ) : (
                <>
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>{adding ? 'Adding…' : 'Add'}</span>
                </>
              )}
            </button>
          ) : null}
        </div>
      </Card>

      {/* Motion 3: Cinematic 3D Dish Reveal & Detail Expansion Modal */}
      {mounted && modalOpen
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={dish.name}
              onClick={closeModal}
              className="tg-dish-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-[#0C0907]/80 p-4 backdrop-blur-md sm:p-6"
              style={{ perspective: '1200px' }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="tg-dish-spotlight relative w-full max-w-2xl overflow-hidden rounded-2xl border border-[rgba(242,201,178,0.24)] bg-[#191511] shadow-[0_38px_90px_rgba(0,0,0,0.78)]"
              >
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close dish details"
                  className="absolute top-3.5 right-3.5 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-[rgba(242,238,232,0.2)] bg-[#120F0C]/80 text-[#F2EEE8] backdrop-blur-md transition-colors hover:border-[#C07A58] hover:text-[#F2C9B2]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>

                {/* Hero Media Stage */}
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#120F0C]">
                  {showImage && resolvedSrc ? (
                    <Image
                      src={resolvedSrc}
                      alt={dish.name}
                      fill
                      sizes="(max-width: 768px) 100vw, 672px"
                      className="object-cover object-center"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(circle_at_center,rgba(192,122,88,0.2)_0%,rgba(18,15,12,1)_70%)]"
                      aria-hidden="true"
                    >
                      <div className="flex h-24 w-24 items-center justify-center rounded-full border border-[#C07A58]/40 bg-[#1A1512] text-2xl font-semibold tracking-wider text-[#F2C9B2]">
                        {extractInitials(dish.name)}
                      </div>
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#191511] via-[#191511]/45 to-transparent"
                  />
                  <div className="absolute right-5 bottom-4 left-5 flex items-end justify-between gap-4">
                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border bg-[#120F0C]/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#F2EEE8] backdrop-blur-sm ${indicator.border}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${indicator.dot}`} />
                          {indicator.label}
                        </span>
                        {dish.jainFriendly ? <Badge variant="accent">Jain Friendly</Badge> : null}
                      </div>
                      <h2 className="text-2xl font-semibold leading-tight tracking-tight text-[#F5EFE7] sm:text-3xl">
                        {dish.name}
                      </h2>
                    </div>
                    <p className="shrink-0 text-xl font-semibold tabular-nums text-[#F2C9B2] sm:text-2xl">
                      {priceLabel}
                    </p>
                  </div>
                </div>

                {/* Culinary Details */}
                <div className="p-5 sm:p-6">
                  <div className="grid grid-cols-3 gap-3 rounded-xl border border-[rgba(242,238,232,0.12)] bg-[#14110E] p-3.5 text-center">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#8E8277]">
                        Rating
                      </p>
                      <p className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-[#F2EEE8]">
                        <Star
                          className="h-3.5 w-3.5 fill-[#C07A58] text-[#C07A58]"
                          aria-hidden="true"
                        />
                        {formatRating(dish.rating)}
                      </p>
                    </div>
                    <div className="border-x border-[rgba(242,238,232,0.1)]">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#8E8277]">
                        Prep Time
                      </p>
                      <p className="mt-1 text-sm font-semibold text-[#F2EEE8]">
                        {dish.prepMinutes} min
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#8E8277]">
                        Spice
                      </p>
                      <div
                        className="mt-1.5 flex items-center justify-center gap-1"
                        aria-label={`Spice level ${spiceLevel} out of 5`}
                      >
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <span
                            key={lvl}
                            className={`h-1.5 w-3 rounded-full ${
                              lvl <= spiceLevel ? 'bg-[#C07A58]' : 'bg-[rgba(242,238,232,0.16)]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Allergen Breakdown */}
                  <div className="mt-4">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#8E8277]">
                      <ShieldAlert className="h-3.5 w-3.5 text-[#C07A58]" aria-hidden="true" />
                      <span>Allergen Profile</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {dish.allergens.length > 0 ? (
                        dish.allergens.map((id) => (
                          <span
                            key={id}
                            className="rounded-md border border-[rgba(242,238,232,0.16)] bg-[#14110E] px-2.5 py-1 text-xs capitalize text-[#D8CCC0]"
                          >
                            {allergenLabels?.get(id) ?? id}
                          </span>
                        ))
                      ) : (
                        <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300">
                          No listed allergens in catalog
                        </span>
                      )}
                    </div>
                  </div>

                  {/* CTA Footer */}
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(242,238,232,0.12)] pt-4">
                    <span className="text-xs text-[#8E8277]">
                      {!dish.isAvailable
                        ? 'Currently unavailable from this kitchen.'
                        : !restaurantOpen
                          ? 'Kitchen is currently closed.'
                          : 'Authoritative live catalog price in INR.'}
                    </span>
                    {onAddToCart ? (
                      <button
                        type="button"
                        disabled={!canOrder || adding}
                        onClick={handleAddClick}
                        className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
                          justAdded
                            ? 'bg-emerald-500 text-[#120F0C]'
                            : 'bg-[#C07A58] text-[#15120F] hover:bg-[#D18A66]'
                        }`}
                      >
                        {justAdded ? (
                          <>
                            <Check className="h-4 w-4" aria-hidden="true" />
                            <span>Added to Cart</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            <span>{adding ? 'Adding…' : `Add to Cart · ${priceLabel}`}</span>
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
