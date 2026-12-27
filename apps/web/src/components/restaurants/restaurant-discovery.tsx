'use client';

import {
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RestaurantCard } from '@/components/restaurants/restaurant-card';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchRestaurants } from '@/lib/api-client';
import { cn } from '@/lib/format';
import type {
  CuisineSummary,
  PaginationMeta,
  RestaurantSummary,
} from '@/lib/types';

export interface RestaurantDiscoveryProps {
  initialItems: RestaurantSummary[];
  initialMeta: PaginationMeta;
  initialCuisines: CuisineSummary[];
  initialCuisine?: string;
  initialApiError?: string | null;
}

type SortOptionValue = 'rating:desc' | 'name:asc' | 'priceBand:asc' | 'priceBand:desc';

const SORT_OPTIONS: ReadonlyArray<{ value: SortOptionValue; label: string }> = [
  { value: 'rating:desc', label: 'Highest Rated' },
  { value: 'name:asc', label: 'Name (A–Z)' },
  { value: 'priceBand:asc', label: 'Price: Low to High' },
  { value: 'priceBand:desc', label: 'Price: High to Low' },
];

const PRICE_BAND_OPTIONS: ReadonlyArray<{ value: number | null; label: string }> = [
  { value: null, label: 'Any Price' },
  { value: 1, label: '₹' },
  { value: 2, label: '₹₹' },
  { value: 3, label: '₹₹₹' },
];

const PAGE_LIMIT = 12;

function parseSort(value: SortOptionValue): {
  sortBy: 'rating' | 'name' | 'priceBand';
  sortOrder: 'asc' | 'desc';
} {
  const [sortBy, sortOrder] = value.split(':') as [
    'rating' | 'name' | 'priceBand',
    'asc' | 'desc',
  ];
  return { sortBy, sortOrder };
}

