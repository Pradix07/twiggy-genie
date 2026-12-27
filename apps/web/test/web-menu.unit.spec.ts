import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAllergens, fetchRestaurantMenu } from '../src/lib/api-client';
import {
  getDishImagePath,
  getImageManifestCounts,
  getRestaurantImagePath,
} from '../src/lib/image-manifest';

describe('Restaurant Menu API Client (Day 8 Milestone 4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('serializes dish search, dietary, spice, allergen exclusions, sort, and pagination params', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          restaurant: {},
          items: [],
          meta: { page: 1, limit: 25, total: 0, totalPages: 0, hasNext: false, hasPrev: false },
          allergenFilterSemantics: '',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    await fetchRestaurantMenu('R001', {
      q: 'paneer',
      vegType: 'veg',
      jainFriendly: true,
      maxSpiceLevel: 2,
      availableOnly: true,
      excludeAllergens: ['peanut', 'dairy'],
      sortBy: 'price',
      sortOrder: 'asc',
      page: 1,
      limit: 25,
    });

    const url = String(spy.mock.calls[0]?.[0] ?? '');
    expect(url).toContain('/restaurants/R001/menu?');
    expect(url).toContain('q=paneer');
    expect(url).toContain('vegType=veg');
    expect(url).toContain('jainFriendly=true');
    expect(url).toContain('maxSpiceLevel=2');
    expect(url).toContain('availableOnly=true');
    expect(url).toContain('excludeAllergens=peanut%2Cdairy');
    expect(url).toContain('sortBy=price');
    expect(url).toContain('sortOrder=asc');
    expect(url).toContain('page=1');
    expect(url).toContain('limit=25');
  });

  it('returns null on 404 from fetchRestaurantMenu', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    const res = await fetchRestaurantMenu('R999');
    expect(res).toBeNull();
  });

  it('fetches canonical allergens from /restaurants/allergens', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify([{ id: 'peanut', displayName: 'Peanut' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const allergens = await fetchAllergens();
    expect(allergens).toEqual([{ id: 'peanut', displayName: 'Peanut' }]);
  });

  it('resolves restaurant and dish images strictly by exact ID from manifest', () => {
    // Honest empty manifest until real per-ID assets are generated.
    expect(getImageManifestCounts()).toEqual({ restaurants: 0, dishes: 0 });
    expect(getRestaurantImagePath('R001')).toBeNull();
    expect(getDishImagePath('D0001')).toBeNull();
    expect(getDishImagePath('D9999')).toBeNull();
  });
});
