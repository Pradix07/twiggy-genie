import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { HIGH_VALUE_THRESHOLD_PAISE } from '../src/orders/orders.service';
import { evaluateOrderSafety, isDishAllowedForDiet } from '../src/orders/utils/diet-safety.util';
import {
  isOrderCancellable,
  isOrderTerminal,
  isOrderTransitionAllowed,
} from '../src/orders/utils/order-lifecycle.util';
import { computeOrderSnapshotHash, computeRequestHash } from '../src/orders/utils/snapshot-hash.util';

describe('order-lifecycle.util', () => {
  it('allows exact forward transitions PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED', () => {
    expect(isOrderTransitionAllowed('PLACED', 'ACCEPTED')).toBe(true);
    expect(isOrderTransitionAllowed('ACCEPTED', 'PREPARING')).toBe(true);
    expect(isOrderTransitionAllowed('PREPARING', 'OUT_FOR_DELIVERY')).toBe(true);
    expect(isOrderTransitionAllowed('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true);
  });

  it('allows cancellation ONLY before dispatch (PLACED, ACCEPTED, PREPARING)', () => {
    expect(isOrderCancellable('PLACED')).toBe(true);
    expect(isOrderCancellable('ACCEPTED')).toBe(true);
    expect(isOrderCancellable('PREPARING')).toBe(true);
    expect(isOrderCancellable('OUT_FOR_DELIVERY')).toBe(false);
    expect(isOrderCancellable('DELIVERED')).toBe(false);
    expect(isOrderCancellable('CANCELLED')).toBe(false);
    expect(isOrderTransitionAllowed('OUT_FOR_DELIVERY', 'CANCELLED')).toBe(false);
  });

  it('rejects skipped, backward, and terminal-state transitions', () => {
    expect(isOrderTransitionAllowed('PLACED', 'DELIVERED')).toBe(false);
    expect(isOrderTransitionAllowed('PLACED', 'PREPARING')).toBe(false);
    expect(isOrderTransitionAllowed('PREPARING', 'ACCEPTED')).toBe(false);
    expect(isOrderTransitionAllowed('DELIVERED', 'PLACED')).toBe(false);
    expect(isOrderTransitionAllowed('CANCELLED', 'PLACED')).toBe(false);
    expect(isOrderTerminal('DELIVERED')).toBe(true);
    expect(isOrderTerminal('CANCELLED')).toBe(true);
    expect(isOrderTerminal('PLACED')).toBe(false);
  });
});

describe('snapshot-hash.util', () => {
  const base = {
    userId: 'u1',
    cartId: 'c1',
    cartVersion: 2,
    restaurantId: 'R001',
    address: {
      id: 'a1',
      label: 'Home',
      line1: '12 MG Road',
      line2: null,
      city: 'Bengaluru',
      postalCode: '560001',
      lat: '12.971600',
      lng: '77.594600',
    },
    items: [
      { dishId: 'D0002', quantity: 1, unitPricePaise: 15000 },
      { dishId: 'D0001', quantity: 2, unitPricePaise: 34300 },
    ],
    subtotalPaise: 83600,
    deliveryFeePaise: 0,
    taxAmountPaise: 0,
    totalAmountPaise: 83600,
  };

  it('is deterministic regardless of item ordering', () => {
    const reversed = { ...base, items: [...base.items].reverse() };
    expect(computeOrderSnapshotHash(base)).toBe(computeOrderSnapshotHash(reversed));
  });

  it('changes when price, quantity, address, or total changes', () => {
    const h0 = computeOrderSnapshotHash(base);
    expect(computeOrderSnapshotHash({ ...base, totalAmountPaise: 83700 })).not.toBe(h0);
    expect(
      computeOrderSnapshotHash({ ...base, address: { ...base.address, line1: '99 Other Rd' } }),
    ).not.toBe(h0);
    expect(
      computeOrderSnapshotHash({
        ...base,
        items: [{ dishId: 'D0001', quantity: 3, unitPricePaise: 34300 }],
      }),
    ).not.toBe(h0);
  });

  it('computes deterministic request hashes regardless of key order', () => {
    expect(computeRequestHash({ a: 1, b: 'x' })).toBe(computeRequestHash({ b: 'x', a: 1 }));
  });
});

describe('diet-safety.util & high-value threshold', () => {
  it('enforces VEG, EGG, NONVEG, and JAIN diet rules strictly', () => {
    const vegPlain = { id: '1', name: 'A', vegType: 'veg' as const, jainFriendly: false, spiceLevel: 1, allergens: [] };
    const vegJain = { id: '2', name: 'B', vegType: 'veg' as const, jainFriendly: true, spiceLevel: 1, allergens: [] };
    const egg = { id: '3', name: 'C', vegType: 'egg' as const, jainFriendly: false, spiceLevel: 1, allergens: ['egg'] };
    const nonveg = { id: '4', name: 'D', vegType: 'nonveg' as const, jainFriendly: false, spiceLevel: 1, allergens: [] };

    expect(isDishAllowedForDiet(vegPlain, 'VEG')).toBe(true);
    expect(isDishAllowedForDiet(egg, 'VEG')).toBe(false);
    expect(isDishAllowedForDiet(nonveg, 'VEG')).toBe(false);
    expect(isDishAllowedForDiet(egg, 'EGG')).toBe(true);
    expect(isDishAllowedForDiet(nonveg, 'EGG')).toBe(false);
    expect(isDishAllowedForDiet(nonveg, 'NONVEG')).toBe(true);
    expect(isDishAllowedForDiet(vegPlain, 'JAIN')).toBe(false);
    expect(isDishAllowedForDiet(vegJain, 'JAIN')).toBe(true);
  });

  it('reports allergen, diet, spice, and budget violations as hard blocks', () => {
    const violations = evaluateOrderSafety(
      [
        {
          id: 'D1',
          name: 'Spicy Peanut Curry',
          vegType: 'nonveg',
          jainFriendly: false,
          spiceLevel: 5,
          allergens: ['peanut'],
        },
      ],
      {
        dietPreference: 'VEG',
        excludedAllergens: ['peanut'],
        maxSpiceLevel: 2,
        defaultBudgetPaise: 10000,
      },
      25000,
    );

    const codes = violations.map((v) => v.code);
    expect(codes).toContain('ALLERGEN_VIOLATION');
    expect(codes).toContain('DIET_VIOLATION');
    expect(codes).toContain('SPICE_LIMIT_EXCEEDED');
    expect(codes).toContain('BUDGET_EXCEEDED');
  });

  it('pins high-value threshold at exactly 200000 paise (₹2,000)', () => {
    expect(HIGH_VALUE_THRESHOLD_PAISE).toBe(200_000);
    expect(200_000 > HIGH_VALUE_THRESHOLD_PAISE).toBe(false);
    expect(200_001 > HIGH_VALUE_THRESHOLD_PAISE).toBe(true);
  });
});