function RestaurantGridSkeleton() {
  return (
    <div
      aria-label="Loading restaurants"
      className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    >
      {Array.from({ length: 8 }).map((_, idx) => (
        <Card key={idx} className="overflow-hidden">
          <Skeleton className="aspect-[16/10] w-full rounded-none" />
          <div className="space-y-2.5 p-3.5">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-3.5 w-1/2" />
            <div className="flex justify-between border-t border-[rgba(242,238,232,0.14)] pt-3">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-3.5 w-8" />
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

export function RestaurantDiscovery({
  initialItems,
  initialMeta,
  initialCuisines,
  initialCuisine = '',
  initialApiError = null,
}: RestaurantDiscoveryProps) {
  const [items, setItems] = useState<RestaurantSummary[]>(initialItems);
  const [meta, setMeta] = useState<PaginationMeta>(initialMeta);
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCuisine, setSelectedCuisine] = useState<string>(initialCuisine);
  const [openOnly, setOpenOnly] = useState(false);
  const [priceBand, setPriceBand] = useState<number | null>(null);
  const [sortValue, setSortValue] = useState<SortOptionValue>('rating:desc');
  const [page, setPage] = useState(initialMeta.page || 1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialApiError);
  const isFirstRender = useRef(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const loadRestaurants = useCallback(
    async (
      targetPage: number,
      signal?: AbortSignal,
    ) => {
      setLoading(true);
      setError(null);
      const { sortBy, sortOrder } = parseSort(sortValue);

      try {
        const res = await fetchRestaurants(
          {
            q: debouncedQuery || undefined,
            cuisine: selectedCuisine || undefined,
            openOnly: openOnly ? true : undefined,
            priceBand: priceBand ?? undefined,
            sortBy,
            sortOrder,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { cache: 'no-store', signal },
        );
        setItems(res.items);
        setMeta(res.meta);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        setError('Unable to load restaurants right now. Please ensure the API service is running and try again.');
      } finally {
        setLoading(false);
      }
    },
    [debouncedQuery, selectedCuisine, openOnly, priceBand, sortValue],
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const controller = new AbortController();
    void loadRestaurants(page, controller.signal);
    return () => controller.abort();
  }, [loadRestaurants, page]);

  const hasActiveFilters =
    debouncedQuery.length > 0 ||
    selectedCuisine.length > 0 ||
    openOnly ||
    priceBand !== null ||
    sortValue !== 'rating:desc';

  const clearAllFilters = () => {
    setQueryInput('');
    setDebouncedQuery('');
    setSelectedCuisine('');
    setOpenOnly(false);
    setPriceBand(null);
    setSortValue('rating:desc');
    setPage(1);
  };

  return (
    <div>
      {/* Search & Controls Panel */}
      <div className="rounded-lg border border-[rgba(242,238,232,0.14)] bg-[#1D1915] p-3.5 sm:p-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8E8277]"
              aria-hidden="true"
            />
            <input
              id="restaurant-search"
              name="q"
              type="search"
              value={queryInput}
              onChange={(e) => {
                setQueryInput(e.target.value);
                setPage(1);
              }}
              placeholder="Search restaurants or cuisines..."
              aria-label="Search restaurants or cuisines"
              className="h-10 w-full rounded-md border border-[rgba(242,238,232,0.14)] bg-[#15120F] pr-9 pl-9 text-sm text-[#F2EEE8] placeholder:text-[#8E8277] transition-colors focus:border-[#C07A58] focus:outline-none"
            />
            {queryInput ? (
              <button
                type="button"
                onClick={() => {
                  setQueryInput('');
                  setDebouncedQuery('');
                  setPage(1);
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#8E8277] transition-colors hover:text-[#F2EEE8]"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          {/* Open Now, Price, Sort */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={openOnly}
              onClick={() => {
                setOpenOnly((prev) => !prev);
                setPage(1);
              }}
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-md border px-3.5 text-xs font-medium tracking-wide transition-colors',
                openOnly
                  ? 'border-[#C07A58] bg-[#C07A58]/15 text-[#D18A66]'
                  : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#8E8277] hover:border-[#C07A58]/40 hover:text-[#F2EEE8]',
              )}
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Now</span>
            </button>

            <div className="inline-flex h-10 items-center rounded-md border border-[rgba(242,238,232,0.14)] bg-[#15120F] p-0.5">
              {PRICE_BAND_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  aria-pressed={priceBand === opt.value}
                  onClick={() => {
                    setPriceBand(opt.value);
                    setPage(1);
                  }}
                  className={cn(
                    'h-full rounded px-2.5 text-xs font-medium transition-colors',
                    priceBand === opt.value
                      ? 'bg-[#C07A58] text-[#F2EEE8]'
                      : 'text-[#8E8277] hover:text-[#F2EEE8]',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="relative flex items-center">
              <SlidersHorizontal
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#8E8277]"
                aria-hidden="true"
              />
              <select
                id="restaurant-sort"
                name="sort"
                value={sortValue}
                onChange={(e) => {
                  setSortValue(e.target.value as SortOptionValue);
                  setPage(1);
                }}
                aria-label="Sort restaurants"
                className="h-10 rounded-md border border-[rgba(242,238,232,0.14)] bg-[#15120F] pr-7 pl-8 text-xs font-medium text-[#F2EEE8] focus:border-[#C07A58] focus:outline-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-[#1D1915] text-[#F2EEE8]">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Cuisine Filter Chips (scrollable strip on narrow mobile, wraps cleanly on desktop) */}
        {initialCuisines.length > 0 ? (
          <div className="mt-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t border-[rgba(242,238,232,0.14)] pt-3 pb-0.5 sm:flex-wrap sm:overflow-visible">
            <button
              type="button"
              aria-pressed={selectedCuisine === ''}
              onClick={() => {
                setSelectedCuisine('');
                setPage(1);
              }}
              className={cn(
                'shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                selectedCuisine === ''
                  ? 'border-[#C07A58] bg-[#C07A58] text-[#F2EEE8]'
                  : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#8E8277] hover:border-[#C07A58]/40 hover:text-[#F2EEE8]',
              )}
            >
              All Cuisines
            </button>
            {initialCuisines.map((cuisine) => (
              <button
                key={cuisine.slug}
                type="button"
                aria-pressed={selectedCuisine === cuisine.slug}
                onClick={() => {
                  setSelectedCuisine(cuisine.slug === selectedCuisine ? '' : cuisine.slug);
                  setPage(1);
                }}
                className={cn(
                  'shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                  selectedCuisine === cuisine.slug
                    ? 'border-[#C07A58] bg-[#C07A58] text-[#F2EEE8]'
                    : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#8E8277] hover:border-[#C07A58]/40 hover:text-[#F2EEE8]',
                )}
              >
                {cuisine.name}{' '}
                <span className="ml-0.5 text-[10px] opacity-75">({cuisine.restaurantCount})</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Results Summary Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[#8E8277]">
          {loading ? (
            'Updating results...'
          ) : (
            <>
              Showing <span className="font-medium text-[#F2EEE8]">{items.length}</span> of{' '}
              <span className="font-medium text-[#F2EEE8]">{meta.total}</span> restaurants
              {openOnly ? ' currently open' : ''}
            </>
          )}
        </p>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-medium text-[#C07A58] transition-colors hover:text-[#D18A66]"
          >
            Clear all filters
          </button>
        ) : null}
      </div>

      {/* Error State */}
      {error ? (
        <Card className="mt-8 p-10 text-center">
          <p className="font-medium text-lg font-medium text-[#F2EEE8]">
            Could not load restaurants
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#8E8277]">{error}</p>
          <div className="mt-6">
            <Button variant="outline" size="md" onClick={() => void loadRestaurants(page)}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Try Again</span>
            </Button>
          </div>
        </Card>
      ) : loading ? (
        <RestaurantGridSkeleton />
      ) : items.length === 0 ? (
        <Card className="mt-8 p-10 text-center">
          <p className="font-medium text-lg font-medium text-[#F2EEE8]">
            No restaurants match your filters
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#8E8277]">
            Try broadening your search term, selecting another cuisine, or turning off Open Now.
          </p>
          {hasActiveFilters ? (
            <div className="mt-6">
              <Button variant="outline" size="md" onClick={clearAllFilters}>
                Clear Filters
              </Button>
            </div>
          ) : null}
        </Card>
      ) : (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {items.map((restaurant, idx) => (
              <RestaurantCard
                key={restaurant.id}
                restaurant={restaurant}
                index={idx}
              />
            ))}
          </div>

          {/* Pagination */}
          {meta.totalPages > 1 ? (
            <nav
              aria-label="Restaurant pagination"
              className="mt-10 flex items-center justify-between border-t border-[rgba(242,238,232,0.14)] pt-6"
            >
              <Button
                variant="outline"
                size="sm"
                disabled={!meta.hasPrev}
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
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
                onClick={() => {
                  setPage((p) => p + 1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
