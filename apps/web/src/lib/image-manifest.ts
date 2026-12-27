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

/**
 * Verified exact base-dish image map sourced strictly from user-supplied local
 * food photography and existing repository studio photographs.
 * Variant suffixes such as (Regular), (Large), (Special), (Combo) normalize to
 * their exact base dish name. Unmatched dishes intentionally return null so the
 * UI renders a tasteful CSS dark plate placeholder (never an unrelated photo).
 */
const BASE_DISH_IMAGE_MAP: Readonly<Record<string, string>> = {
  'mysore masala dosa': '/images/dishes/mysore-masala-dosa.jpg',
  'masala dosa': '/images/dishes/masala-dosa.jpg',
  'medu vada': '/images/dishes/medu-vada.jpg',
  'idli sambar': '/images/dishes/idli-sambar.jpg',
  'lemon rice': '/images/dishes/lemon-rice.jpg',
  'chettinad chicken': '/images/dishes/chettinad-chicken.jpg',
  'rava upma': '/images/dishes/rava-upma.jpg',
  'gulab jamun': '/images/dishes/gulab-jamun.jpg',
  rasmalai: '/images/dishes/rasmalai.jpg',
  'chocolate brownie': '/images/dishes/chocolate-brownie.jpg',
  'fruit custard': '/images/dishes/fruit-custard.jpg',
  'hyderabadi chicken biryani': '/images/hero-biryani.jpg',
  'veg hakka noodles': '/images/genie-noodles.jpg',
  'butter chicken': '/images/dishes/butter-chicken.jpg',
  'paneer butter masala': '/images/dishes/paneer-butter-masala.jpg',
  'chole bhature': '/images/dishes/chole-bhature.jpg',
  'dal makhani': '/images/dishes/dal-makhani.jpg',
  'veg manchurian': '/images/dishes/veg-manchurian.jpg',
  'schezwan fried rice': '/images/dishes/schezwan-fried-rice.jpg',
  'pav bhaji': '/images/dishes/pav-bhaji.jpg',
  'pani puri': '/images/dishes/pani-puri.jpg',
  'vada pav': '/images/dishes/vada-pav.jpg',
  'aloo paratha': '/images/dishes/aloo-paratha.jpg',
};

export function normalizeBaseDishName(dishName: string): string {
  return dishName
    .replace(/\s*\((regular|large|special|combo)\)\s*$/i, '')
    .trim()
    .toLowerCase();
}

export function resolveDishImagePath(dishId: string, dishName: string): string | null {
  const byId = getDishImagePath(dishId);
  if (byId) return byId;
  const baseKey = normalizeBaseDishName(dishName);
  return BASE_DISH_IMAGE_MAP[baseKey] ?? null;
}

export function getSuppliedDishImageCount(): number {
  return Object.keys(BASE_DISH_IMAGE_MAP).length;
}
