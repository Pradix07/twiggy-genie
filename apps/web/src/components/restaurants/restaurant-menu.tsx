'use client';

import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DishCard } from '@/components/restaurants/dish-card';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchRestaurantMenu } from '@/lib/api-client';
import { BffApiError, bffFetch } from '@/lib/bff-client';
import { cn } from '@/lib/format';
import type { AllergenSummary, MenuItem, PaginationMeta } from '@/lib/types';

export interface RestaurantMenuProps {
  restaurantId: string;
  restaurantName: string;
  restaurantOpen: boolean;
  initialItems: MenuItem[];
  initialMeta: PaginationMeta;
  allergens: AllergenSummary[];
  initialError?: string | null;
}

type DietFilter = 'all' | 'veg' | 'nonveg' | 'egg' | 'jain';
type MenuSortOption = 'name:asc' | 'price:asc' | 'price:desc' | 'rating:desc' | 'prepMinutes:asc';

const DIET_OPTIONS: ReadonlyArray<{ value: DietFilter; label: string }> = [
  { value: 'all', label: 'All Dishes' },
  { value: 'veg', label: 'Veg' },
  { value: 'nonveg', label: 'Non-Veg' },
  { value: 'egg', label: 'Egg' },
  { value: 'jain', label: 'Jain' },
];

const SORT_OPTIONS: ReadonlyArray<{ value: MenuSortOption; label: string }> = [
  { value: 'name:asc', label: 'Name (A–Z)' },
  { value: 'price:asc', label: 'Price: Low to High' },
  { value: 'price:desc', label: 'Price: High to Low' },
  { value: 'rating:desc', label: 'Highest Rated' },
  { value: 'prepMinutes:asc', label: 'Fastest Prep' },
];

const SPICE_OPTIONS: ReadonlyArray<{ value: number | null; label: string }> = [
  { value: null, label: 'Any Spice' },
  { value: 1, label: 'Mild (≤ 1)' },
  { value: 2, label: 'Medium (≤ 2)' },
  { value: 3, label: 'Warm (≤ 3)' },
];

const PAGE_LIMIT = 25;

function parseSort(value: MenuSortOption): {
  sortBy: 'name' | 'price' | 'rating' | 'spiceLevel' | 'prepMinutes';
  sortOrder: 'asc' | 'desc';
} {
  const [sortBy, sortOrder] = value.split(':') as [
    'name' | 'price' | 'rating' | 'spiceLevel' | 'prepMinutes',
    'asc' | 'desc',
  ];
  return { sortBy, sortOrder };
}

