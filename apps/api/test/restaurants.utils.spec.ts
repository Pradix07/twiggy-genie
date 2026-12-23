import 'reflect-metadata';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TokenService } from '../src/auth/token.service';
import type { PrismaService } from '../src/database/prisma.service';
import { OptionalAuthGuard } from '../src/restaurants/guards/optional-auth.guard';
import {
  evaluateRestaurantAvailability,
  getMinuteOfDayInTimezone,
  isWithinOperatingWindow,
} from '../src/restaurants/utils/availability.util';
import { calculateEta, calculateHaversineKm } from '../src/restaurants/utils/eta.util';

/** Creates a Date for a specific HH:MM in Asia/Kolkata (+05:30). */
function istDate(hour: number, minute: number): Date {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return new Date(`2026-12-23T${hh}:${mm}:00+05:30`);
}

describe('availability.util (Asia/Kolkata schedules)', () => {
  it('converts UTC instants to Asia/Kolkata minute-of-day accurately, including midnight', () => {
    expect(getMinuteOfDayInTimezone(istDate(0, 0), 'Asia/Kolkata')).toBe(0);
    expect(getMinuteOfDayInTimezone(istDate(18, 0), 'Asia/Kolkata')).toBe(1080);
    expect(getMinuteOfDayInTimezone(istDate(23, 59), 'Asia/Kolkata')).toBe(1439);
    expect(getMinuteOfDayInTimezone(istDate(2, 0), 'Asia/Kolkata')).toBe(120);
  });

  it('evaluates normal 10:00-23:00 boundaries accurately', () => {
    const base = {
      isOpen: true,
      openMinute: 600,
      closeMinute: 1380,
      spansMidnight: false,
      timezone: 'Asia/Kolkata',
    };

    expect(evaluateRestaurantAvailability(base, istDate(9, 59)).isOrderable).toBe(false);
    expect(evaluateRestaurantAvailability(base, istDate(10, 0)).isOrderable).toBe(true);
    expect(evaluateRestaurantAvailability(base, istDate(22, 59)).isOrderable).toBe(true);
    expect(evaluateRestaurantAvailability(base, istDate(23, 0)).isOrderable).toBe(false);
  });

  it('evaluates overnight 18:00-02:00 boundaries including midnight', () => {
    const overnight = {
      isOpen: true,
      openMinute: 1080,
      closeMinute: 120,
      spansMidnight: true,
      timezone: 'Asia/Kolkata',
    };

    expect(isWithinOperatingWindow(1079, 1080, 120, true)).toBe(false);
    expect(evaluateRestaurantAvailability(overnight, istDate(17, 59)).isOrderable).toBe(false);
    expect(evaluateRestaurantAvailability(overnight, istDate(18, 0)).isOrderable).toBe(true);
    expect(evaluateRestaurantAvailability(overnight, istDate(23, 59)).isOrderable).toBe(true);
    expect(evaluateRestaurantAvailability(overnight, istDate(0, 0)).isOrderable).toBe(true);
    expect(evaluateRestaurantAvailability(overnight, istDate(1, 59)).isOrderable).toBe(true);
    expect(evaluateRestaurantAvailability(overnight, istDate(2, 0)).isOrderable).toBe(false);
  });

  it('never marks isOpen=false as orderable even inside operating hours', () => {
    const res = evaluateRestaurantAvailability(
      {
        isOpen: false,
        openMinute: 600,
        closeMinute: 1380,
        spansMidnight: false,
        timezone: 'Asia/Kolkata',
      },
      istDate(13, 0),
    );

    expect(res.withinOperatingHours).toBe(true);
    expect(res.isOrderable).toBe(false);
    expect(res.status).toBe('CLOSED');
    expect(res.reason).toBe('CLOSED_BY_RESTAURANT');
  });

  it('marks isOpen=true outside schedule as CLOSED / OUTSIDE_OPERATING_HOURS', () => {
    const res = evaluateRestaurantAvailability(
      {
        isOpen: true,
        openMinute: 600,
        closeMinute: 1380,
        spansMidnight: false,
        timezone: 'Asia/Kolkata',
      },
      istDate(4, 30),
    );

    expect(res.isOpenFlag).toBe(true);
    expect(res.withinOperatingHours).toBe(false);
    expect(res.isOrderable).toBe(false);
    expect(res.status).toBe('CLOSED');
    expect(res.reason).toBe('OUTSIDE_OPERATING_HOURS');
  });
});

