import { describe, expect, it } from 'vitest';
import { getRestaurantBrandPalette } from '../src/components/restaurants/restaurant-hero-3d';
import {
  getSuppliedDishImageCount,
  normalizeBaseDishName,
  resolveDishImagePath,
} from '../src/lib/image-manifest';

describe('Restaurant 3D Branding & Supplied Dish Image Mapping', () => {
  it('generates deterministic warm palettes and monograms per restaurant', () => {
    const a = getRestaurantBrandPalette('R001', 'Chaat Hub 1', 'south-indian');
    const b = getRestaurantBrandPalette('R001', 'Chaat Hub 1', 'south-indian');
    const c = getRestaurantBrandPalette('R002', 'Dosa Express 2', 'north-indian');

    expect(a).toEqual(b);
    expect(a.monogram).toBe('CH');
    expect(c.monogram).toBe('DE');
    expect(a.primary).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('normalizes dish variant suffixes accurately', () => {
    expect(normalizeBaseDishName('Mysore Masala Dosa (Large)')).toBe('mysore masala dosa');
    expect(normalizeBaseDishName('Idli Sambar (Regular)')).toBe('idli sambar');
    expect(normalizeBaseDishName('Lemon Rice (Combo)')).toBe('lemon rice');
    expect(normalizeBaseDishName('Chettinad Chicken (Special)')).toBe('chettinad chicken');
  });

  it('maps exact supplied dish images and returns null for unmatched dishes', () => {
    expect(getSuppliedDishImageCount()).toBe(13);
    expect(resolveDishImagePath('D0001', 'Mysore Masala Dosa')).toBe(
      '/images/dishes/mysore-masala-dosa.jpg',
    );
    expect(resolveDishImagePath('D0021', 'Medu Vada (Large)')).toBe(
      '/images/dishes/medu-vada.jpg',
    );
    expect(resolveDishImagePath('D0022', 'Idli Sambar (Regular)')).toBe(
      '/images/dishes/idli-sambar.jpg',
    );
    expect(resolveDishImagePath('D0099', 'Gulab Jamun')).toBe('/images/dishes/gulab-jamun.jpg');
    expect(resolveDishImagePath('D0100', 'Chocolate Brownie (Special)')).toBe(
      '/images/dishes/chocolate-brownie.jpg',
    );
    expect(resolveDishImagePath('D0101', 'Fruit Custard')).toBe(
      '/images/dishes/fruit-custard.jpg',
    );
    expect(resolveDishImagePath('D0102', 'Hyderabadi Chicken Biryani')).toBe(
      '/images/hero-biryani.jpg',
    );
    // Unmatched dish must return null so UI uses tasteful CSS placeholder, never wrong photo.
    expect(resolveDishImagePath('D9999', 'Unknown Mystery Platter')).toBeNull();
  });
});
