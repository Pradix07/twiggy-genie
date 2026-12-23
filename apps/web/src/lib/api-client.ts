import type {
  CuisineSummary,
  RestaurantSummary,
  SearchRestaurantsResponse,
} from './types';

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL ?? process.env.API_BASE_URL ?? 'http://localhost:4000';
  return raw.replace(/\/+$/, '');
}

export class WebApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'WebApiError';
  }
}

export interface FetchRestaurantsParams {
  q?: string;
  city?: string;
  cuisine?: string;
  vegType?: 'veg' | 'nonveg' | 'egg';
  jainFriendly?: boolean;
  priceBand?: number;
  minRating?: number;
  openOnly?: boolean;
  excludeAllergens?: string;
  sortBy?: 'rating' | 'priceBand' | 'name';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

/**
 * Fetches restaurants directly from apps/api (`GET /restaurants`).
 * Never fabricates restaurant names, ratings, or prices when the API is unavailable.
 */
export async function fetchRestaurants(
  params: FetchRestaurantsParams = {},
  options?: { revalidate?: number; signal?: AbortSignal; cache?: RequestCache },
): Promise<SearchRestaurantsResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.city) search.set('city', params.city);
  if (params.cuisine) search.set('cuisine', params.cuisine);
  if (params.vegType) search.set('vegType', params.vegType);
  if (params.jainFriendly !== undefined) search.set('jainFriendly', String(params.jainFriendly));
  if (params.priceBand !== undefined) search.set('priceBand', String(params.priceBand));
  if (params.minRating !== undefined) search.set('minRating', String(params.minRating));
  if (params.openOnly !== undefined) search.set('openOnly', String(params.openOnly));
  if (params.excludeAllergens) search.set('excludeAllergens', params.excludeAllergens);
  if (params.sortBy) search.set('sortBy', params.sortBy);
  if (params.sortOrder) search.set('sortOrder', params.sortOrder);
  if (params.page !== undefined) search.set('page', String(params.page));
  if (params.limit !== undefined) search.set('limit', String(params.limit));

  const qs = search.toString();
  const url = `${getApiBaseUrl()}/restaurants${qs ? `?${qs}` : ''}`;

  const fetchInit: RequestInit & { next?: { revalidate: number } } = {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: options?.signal,
  };
  if (options?.cache) {
    fetchInit.cache = options.cache;
  } else {
    fetchInit.next = { revalidate: options?.revalidate ?? 30 };
  }

  const res = await fetch(url, fetchInit);
  if (!res.ok) {
    throw new WebApiError(res.status, 'Unable to load restaurants right now.');
  }

  return (await res.json()) as SearchRestaurantsResponse;
}

/**
 * Fetches canonical cuisines with counts from apps/api (`GET /restaurants/cuisines`).
 */
export async function fetchCuisines(options?: {
  revalidate?: number;
  signal?: AbortSignal;
}): Promise<CuisineSummary[]> {
  const url = `${getApiBaseUrl()}/restaurants/cuisines`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: options?.signal,
    next: { revalidate: options?.revalidate ?? 60 },
  });

  if (!res.ok) {
    throw new WebApiError(res.status, 'Unable to load cuisines right now.');
  }

  return (await res.json()) as CuisineSummary[];
}

/**
 * Fetches a single restaurant summary (`GET /restaurants/:id`).
 * Returns null cleanly on 404.
 */
export async function fetchRestaurantById(
  id: string,
  options?: { revalidate?: number; signal?: AbortSignal },
): Promise<RestaurantSummary | null> {
  const url = `${getApiBaseUrl()}/restaurants/${encodeURIComponent(id)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: options?.signal,
    next: { revalidate: options?.revalidate ?? 30 },
  });

  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new WebApiError(res.status, 'Unable to load restaurant details right now.');
  }

  return (await res.json()) as RestaurantSummary;
}