function MenuSkeleton() {
  return (
    <div aria-label="Loading menu" className="mt-4 grid gap-3.5 md:grid-cols-2">
      {Array.from({ length: 6 }).map((_, idx) => (
        <Card key={idx} className="space-y-3 p-4">
          <div className="flex justify-between gap-4">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-5 w-14" />
          </div>
          <Skeleton className="h-3.5 w-1/2" />
          <div className="border-t border-[rgba(242,238,232,0.14)] pt-2.5">
            <Skeleton className="h-3 w-1/3" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function RestaurantMenu({
  restaurantId,
  restaurantName,
  restaurantOpen,
  initialItems,
  initialMeta,
  allergens,
  initialError = null,
}: RestaurantMenuProps) {
  const [items, setItems] = useState<MenuItem[]>(initialItems);
  const [meta, setMeta] = useState<PaginationMeta>(initialMeta);
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [dietFilter, setDietFilter] = useState<DietFilter>('all');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [maxSpiceLevel, setMaxSpiceLevel] = useState<number | null>(null);
  const [excludedAllergens, setExcludedAllergens] = useState<string[]>([]);
  const [sortValue, setSortValue] = useState<MenuSortOption>('name:asc');
  const [page, setPage] = useState(initialMeta.page || 1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const isFirstRender = useRef(true);

  const handleAddToCart = async (dish: MenuItem) => {
    setAddingDishId(dish.id);
    setCartNotice(null);
    setError(null);
    try {
      await bffFetch('/api/proxy/cart/items', {
        method: 'POST',
        body: { dishId: dish.id, quantity: 1 },
      });
      setCartNotice(`Added "${dish.name}" to your cart.`);
    } catch (err) {
      setError(
        err instanceof BffApiError && err.status === 401
          ? 'Please sign in first to add dishes to your cart.'
          : err instanceof BffApiError
            ? err.message
            : 'Unable to add dish to cart.',
      );
    } finally {
      setAddingDishId(null);
    }
  };

  const allergenLabelMap = useMemo(
    () => new Map(allergens.map((a) => [a.id, a.displayName])),
    [allergens],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const loadMenu = useCallback(
    async (targetPage: number, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      const { sortBy, sortOrder } = parseSort(sortValue);

      try {
        const res = await fetchRestaurantMenu(
          restaurantId,
          {
            q: debouncedQuery || undefined,
            vegType:
              dietFilter === 'veg' || dietFilter === 'nonveg' || dietFilter === 'egg'
                ? dietFilter
                : undefined,
            jainFriendly: dietFilter === 'jain' ? true : undefined,
            maxSpiceLevel: maxSpiceLevel ?? undefined,
            availableOnly: availableOnly ? true : undefined,
            excludeAllergens: excludedAllergens.length > 0 ? excludedAllergens : undefined,
            sortBy,
            sortOrder,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { cache: 'no-store', signal },
        );

        if (!res) {
          setItems([]);
          setError('Menu not found for this restaurant.');
          return;
        }
        setItems(res.items);
        setMeta(res.meta);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        setError('Unable to load the menu right now. Please try again.');
      } finally {
        setLoading(false);
      }
    },
    [
      restaurantId,
      debouncedQuery,
      dietFilter,
      maxSpiceLevel,
      availableOnly,
      excludedAllergens,
      sortValue,
    ],
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const controller = new AbortController();
    void loadMenu(page, controller.signal);
    return () => controller.abort();
  }, [loadMenu, page]);

  const toggleAllergen = (id: string) => {
    setExcludedAllergens((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    setPage(1);
  };

  const hasActiveFilters =
    debouncedQuery.length > 0 ||
    dietFilter !== 'all' ||
    availableOnly ||
    maxSpiceLevel !== null ||
    excludedAllergens.length > 0 ||
    sortValue !== 'name:asc';

  const clearFilters = () => {
    setQueryInput('');
    setDebouncedQuery('');
    setDietFilter('all');
    setAvailableOnly(false);
    setMaxSpiceLevel(null);
    setExcludedAllergens([]);
    setSortValue('name:asc');
    setPage(1);
  };

  return (
    <section aria-label={`Menu for ${restaurantName}`} className="mt-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-medium text-2xl font-semibold text-[#F2EEE8]">
            Explore <span className="text-[#C07A58]">Menu</span>
          </h2>
          <p className="mt-1 text-xs text-[#8E8277]">
            Live prices in INR, prep times, spice levels, and allergen exclusions.
          </p>
        </div>
        <p className="text-xs text-[#8E8277]">
          {loading ? (
            'Updating...'
          ) : (
            <>
              Showing <span className="font-medium text-[#F2EEE8]">{items.length}</span> of{' '}
              <span className="font-medium text-[#F2EEE8]">{meta.total}</span> dishes
            </>
          )}
        </p>
      </div>

      {/* Controls Panel */}
      <div className="rounded-lg border border-[rgba(242,238,232,0.14)] bg-[#1D1915] p-3.5 sm:p-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          {/* Dish Search */}
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8E8277]"
              aria-hidden="true"
            />
            <input
              id="menu-search"
              name="q"
              type="search"
              value={queryInput}
              onChange={(e) => {
                setQueryInput(e.target.value);
                setPage(1);
              }}
              placeholder="Search dishes..."
              aria-label="Search dishes"
              className="h-10 w-full rounded-md border border-[rgba(242,238,232,0.14)] bg-[#15120F] pr-9 pl-9 text-sm text-[#F2EEE8] placeholder:text-[#8E8277] focus:border-[#C07A58] focus:outline-none"
            />
            {queryInput ? (
              <button
                type="button"
                onClick={() => {
                  setQueryInput('');
                  setDebouncedQuery('');
                  setPage(1);
                }}
                aria-label="Clear dish search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#8E8277] hover:text-[#F2EEE8]"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={availableOnly}
              onClick={() => {
                setAvailableOnly((prev) => !prev);
                setPage(1);
              }}
              className={cn(
                'h-10 rounded-md border px-3 text-xs font-medium transition-colors',
                availableOnly
                  ? 'border-[#C07A58] bg-[#C07A58]/15 text-[#D18A66]'
                  : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#8E8277] hover:border-[#C07A58]/40 hover:text-[#F2EEE8]',
              )}
            >
              Available Only
            </button>

            <select
              id="menu-spice-limit"
              name="maxSpiceLevel"
              value={maxSpiceLevel === null ? '' : String(maxSpiceLevel)}
              onChange={(e) => {
                setMaxSpiceLevel(e.target.value === '' ? null : Number(e.target.value));
                setPage(1);
              }}
              aria-label="Filter by maximum spice level"
              className="h-10 rounded-md border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-3 text-xs font-medium text-[#F2EEE8] focus:border-[#C07A58] focus:outline-none"
            >
              {SPICE_OPTIONS.map((opt) => (
                <option
                  key={opt.label}
                  value={opt.value === null ? '' : String(opt.value)}
                  className="bg-[#1D1915] text-[#F2EEE8]"
                >
                  {opt.label}
                </option>
              ))}
            </select>

            <div className="relative flex items-center">
              <SlidersHorizontal
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#8E8277]"
                aria-hidden="true"
              />
              <select
                id="menu-sort"
                name="sort"
                value={sortValue}
                onChange={(e) => {
                  setSortValue(e.target.value as MenuSortOption);
                  setPage(1);
                }}
                aria-label="Sort menu dishes"
                className="h-10 rounded-md border border-[rgba(242,238,232,0.14)] bg-[#15120F] pr-7 pl-8 text-xs font-medium text-[#F2EEE8] focus:border-[#C07A58] focus:outline-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    className="bg-[#1D1915] text-[#F2EEE8]"
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Dietary Filter Chips */}
        <div className="mt-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t border-[rgba(242,238,232,0.14)] pt-3 pb-0.5 sm:flex-wrap sm:overflow-visible">
          {DIET_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={dietFilter === opt.value}
              onClick={() => {
                setDietFilter(opt.value);
                setPage(1);
              }}
              className={cn(
                'shrink-0 rounded-md border px-3 py-1 text-xs font-medium transition-colors',
                dietFilter === opt.value
                  ? 'border-[#C07A58] bg-[#C07A58] text-[#F2EEE8]'
                  : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#8E8277] hover:border-[#C07A58]/40 hover:text-[#F2EEE8]',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Allergen Exclusion Chips */}
        {allergens.length > 0 ? (
          <div className="mt-3 border-t border-[rgba(242,238,232,0.14)] pt-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-[#8E8277]">
              <ShieldAlert className="h-3.5 w-3.5 text-[#C07A58]" aria-hidden="true" />
              <span>Exclude allergens (hides every dish containing selected allergens):</span>
            </div>
            <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
              {allergens.map((allergen) => {
                const selected = excludedAllergens.includes(allergen.id);
                return (
                  <button
                    key={allergen.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleAllergen(allergen.id)}
                    className={cn(
                      'shrink-0 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors',
                      selected
                        ? 'border-red-500/70 bg-red-950/60 text-red-200'
                        : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#8E8277] hover:border-[#C07A58]/40 hover:text-[#F2EEE8]',
                    )}
                  >
                    No {allergen.displayName}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {hasActiveFilters ? (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-medium text-[#C07A58] hover:text-[#D18A66]"
          >
            Clear all menu filters
          </button>
        </div>
      ) : null}

      {/* Content */}
      {error ? (
        <Card className="mt-4 p-8 text-center">
          <p className="font-medium text-lg font-medium text-[#F2EEE8]">Could not load menu</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#8E8277]">{error}</p>
          <div className="mt-5">
            <Button variant="outline" size="md" onClick={() => void loadMenu(page)}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Try Again</span>
            </Button>
          </div>
        </Card>
      ) : loading ? (
        <MenuSkeleton />
      ) : items.length === 0 ? (
        <Card className="mt-4 p-8 text-center">
          <p className="font-medium text-lg font-medium text-[#F2EEE8]">
            No dishes match your filters
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#8E8277]">
            Try clearing a dietary filter, spice limit, or allergen exclusion.
          </p>
          {hasActiveFilters ? (
            <div className="mt-5">
              <Button variant="outline" size="md" onClick={clearFilters}>
                Clear Filters
              </Button>
            </div>
          ) : null}
        </Card>
      ) : (
        <>
          {cartNotice ? (
            <div className="mb-3 rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200">
              {cartNotice}{' '}
              <a href="/cart" className="underline">
                View Cart
              </a>
            </div>
          ) : null}
          <div className="mt-4 grid gap-3.5 md:grid-cols-2">
            {items.map((dish) => (
              <DishCard
                key={dish.id}
                dish={dish}
                restaurantOpen={restaurantOpen}
                allergenLabels={allergenLabelMap}
                onAddToCart={handleAddToCart}
                adding={addingDishId === dish.id}
              />
            ))}
          </div>

          {meta.totalPages > 1 ? (
            <nav
              aria-label="Menu pagination"
              className="mt-8 flex items-center justify-between border-t border-[rgba(242,238,232,0.14)] pt-5"
            >
              <Button
                variant="outline"
                size="sm"
                disabled={!meta.hasPrev}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Previous</span>
              </Button>
              <p className="text-xs text-[#8E8277]">
                Page <span className="font-medium text-[#F2EEE8]">{meta.page}</span> of{' '}
                <span className="font-medium text-[#F2EEE8]">{meta.totalPages}</span>
              </p>
              <Button
                variant="outline"
                size="sm"
                disabled={!meta.hasNext}
                onClick={() => setPage((p) => p + 1)}
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}
