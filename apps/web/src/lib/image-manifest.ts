import rawManifest from '../../public/images/manifest.json';

export interface FoodImageManifest {
  version: number;
  generatedAt: string | null;
  note?: string;
  restaurants: Record<string, string>;
  dishes: Record<string, string>;
}

const manifest = rawManifest as FoodImageManifest;

/**
 * Resolves a dedicated restaurant photograph strictly by exact restaurantId.
 * Returns null when no dedicated image exists yet (never falls back to keyword guessing).
 */
export function getRestaurantImagePath(restaurantId: string): string | null {
  const path = manifest.restaurants[restaurantId];
  return typeof path === 'string' && path.startsWith('/images/restaurants/') ? path : null;
}

/**
 * Resolves a dedicated dish photograph strictly by exact dishId.
 * Returns null when no dedicated image exists yet (never falls back to keyword guessing).
 */
export function getDishImagePath(dishId: string): string | null {
  const path = manifest.dishes[dishId];
  return typeof path === 'string' && path.startsWith('/images/dishes/') ? path : null;
}

export function getImageManifestCounts(): { restaurants: number; dishes: number } {
  return {
    restaurants: Object.keys(manifest.restaurants).length,
    dishes: Object.keys(manifest.dishes).length,
  };
}
