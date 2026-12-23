import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  evaluateRestaurantAvailability,
  type RestaurantAvailability,
} from '../restaurants/utils/availability.util';
import { MAX_CART_ITEM_QUANTITY, type AddCartItemDto } from './dto/add-cart-item.dto';
import type { UpdateCartItemDto } from './dto/update-cart-item.dto';

export interface CartItemResponse {
  id: string;
  dishId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  isAvailable: boolean;
  quantity: number;
  unitPriceSnapshotPaise: number;
  unitPriceSnapshotInr: number;
  currentPricePaise: number;
  currentPriceInr: number;
  priceChanged: boolean;
  lineTotalPaise: number;
  lineTotalInr: number;
}

export interface CartResponse {
  id: string | null;
  status: 'ACTIVE' | null;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    availability: RestaurantAvailability;
  } | null;
  items: CartItemResponse[];
  itemCount: number;
  subtotalPaise: number;
  subtotalInr: number;
  priceChangedAny: boolean;
  updatedAt: Date | null;
}

interface LockedCartRow {
  id: string;
  version: number;
  restaurant_id: string | null;
}

function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

function emptyCartResponse(): CartResponse {
  return {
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
  };
}

@Injectable()
export class CartService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * Ensures exactly one ACTIVE personal cart (group_order_id IS NULL) exists for
   * the user and acquires a row-level FOR UPDATE lock inside the active transaction.
   * Backed by partial unique index `carts_user_id_active_personal_unique`.
   */
  private async lockOrCreateActivePersonalCart(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<LockedCartRow> {
    const newCartId = randomUUID();
    await tx.$executeRaw`
      INSERT INTO "carts" ("id", "user_id", "status", "version", "created_at", "updated_at")
      VALUES (${newCartId}, ${userId}, 'ACTIVE'::"CartStatus", 1, NOW(), NOW())
      ON CONFLICT ("user_id") WHERE "status" = 'ACTIVE' AND "group_order_id" IS NULL
      DO NOTHING
    `;

    const rows = await tx.$queryRaw<LockedCartRow[]>`
      SELECT "id", "version", "restaurant_id"
      FROM "carts"
      WHERE "user_id" = ${userId}
        AND "status" = 'ACTIVE'::"CartStatus"
        AND "group_order_id" IS NULL
      FOR UPDATE
    `;

    const locked = rows[0];
    if (!locked) {
      throw new ConflictException('Unable to acquire active cart lock; please retry');
    }
    return locked;
  }

  /**
   * Locks an existing ACTIVE personal cart row if present (returns null if none exists).
   */
  private async lockExistingActivePersonalCart(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<LockedCartRow | null> {
    const rows = await tx.$queryRaw<LockedCartRow[]>`
      SELECT "id", "version", "restaurant_id"
      FROM "carts"
      WHERE "user_id" = ${userId}
        AND "status" = 'ACTIVE'::"CartStatus"
        AND "group_order_id" IS NULL
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  /**
   * Marks all PENDING OrderConfirmation records for this cart as INVALIDATED
   * whenever cart contents change.
   */
  private async invalidatePendingConfirmations(
    tx: Prisma.TransactionClient,
    cartId: string,
  ): Promise<void> {
    await tx.orderConfirmation.updateMany({
      where: { cartId, status: 'PENDING' },
      data: { status: 'INVALIDATED' },
    });
  }

  private async loadCartView(
    client: Prisma.TransactionClient | PrismaService,
    cartId: string,
    now: Date,
  ): Promise<CartResponse> {
    const cart = await client.cart.findUnique({
      where: { id: cartId },
      select: {
        id: true,
        status: true,
        version: true,
        updatedAt: true,
        restaurant: {
          select: {
            id: true,
            name: true,
            city: true,
            isOpen: true,
            openMinute: true,
            closeMinute: true,
            spansMidnight: true,
            timezone: true,
          },
        },
        items: {
          select: {
            id: true,
            dishId: true,
            quantity: true,
            unitPriceSnapshot: true,
            dish: {
              select: {
                name: true,
                vegType: true,
                jainFriendly: true,
                spiceLevel: true,
                price: true,
                isAvailable: true,
                allergens: {
                  select: { allergenId: true },
                  orderBy: { allergenId: 'asc' },
                },
              },
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });

    if (!cart || cart.status !== 'ACTIVE') {
      return emptyCartResponse();
    }

    let itemCount = 0;
    let subtotalPaise = 0;
    let priceChangedAny = false;

    const items: CartItemResponse[] = cart.items.map((item) => {
      const unitPriceSnapshotPaise = item.unitPriceSnapshot;
      const currentPricePaise = item.dish.price;
      const priceChanged = unitPriceSnapshotPaise !== currentPricePaise;
      if (priceChanged) {
        priceChangedAny = true;
      }

      // Subtotal strictly uses authoritative CartItem.unitPriceSnapshot (paise).
      // Future Order Preview must compare against live Dish.price and reject/re-preview on drift.
      const lineTotalPaise = unitPriceSnapshotPaise * item.quantity;
      itemCount += item.quantity;
      subtotalPaise += lineTotalPaise;

      return {
        id: item.id,
        dishId: item.dishId,
        name: item.dish.name,
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        spiceLevel: item.dish.spiceLevel,
        allergens: item.dish.allergens.map((a) => a.allergenId),
        isAvailable: item.dish.isAvailable,
        quantity: item.quantity,
        unitPriceSnapshotPaise,
        unitPriceSnapshotInr: paiseToInr(unitPriceSnapshotPaise),
        currentPricePaise,
        currentPriceInr: paiseToInr(currentPricePaise),
        priceChanged,
        lineTotalPaise,
        lineTotalInr: paiseToInr(lineTotalPaise),
      };
    });

    return {
      id: cart.id,
      status: 'ACTIVE',
      version: cart.version,
      restaurant: cart.restaurant
        ? {
            id: cart.restaurant.id,
            name: cart.restaurant.name,
            city: cart.restaurant.city,
            availability: evaluateRestaurantAvailability(cart.restaurant, now),
          }
        : null,
      items,
      itemCount,
      subtotalPaise,
      subtotalInr: paiseToInr(subtotalPaise),
      priceChangedAny,
      updatedAt: cart.updatedAt,
    };
  }

  async getCart(userId: string, now: Date = new Date()): Promise<CartResponse> {
    const cart = await this.prisma.cart.findFirst({
      where: {
        userId,
        status: 'ACTIVE',
        groupOrderId: null,
      },
      select: { id: true },
    });

    if (!cart) {
      return emptyCartResponse();
    }

    return this.loadCartView(this.prisma, cart.id, now);
  }

  async addItem(
    userId: string,
    dto: AddCartItemDto,
    now: Date = new Date(),
  ): Promise<CartResponse> {
    const dishId = dto.dishId.trim();
    if (!dishId) {
      throw new BadRequestException('dishId is required');
    }

    return this.prisma.$transaction(async (tx) => {
      const dish = await tx.dish.findUnique({
        where: { id: dishId },
        select: {
          id: true,
          restaurantId: true,
          price: true,
          isAvailable: true,
          restaurant: {
            select: {
              id: true,
              isOpen: true,
              openMinute: true,
              closeMinute: true,
              spansMidnight: true,
              timezone: true,
            },
          },
        },
      });

      if (!dish) {
        throw new NotFoundException('Dish not found');
      }

      if (!dish.isAvailable) {
        throw new ConflictException('Dish is currently unavailable');
      }

      const availability = evaluateRestaurantAvailability(dish.restaurant, now);
      if (!availability.isOrderable) {
        throw new ConflictException(
          availability.reason === 'CLOSED_BY_RESTAURANT'
            ? 'Restaurant is currently closed'
            : 'Restaurant is outside operating hours',
        );
      }

      const cart = await this.lockOrCreateActivePersonalCart(tx, userId);

      if (cart.restaurant_id !== null && cart.restaurant_id !== dish.restaurantId) {
        throw new ConflictException(
          'Cart already contains items from another restaurant. Clear the cart before adding items from a different restaurant.',
        );
      }

      const existingItem = await tx.cartItem.findUnique({
        where: {
          cartId_dishId_addedByUserId: {
            cartId: cart.id,
            dishId: dish.id,
            addedByUserId: userId,
          },
        },
        select: { id: true, quantity: true },
      });

      if (existingItem) {
        const nextQuantity = existingItem.quantity + dto.quantity;
        if (nextQuantity > MAX_CART_ITEM_QUANTITY) {
          throw new BadRequestException(
            `Quantity cannot exceed ${MAX_CART_ITEM_QUANTITY} per dish`,
          );
        }
        // Re-adding an existing dish intentionally refreshes unitPriceSnapshot to authoritative Dish.price.
        await tx.cartItem.update({
          where: { id: existingItem.id },
          data: {
            quantity: nextQuantity,
            unitPriceSnapshot: dish.price,
          },
        });
      } else {
        await tx.cartItem.create({
          data: {
            cartId: cart.id,
            dishId: dish.id,
            addedByUserId: userId,
            quantity: dto.quantity,
            unitPriceSnapshot: dish.price,
          },
        });
      }

      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: dish.restaurantId,
          version: { increment: 1 },
        },
      });
      await this.invalidatePendingConfirmations(tx, cart.id);

      return this.loadCartView(tx, cart.id, now);
    });
  }

  async updateItemQuantity(
    userId: string,
    itemId: string,
    dto: UpdateCartItemDto,
    now: Date = new Date(),
  ): Promise<CartResponse> {
    return this.prisma.$transaction(async (tx) => {
      const cart = await this.lockExistingActivePersonalCart(tx, userId);
      if (!cart) {
        throw new NotFoundException('Cart item not found');
      }

      const item = await tx.cartItem.findFirst({
        where: {
          id: itemId,
          cartId: cart.id,
          addedByUserId: userId,
        },
        select: { id: true },
      });
      if (!item) {
        throw new NotFoundException('Cart item not found');
      }

      // Preserve existing unitPriceSnapshot when updating quantity.
      await tx.cartItem.update({
        where: { id: item.id },
        data: { quantity: dto.quantity },
      });

      await tx.cart.update({
        where: { id: cart.id },
        data: { version: { increment: 1 } },
      });
      await this.invalidatePendingConfirmations(tx, cart.id);

      return this.loadCartView(tx, cart.id, now);
    });
  }

  async removeItem(
    userId: string,
    itemId: string,
    now: Date = new Date(),
  ): Promise<CartResponse> {
    return this.prisma.$transaction(async (tx) => {
      const cart = await this.lockExistingActivePersonalCart(tx, userId);
      if (!cart) {
        throw new NotFoundException('Cart item not found');
      }

      const deleted = await tx.cartItem.deleteMany({
        where: {
          id: itemId,
          cartId: cart.id,
          addedByUserId: userId,
        },
      });
      if (deleted.count === 0) {
        throw new NotFoundException('Cart item not found');
      }

      const remainingCount = await tx.cartItem.count({
        where: { cartId: cart.id },
      });

      await tx.cart.update({
        where: { id: cart.id },
        data: {
          version: { increment: 1 },
          ...(remainingCount === 0 ? { restaurantId: null } : {}),
        },
      });
      await this.invalidatePendingConfirmations(tx, cart.id);

      return this.loadCartView(tx, cart.id, now);
    });
  }

  async clearCart(userId: string, now: Date = new Date()): Promise<CartResponse> {
    return this.prisma.$transaction(async (tx) => {
      const cart = await this.lockExistingActivePersonalCart(tx, userId);
      if (!cart) {
        return emptyCartResponse();
      }

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: null,
          version: { increment: 1 },
        },
      });
      await this.invalidatePendingConfirmations(tx, cart.id);

      return this.loadCartView(tx, cart.id, now);
    });
  }
}
