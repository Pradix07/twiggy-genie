import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchCuisines,
  fetchRestaurantById,
  fetchRestaurants,
} from '../src/lib/api-client';
import { pickUniqueCuisineImages } from '../src/lib/format';

describe('Restaurant Discovery API Client & Helpers (Day 8 Milestone 3)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('serializes search, cuisine, openOnly, priceBand, sort, and pagination query params', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [], meta: { page: 2, limit: 12, total: 0, totalPages: 0, hasNext: false, hasPrev: true }, allergenFilterSemantics: '' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await fetchRestaurants({
      q: 'dosa',
      cuisine: 'south-indian',
      openOnly: true,
      priceBand: 2,
      sortBy: 'name',
      sortOrder: 'asc',
      page: 2,
      limit: 12,
    });

    const calledUrl = String(spy.mock.calls[0]?.[0] ?? '');
    expect(calledUrl).toContain('/restaurants?');
    expect(calledUrl).toContain('q=dosa');
    expect(calledUrl).toContain('cuisine=south-indian');
    expect(calledUrl).toContain('openOnly=true');
    expect(calledUrl).toContain('priceBand=2');
    expect(calledUrl).toContain('sortBy=name');
    expect(calledUrl).toContain('sortOrder=asc');
    expect(calledUrl).toContain('page=2');
    expect(calledUrl).toContain('limit=12');
  });

  it('fetches canonical cuisines from /restaurants/cuisines', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify([{ slug: 'biryani', name: 'Biryani', restaurantCount: 15 }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const cuisines = await fetchCuisines();
    expect(cuisines).toEqual([{ slug: 'biryani', name: 'Biryani', restaurantCount: 15 }]);
  });

  it('returns null on 404 from fetchRestaurantById', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    const res = await fetchRestaurantById('R999');
    expect(res).toBeNull();
  });

  it('assigns distinct local images across a 6-card window even with identical cuisines', () => {
    const imgs = pickUniqueCuisineImages([
      'north-indian',
      'north-indian',
      'north-indian',
      'north-indian',
      'north-indian',
      'north-indian',
    ]);
    expect(new Set(imgs).size).toBe(6);
  });
});