describe('eta.util (deterministic Haversine estimate)', () => {
  const rest = { lat: 12.9716, lng: 77.5946 };

  it('returns null travel/total/distance when coordinates are missing', () => {
    const eta = calculateEta(18, 'average_available_dishes', rest, null);
    expect(eta.prepMinutes).toBe(18);
    expect(eta.prepTimeBasis).toBe('average_available_dishes');
    expect(eta.travelMinutes).toBeNull();
    expect(eta.totalMinutes).toBeNull();
    expect(eta.distanceKm).toBeNull();
    expect(eta.estimateBasis).toBe('prep_only_no_coordinates');
    expect(eta.assumptions.disclaimer).toContain('Not live traffic');
  });

  it('computes 5-minute handoff buffer at zero distance', () => {
    const eta = calculateEta(12, 'dish_actual', rest, rest);
    expect(eta.distanceKm).toBe(0);
    expect(eta.travelMinutes).toBe(5);
    expect(eta.totalMinutes).toBe(17);
    expect(eta.estimateBasis).toBe('deterministic_haversine_estimate');
  });

  it('computes deterministic road distance and travel time for known coordinates', () => {
    const customer = { lat: 12.9352, lng: 77.6245 };
    const straight = calculateHaversineKm(rest, customer);
    const eta = calculateEta(15, 'dish_actual', rest, customer);

    expect(straight).toBeGreaterThan(4);
    expect(straight).toBeLessThan(6);
    expect(eta.distanceKm).toBe(Math.round(straight * 1.3 * 100) / 100);
    expect(eta.travelMinutes).toBe(Math.max(5, Math.ceil((eta.distanceKm as number) * 3 + 5)));
    expect(eta.totalMinutes).toBe(15 + (eta.travelMinutes as number));
  });
});

describe('OptionalAuthGuard', () => {
  const tokenService = new TokenService();

  function makeContext(authorization?: string): {
    ctx: ExecutionContext;
    req: Record<string, unknown>;
  } {
    const req: Record<string, unknown> = {
      headers: authorization !== undefined ? { authorization } : {},
    };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    return { ctx, req };
  }

  it('allows anonymous requests with no Authorization header', async () => {
    const mockPrisma = { authSession: { findUnique: vi.fn() } } as unknown as PrismaService;
    const guard = new OptionalAuthGuard(mockPrisma, tokenService);
    const { ctx, req } = makeContext();

    expect(await guard.canActivate(ctx)).toBe(true);
    expect(req.user).toBeUndefined();
  });

  it('rejects malformed or invalid Authorization headers when supplied', async () => {
    const mockPrisma = { authSession: { findUnique: vi.fn().mockResolvedValue(null) } } as unknown as PrismaService;
    const guard = new OptionalAuthGuard(mockPrisma, tokenService);

    await expect(guard.canActivate(makeContext('Basic abc').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer tok extra').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer unknown-token').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('attaches authenticated user for valid Bearer token', async () => {
    const mockPrisma = {
      authSession: {
        findUnique: vi.fn().mockResolvedValueOnce({
          id: 'sess-1',
          expiresAt: new Date(Date.now() + 60_000),
          revokedAt: null,
          user: { id: 'u-1', email: 'u@example.com', role: 'CUSTOMER', status: 'ACTIVE' },
        }),
      },
    } as unknown as PrismaService;
    const guard = new OptionalAuthGuard(mockPrisma, tokenService);
    const { ctx, req } = makeContext('Bearer valid-token');

    expect(await guard.canActivate(ctx)).toBe(true);
    expect(req.user).toEqual({
      id: 'u-1',
      email: 'u@example.com',
      role: 'CUSTOMER',
      sessionId: 'sess-1',
    });
  });
});
