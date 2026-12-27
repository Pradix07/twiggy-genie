import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { TokenService } from '../src/auth/token.service';
import type { AppEnv } from '../src/config/env.schema';
import type { PrismaService } from '../src/database/prisma.service';
import { EvalService } from '../src/eval/eval.service';
import { GroupsService } from '../src/groups/groups.service';
import { SuggestionsService } from '../src/suggestions/suggestions.service';
import { WeatherService } from '../src/suggestions/weather.service';

function makeConfig(overrides: Partial<AppEnv> = {}): ConfigService<AppEnv, true> {
  const values: Record<string, unknown> = {
    SESSION_TTL_HOURS: 168,
    WEATHER_PROVIDER_ENABLED: false,
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService<AppEnv, true>;
}

describe('EvalService', () => {
  it('issues isolated bearer token with profile and allergen preferences (never logs token)', async () => {
    const tx = {
      user: { create: vi.fn().mockResolvedValue({ id: 'u1', email: 'eval+1@eval.twiggygenie.local' }) },
      userProfile: { create: vi.fn().mockResolvedValue({}) },
      userAllergenPreference: { createMany: vi.fn().mockResolvedValue({}) },
      authSession: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      allergen: { findMany: vi.fn().mockResolvedValue([{ id: 'peanut' }]) },
      $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const tokenService = new TokenService();
    const service = new EvalService(prisma, tokenService, makeConfig());
    const result = await service.issueEvalToken({
      diet: 'VEG',
      allergens: ['peanut'],
      city: 'Mumbai',
      budget: 500,
    });

    expect(result.tokenType).toBe('Bearer');
    expect(result.accessToken.length).toBeGreaterThanOrEqual(32);
    expect(result.user.profile.dietPreference).toBe('VEG');
    expect(result.user.profile.defaultBudgetPaise).toBe(50000);
    expect(result.user.profile.excludedAllergens).toEqual(['peanut']);
    // Stored session stores SHA-256 hash, never raw token.
    const savedSession = tx.authSession.create.mock.calls[0]?.[0]?.data;
    expect(savedSession.tokenHash).not.toBe(result.accessToken);
    expect(savedSession.tokenHash).toBe(tokenService.hashToken(result.accessToken));
  });

  it('rejects unknown allergen identifiers', async () => {
    const prisma = {
      allergen: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new EvalService(prisma, new TokenService(), makeConfig());
    await expect(service.issueEvalToken({ allergens: ['kryptonite'] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('WeatherService', () => {
  it('returns disabled without fabricating weather when WEATHER_PROVIDER_ENABLED=false', async () => {
    const svc = new WeatherService(makeConfig({ WEATHER_PROVIDER_ENABLED: false }));
    const res = await svc.getCurrentWeather(19.07, 72.87);
    expect(res).toEqual({
      status: 'disabled',
      provider: null,
      temperatureC: null,
      precipitationMm: null,
      condition: null,
      observedAt: null,
    });
  });
});

describe('SuggestionsService', () => {
  it('filters allergens, diet, spice, and budget deterministically before ranking', async () => {
    const prisma = {
      restaurant: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'R001',
            name: 'Spice Villa',
            city: 'Mumbai',
            lat: 19.07,
            lng: 72.87,
            rating: 4.5,
            isOpen: true,
            openMinute: 0,
            closeMinute: 1439,
            spansMidnight: false,
            timezone: 'Asia/Kolkata',
            cuisine: { slug: 'north-indian', name: 'North Indian' },
            dishes: [
              {
                id: 'D1',
                name: 'Safe Veg Dal',
                vegType: 'veg',
                jainFriendly: true,
                spiceLevel: 1,
                price: 25000,
                prepMinutes: 15,
                rating: 4.7,
                isAvailable: true,
                allergens: [],
              },
              {
                id: 'D2',
                name: 'Peanut Paneer',
                vegType: 'veg',
                jainFriendly: false,
                spiceLevel: 1,
                price: 22000,
                prepMinutes: 15,
                rating: 4.9,
                isAvailable: true,
                allergens: [{ allergenId: 'peanut' }],
              },
              {
                id: 'D3',
                name: 'Chicken Curry',
                vegType: 'nonveg',
                jainFriendly: false,
                spiceLevel: 2,
                price: 24000,
                prepMinutes: 20,
                rating: 4.9,
                isAvailable: true,
                allergens: [],
              },
              {
                id: 'D4',
                name: 'Expensive Truffle Thali',
                vegType: 'veg',
                jainFriendly: true,
                spiceLevel: 1,
                price: 55000,
                prepMinutes: 20,
                rating: 5.0,
                isAvailable: true,
                allergens: [],
              },
            ],
          },
        ]),
      },
    } as unknown as PrismaService;

    const weather = new WeatherService(makeConfig({ WEATHER_PROVIDER_ENABLED: false }));
    const service = new SuggestionsService(prisma, weather);
    const res = await service.getSuggestions(
      {
        diet: 'VEG',
        excludeAllergens: ['peanut'],
        maxSpiceLevel: 2,
        maxBudgetInr: 300,
      },
      null,
      new Date('2026-12-27T14:00:00Z'),
    );

    expect(res.items.map((i) => i.dishId)).toEqual(['D1']);
    expect(res.items[0].reasons.length).toBeGreaterThan(0);
    expect(res.context.weather.status).toBe('disabled');
  });
});

describe('GroupsService security', () => {
  it('blocks adding a dish containing an allergen excluded by another participant', async () => {
    const prisma = {
      groupOrder: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'g1',
          hostUserId: 'host1',
          restaurantId: 'R001',
          joinCode: 'code-12345678',
          status: 'OPEN',
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          updatedAt: new Date(),
          restaurant: {
            id: 'R001',
            name: 'Test Kitchen',
            city: 'Mumbai',
            isOpen: true,
            openMinute: 0,
            closeMinute: 1439,
            spansMidnight: false,
            timezone: 'Asia/Kolkata',
            cuisine: { slug: 'north-indian', name: 'North Indian' },
          },
          participants: [
            {
              id: 'p1',
              userId: 'host1',
              displayName: 'Host',
              role: 'HOST',
              dietPreference: 'ANY',
              maxSpiceLevel: null,
              dietaryNote: null,
              joinedAt: new Date(),
              excludedAllergens: [],
            },
            {
              id: 'p2',
              userId: 'member2',
              displayName: 'Allergic Member',
              role: 'MEMBER',
              dietPreference: 'VEG',
              maxSpiceLevel: 2,
              dietaryNote: null,
              joinedAt: new Date(),
              excludedAllergens: [{ allergenId: 'peanut' }],
            },
          ],
          cart: { id: 'c1', version: 1, items: [] },
          order: null,
        }),
      },
      dish: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'D99',
          name: 'Peanut Satay',
          isAvailable: true,
          price: 25000,
          allergens: [{ allergenId: 'peanut' }],
        }),
      },
    } as unknown as PrismaService;

    const svc = new GroupsService(prisma, new TokenService());
    await expect(
      svc.addItem('host1', 'g1', { dishId: 'D99', quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('prevents non-host from locking group cart', async () => {
    const prisma = {
      groupOrder: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'g1',
          hostUserId: 'host1',
          restaurantId: 'R001',
          joinCode: 'code-12345678',
          status: 'OPEN',
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          updatedAt: new Date(),
          restaurant: {
            id: 'R001',
            name: 'Test Kitchen',
            city: 'Mumbai',
            isOpen: true,
            openMinute: 0,
            closeMinute: 1439,
            spansMidnight: false,
            timezone: 'Asia/Kolkata',
            cuisine: { slug: 'north-indian', name: 'North Indian' },
          },
          participants: [
            {
              id: 'p1',
              userId: 'host1',
              displayName: 'Host',
              role: 'HOST',
              dietPreference: 'ANY',
              maxSpiceLevel: null,
              dietaryNote: null,
              joinedAt: new Date(),
              excludedAllergens: [],
            },
            {
              id: 'p2',
              userId: 'member2',
              displayName: 'Member',
              role: 'MEMBER',
              dietPreference: 'ANY',
              maxSpiceLevel: null,
              dietaryNote: null,
              joinedAt: new Date(),
              excludedAllergens: [],
            },
          ],
          cart: { id: 'c1', version: 1, items: [] },
          order: null,
        }),
      },
    } as unknown as PrismaService;

    const svc = new GroupsService(prisma, new TokenService());
    await expect(svc.setGroupLock('member2', 'g1', true)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
