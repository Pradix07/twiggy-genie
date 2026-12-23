import 'reflect-metadata';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { CartService } from '../src/cart/cart.service';
import { AddCartItemDto } from '../src/cart/dto/add-cart-item.dto';
import { UpdateCartItemDto } from '../src/cart/dto/update-cart-item.dto';
import type { PrismaService } from '../src/database/prisma.service';

describe('Cart DTO validation', () => {
  it('accepts valid quantity boundaries (1 and 50) and rejects 0, -1, 51, and non-integers', async () => {
    for (const q of [1, 50]) {
      const dto = Object.assign(new AddCartItemDto(), { dishId: 'D0001', quantity: q });
      expect(await validate(dto)).toHaveLength(0);
    }

    for (const q of [0, -1, 51, 1.5]) {
      const dto = Object.assign(new AddCartItemDto(), { dishId: 'D0001', quantity: q });
      expect((await validate(dto)).some((e) => e.property === 'quantity')).toBe(true);
    }

    const badUpdate = Object.assign(new UpdateCartItemDto(), { quantity: 51 });
    expect((await validate(badUpdate)).some((e) => e.property === 'quantity')).toBe(true);
  });

  it('rejects empty dishId on AddCartItemDto', async () => {
    const dto = Object.assign(new AddCartItemDto(), { dishId: '', quantity: 1 });
    expect((await validate(dto)).some((e) => e.property === 'dishId')).toBe(true);
  });
});

describe('CartService business guards (unit)', () => {
  const daytimeIst = new Date('2026-12-23T14:00:00+05:30');

  it('returns id=null, version=0, items=[], subtotalPaise=0 when no active cart exists', async () => {
    const mockPrisma = {
      cart: { findFirst: vi.fn().mockResolvedValueOnce(null) },
    } as unknown as PrismaService;
    const service = new CartService(mockPrisma);

    const res = await service.getCart('user-1', daytimeIst);
    expect(res).toEqual({
      id: null,
      status: null,
      version: 0,
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotalPaise: 0,
      subtotalInr: 0,
      priceChangedAny: false,
      updatedAt: null,
    });
  });

  it('rejects unavailable dish with 409 Conflict without touching cart', async () => {
    const tx = {
      dish: {
        findUnique: vi.fn().mockResolvedValueOnce({
          id: 'D0001',
          restaurantId: 'R001',
          price: 34300,
          isAvailable: false,
          restaurant: {
            id: 'R001',
            isOpen: true,
            openMinute: 600,
            closeMinute: 1380,
            spansMidnight: false,
            timezone: 'Asia/Kolkata',
          },
        }),
      },
      $executeRaw: vi.fn(),
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;
    const service = new CartService(mockPrisma);

    await expect(service.addItem('user-1', { dishId: 'D0001', quantity: 1 }, daytimeIst)).rejects.toThrow(
      ConflictException,
    );
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('rejects missing dish with 404 NotFoundException', async () => {
    const tx = {
      dish: { findUnique: vi.fn().mockResolvedValueOnce(null) },
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;
    const service = new CartService(mockPrisma);

    await expect(service.addItem('user-1', { dishId: 'D9999', quantity: 1 }, daytimeIst)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('calculates subtotal from unitPriceSnapshotPaise and flags priceChanged on drift', async () => {
    const mockPrisma = {
      cart: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'cart-1' }),
        findUnique: vi.fn().mockResolvedValueOnce({
          id: 'cart-1',
          status: 'ACTIVE',
          version: 2,
          updatedAt: new Date(),
          restaurant: {
            id: 'R001',
            name: 'Chaat Hub 1',
            city: 'Bengaluru',
            isOpen: true,
            openMinute: 600,
            closeMinute: 1380,
            spansMidnight: false,
            timezone: 'Asia/Kolkata',
          },
          items: [
            {
              id: 'item-1',
              dishId: 'D0001',
              quantity: 2,
              unitPriceSnapshot: 30000, // snapshot differs from live price 34300
              dish: {
                name: 'Mysore Masala Dosa',
                vegType: 'veg',
                jainFriendly: false,
                spiceLevel: 4,
                price: 34300,
                isAvailable: true,
                allergens: [],
              },
            },
          ],
        }),
      },
    } as unknown as PrismaService;
    const service = new CartService(mockPrisma);

    const view = await service.getCart('user-1', daytimeIst);
    expect(view.version).toBe(2);
    expect(view.subtotalPaise).toBe(60000); // 30000 * 2 (snapshot, NOT live 34300)
    expect(view.subtotalInr).toBe(600);
    expect(view.priceChangedAny).toBe(true);
    expect(view.items[0].unitPriceSnapshotPaise).toBe(30000);
    expect(view.items[0].currentPricePaise).toBe(34300);
    expect(view.items[0].priceChanged).toBe(true);
  });
});
