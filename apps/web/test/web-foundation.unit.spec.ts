import { describe, expect, it, vi } from 'vitest';
import { fetchRestaurants, WebApiError } from '../src/lib/api-client';
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from '../src/lib/bff/session-cookie';
import {
  formatEtaLabel,
  formatPaiseToInr,
  formatPriceBand,
  formatRating,
  getLocalCuisineImage,
  pickUniqueCuisineImages,
} from '../src/lib/format';

describe('Web Foundation Utilities (Day 8 Milestone 2)', () => {
  it('formats integer paise accurately to INR', () => {
    expect(formatPaiseToInr(0)).toBe('₹0');
    expect(formatPaiseToInr(25000)).toBe('₹250');
    expect(formatPaiseToInr(25050)).toBe('₹250.50');
    expect(formatPaiseToInr(200000)).toBe('₹2,000');
  });

  it('formats price band, rating, and ETA labels deterministically', () => {
    expect(formatPriceBand(1)).toBe('₹');
    expect(formatPriceBand(2)).toBe('₹₹');
    expect(formatPriceBand(3)).toBe('₹₹₹');
    expect(formatRating(4.6)).toBe('4.6');
    expect(formatEtaLabel(30, 20)).toBe('25–35 min');
    expect(formatEtaLabel(null, 18)).toBe('~18 min prep');
    expect(formatEtaLabel(null, null)).toBe('ETA unavailable');
  });

  it('maps canonical cuisine slugs to local food photography (no external URLs)', () => {
    expect(getLocalCuisineImage('north-indian')).toBe('/images/cuisine-curry.jpg');
    expect(getLocalCuisineImage('south-indian')).toBe('/images/cuisine-dosa.jpg');
    expect(getLocalCuisineImage('biryani')).toBe('/images/hero-biryani.jpg');
    expect(getLocalCuisineImage('italian')).toBe('/images/cuisine-pizza.jpg');
    expect(getLocalCuisineImage('unknown-cuisine', 0)).toMatch(/^\/images\/.+\.jpg$/);

    const assigned = pickUniqueCuisineImages([
      'north-indian',
      'north-indian',
      'north-indian',
      'north-indian',
    ]);
    expect(new Set(assigned).size).toBe(4);
  });

  it('configures HttpOnly SameSite=Lax session cookie safely', () => {
    expect(SESSION_COOKIE_NAME).toBe('tg_session');
    const opts = getSessionCookieOptions();
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe('lax');
    expect(opts.path).toBe('/');
  });

  it('fetchRestaurants surfaces WebApiError cleanly when API fails', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('error', { status: 503 }),
    );
    await expect(fetchRestaurants({ openOnly: true })).rejects.toBeInstanceOf(WebApiError);
    fetchSpy.mockRestore();
  });
});
