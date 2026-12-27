import { describe, expect, it } from 'vitest';
import { getRestaurantBrandPalette } from '../src/components/restaurants/restaurant-hero-3d';
import {
  getSuppliedDishImageCount,
  normalizeBaseDishName,
  resolveDishImagePath,
} from '../src/lib/image-manifest';

describe('Restaurant 3D Branding & Supplied Dish Image Mapping', () => {
  it('generates deterministic warm palettes and name-specific signature themes', () => {
    const a = getRestaurantBrandPalette('R001', 'Chaat Hub 1', 'south-indian');
    const b = getRestaurantBrandPalette('R001', 'Chaat Hub 1', 'south-indian');
    const c = getRestaurantBrandPalette('R002', 'Dosa Express 2', 'north-indian');

    expect(a).toEqual(b);
    expect(a.name).toBe('chilli-copper');
    expect(a.monogram).toBe('CH');
    expect(c.monogram).toBe('DE');
    expect(a.primary).toMatch(/^#[0-9A-Fa-f]{6}$/);

    expect(getRestaurantBrandPalette('R010', 'Sweet Express 10', 'desserts').name).toBe(
      'saffron-caramel',
    );
    expect(getRestaurantBrandPalette('R020', 'Biryani Hub 20', 'biryani').name).toBe(
      'deep-copper',
    );
    expect(getRestaurantBrandPalette('R030', 'Tiffin Hub 30', 'south-indian').name).toBe(
      'ivory-terracotta',
    );
    expect(getRestaurantBrandPalette('R040', 'Green Express 40', 'healthy').name).toBe(
      'olive-gold',
    );
  });

  it('normalizes dish variant suffixes accurately', () => {
    expect(normalizeBaseDishName('Mysore Masala Dosa (Large)')).toBe('mysore masala dosa');
    expect(normalizeBaseDishName('Idli Sambar (Regular)')).toBe('idli sambar');
    expect(normalizeBaseDishName('Lemon Rice (Combo)')).toBe('lemon rice');
    expect(normalizeBaseDishName('Chettinad Chicken (Special)')).toBe('chettinad chicken');
  });

  it('maps exact supplied and editorial dish images and returns null for unmatched dishes', () => {
    expect(getSuppliedDishImageCount()).toBe(23);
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
    expect(resolveDishImagePath('D0200', 'Butter Chicken (Large)')).toBe(
      '/images/dishes/butter-chicken.jpg',
    );
    expect(resolveDishImagePath('D0201', 'Paneer Butter Masala')).toBe(
      '/images/dishes/paneer-butter-masala.jpg',
    );
    expect(resolveDishImagePath('D0202', 'Chole Bhature (Combo)')).toBe(
      '/images/dishes/chole-bhature.jpg',
    );
    expect(resolveDishImagePath('D0203', 'Dal Makhani')).toBe('/images/dishes/dal-makhani.jpg');
    expect(resolveDishImagePath('D0204', 'Veg Manchurian (Special)')).toBe(
      '/images/dishes/veg-manchurian.jpg',
    );
    expect(resolveDishImagePath('D0205', 'Schezwan Fried Rice')).toBe(
      '/images/dishes/schezwan-fried-rice.jpg',
    );
    expect(resolveDishImagePath('D0206', 'Pav Bhaji (Regular)')).toBe(
      '/images/dishes/pav-bhaji.jpg',
    );
    expect(resolveDishImagePath('D0207', 'Pani Puri')).toBe('/images/dishes/pani-puri.jpg');
    expect(resolveDishImagePath('D0208', 'Vada Pav (Combo)')).toBe('/images/dishes/vada-pav.jpg');
    expect(resolveDishImagePath('D0209', 'Aloo Paratha (Large)')).toBe(
      '/images/dishes/aloo-paratha.jpg',
    );
    // Unmatched dish must return null so UI uses tasteful CSS placeholder, never wrong photo.
    expect(resolveDishImagePath('D9999', 'Unknown Mystery Platter')).toBeNull();
  });
});
