import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { OrderStatus, Prisma } from '@prisma/client';
import { TokenService } from '../auth/token.service';
import { PrismaService } from '../database/prisma.service';
import { evaluateRestaurantAvailability } from '../restaurants/utils/availability.util';
import type {
  ApproveConfirmationDto,
  ApproveHighValueConfirmationDto,
} from './dto/approve-confirmation.dto';
import type { CancelOrderDto } from './dto/cancel-order.dto';
import type { PlaceOrderDto } from './dto/place-order.dto';
import type { PreviewOrderDto } from './dto/preview-order.dto';
import { evaluateOrderSafety, type SafetyViolation } from './utils/diet-safety.util';
import { isOrderCancellable, isOrderTransitionAllowed } from './utils/order-lifecycle.util';
import {
  computeOrderSnapshotHash,
  computeRequestHash,
  type SnapshotAddressInput,
} from './utils/snapshot-hash.util';

export const HIGH_VALUE_THRESHOLD_PAISE = 200_000; // ₹2,000
const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const LEASE_DURATION_MS = 60 * 1000; // 60 seconds

interface LockedCartRow {
  id: string;
  version: number;
  restaurant_id: string | null;
  status: string;
  group_order_id: string | null;
}

interface LockedIdempotencyRow {
  id: string;
  request_hash: string;
  status: string;
  response_status: number | null;
  response_body: Prisma.JsonValue | null;
  updated_at: Date;
}

class DriftInvalidationError extends ConflictException {
  constructor(
    public readonly confirmationId: string,
    payload: Record<string, unknown>,
  ) {
    super(payload);
  }
}

export interface OrderResponse {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  restaurantId: string;
  cartId: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxAmountPaise: number;
  totalAmountPaise: number;
  totalAmountInr: number;
  deliveryAddressSnapshot: Prisma.JsonValue;
  cancelReason: string | null;
  cancelledAt: Date | null;
  placedAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    dishId: string | null;
    dishNameSnapshot: string;
    vegTypeSnapshot: string;
    allergensSnapshot: string[];
    quantity: number;
    unitPriceSnapshotPaise: number;
    lineTotalPaise: number;
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    reason: string | null;
    createdAt: Date;
  }>;
}

function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

function generateOrderNumber(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `TG-${y}${m}${d}-${suffix}`;
}

function safeEqualHex(a: string | null, b: string): boolean {
  if (!a || a.length !== b.length) {
    return false;
  }
  try {
    return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function getLeaseTimestampMs(responseBody: Prisma.JsonValue | null, fallbackUpdatedAt: Date): number {
  if (
    responseBody &&
    typeof responseBody === 'object' &&
    !Array.isArray(responseBody) &&
    typeof (responseBody as Record<string, unknown>).leasedAt === 'string'
  ) {
    const parsed = Date.parse((responseBody as Record<string, unknown>).leasedAt as string);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return new Date(fallbackUpdatedAt).getTime();
}

function validateIdempotencyKey(rawKey?: string): string {
  if (!rawKey || typeof rawKey !== 'string') {
    throw new BadRequestException('Idempotency-Key header is required');
  }
  const key = rawKey.trim();
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(key)) {
    throw new BadRequestException(
      'Idempotency-Key must be 1–128 characters matching [a-zA-Z0-9._:-]',
    );
  }
  return key;
}

@Injectable()
export class OrdersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
  ) {}

  private async loadUserSafetyProfile(
    client: Prisma.TransactionClient | PrismaService,
    userId: string,
  ) {
    const profile = await client.userProfile.findUnique({
      where: { userId },
      select: {
        dietPreference: true,
        maxSpiceLevel: true,
        defaultBudget: true,
        excludedAllergens: { select: { allergenId: true } },
      },
    });
    return {
      dietPreference: profile?.dietPreference ?? 'ANY',
      maxSpiceLevel: profile?.maxSpiceLevel ?? null,
      defaultBudgetPaise: profile?.defaultBudget ?? null,
      excludedAllergens: profile ? profile.excludedAllergens.map((a) => a.allergenId) : [],
    };
  }

  private toSnapshotAddress(addr: {
    id: string;
    label: string;
    line1: string;
    line2: string | null;
    city: string;
    postalCode: string;
    lat: Prisma.Decimal | null;
    lng: Prisma.Decimal | null;
  }): SnapshotAddressInput {
    return {
      id: addr.id,
      label: addr.label,
      line1: addr.line1,
      line2: addr.line2,
      city: addr.city,
      postalCode: addr.postalCode,
      lat: addr.lat === null ? null : addr.lat.toString(),
      lng: addr.lng === null ? null : addr.lng.toString(),
    };
  }

  private async validateCartForOrder(
    tx: Prisma.TransactionClient,
    userId: string,
    cartId: string,
    addressId: string,
    now: Date,
  ): Promise<{
    cartVersion: number;
    restaurant: { id: string; name: string; city: string };
    addressSnapshot: SnapshotAddressInput;
    items: Array<{
      dishId: string;
      name: string;
      vegType: 'veg' | 'nonveg' | 'egg';
      jainFriendly: boolean;
      spiceLevel: number;
      allergens: string[];
      quantity: number;
      unitPricePaise: number;
      lineTotalPaise: number;
    }>;
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxAmountPaise: number;
    totalAmountPaise: number;
    snapshotHash: string;
  }> {
    const cartRows = await tx.$queryRaw<LockedCartRow[]>`
      SELECT "id", "version", "restaurant_id", "status"::text AS "status", "group_order_id"
      FROM "carts"
      WHERE "id" = ${cartId}
        AND "user_id" = ${userId}
        AND "group_order_id" IS NULL
      FOR UPDATE
    `;
    const lockedCart = cartRows[0];
    if (!lockedCart || lockedCart.status !== 'ACTIVE') {
      throw new ConflictException({
        code: 'CART_NOT_ACTIVE',
        message: 'Active personal cart not found',
      });
    }
    if (!lockedCart.restaurant_id) {
      throw new ConflictException({
        code: 'CART_EMPTY',
        message: 'Cart is empty',
      });
    }

    const cartItems = await tx.cartItem.findMany({
      where: { cartId: lockedCart.id, addedByUserId: userId },
      select: {
        dishId: true,
        quantity: true,
        unitPriceSnapshot: true,
        dish: {
          select: {
            id: true,
            restaurantId: true,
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
      orderBy: [{ dishId: 'asc' }],
    });

    if (cartItems.length === 0) {
      throw new ConflictException({
        code: 'CART_EMPTY',
        message: 'Cart is empty',
      });
    }

    const restaurant = await tx.restaurant.findUnique({
      where: { id: lockedCart.restaurant_id },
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
    });
    if (!restaurant) {
      throw new ConflictException({
        code: 'RESTAURANT_UNAVAILABLE',
        message: 'Restaurant is unavailable',
      });
    }

    const availability = evaluateRestaurantAvailability(restaurant, now);
    if (!availability.isOrderable) {
      throw new ConflictException({
        code: 'RESTAURANT_CLOSED',
        message:
          availability.reason === 'CLOSED_BY_RESTAURANT'
            ? 'Restaurant is currently closed'
            : 'Restaurant is outside operating hours',
      });
    }

    const address = await tx.address.findFirst({
      where: { id: addressId, userId },
      select: {
        id: true,
        label: true,
        line1: true,
        line2: true,
        city: true,
        postalCode: true,
        lat: true,
        lng: true,
      },
    });
    if (!address) {
      throw new NotFoundException('Address not found');
    }

    const driftedDishes: Array<{
      dishId: string;
      snapshotPricePaise: number;
      currentPricePaise: number;
    }> = [];
    const unavailableDishes: string[] = [];

    for (const item of cartItems) {
      if (item.dish.restaurantId !== restaurant.id) {
        throw new ConflictException({
          code: 'RESTAURANT_MISMATCH',
          message: 'Cart contains dishes from multiple restaurants',
        });
      }
      if (!item.dish.isAvailable) {
        unavailableDishes.push(item.dishId);
      }
      if (item.unitPriceSnapshot !== item.dish.price) {
        driftedDishes.push({
          dishId: item.dishId,
          snapshotPricePaise: item.unitPriceSnapshot,
          currentPricePaise: item.dish.price,
        });
      }
    }

    if (unavailableDishes.length > 0) {
      throw new ConflictException({
        code: 'DISH_UNAVAILABLE',
        message: 'One or more dishes in your cart are unavailable',
        dishIds: unavailableDishes,
      });
    }

    if (driftedDishes.length > 0) {
      throw new ConflictException({
        code: 'PRICE_DRIFT',
        message:
          'One or more dish prices have changed. Update your cart and request a fresh preview.',
        driftedDishes,
      });
    }

    const items = cartItems.map((item) => {
      const unitPricePaise = item.unitPriceSnapshot;
      return {
        dishId: item.dishId,
        name: item.dish.name,
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        spiceLevel: item.dish.spiceLevel,
        allergens: item.dish.allergens.map((a) => a.allergenId),
        quantity: item.quantity,
        unitPricePaise,
        lineTotalPaise: unitPricePaise * item.quantity,
      };
    });

    const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
    const deliveryFeePaise = 0; // No invented charges
    const taxAmountPaise = 0; // No invented charges
    const totalAmountPaise = subtotalPaise + deliveryFeePaise + taxAmountPaise;

    const safetyProfile = await this.loadUserSafetyProfile(tx, userId);
    const violations: SafetyViolation[] = evaluateOrderSafety(
      items.map((i) => ({
        id: i.dishId,
        name: i.name,
        vegType: i.vegType,
        jainFriendly: i.jainFriendly,
        spiceLevel: i.spiceLevel,
        allergens: i.allergens,
      })),
      safetyProfile,
      totalAmountPaise,
    );
    if (violations.length > 0) {
      throw new ConflictException({
        code: violations[0].code,
        message: 'Order violates dietary, allergen, spice, or budget policy',
        violations,
      });
    }

    const addressSnapshot = this.toSnapshotAddress(address);
    const snapshotHash = computeOrderSnapshotHash({
      userId,
      cartId: lockedCart.id,
      cartVersion: lockedCart.version,
      restaurantId: restaurant.id,
      address: addressSnapshot,
      items: items.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
      subtotalPaise,
      deliveryFeePaise,
      taxAmountPaise,
      totalAmountPaise,
    });

    return {
      cartVersion: lockedCart.version,
      restaurant: { id: restaurant.id, name: restaurant.name, city: restaurant.city },
      addressSnapshot,
      items,
      subtotalPaise,
      deliveryFeePaise,
      taxAmountPaise,
      totalAmountPaise,
      snapshotHash,
    };
  }

  private toOrderResponse(order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    restaurantId: string;
    cartId: string;
    subtotal: number;
    deliveryFee: number;
    taxAmount: number;
    totalAmount: number;
    deliveryAddressSnapshot: Prisma.JsonValue;
    cancelReason: string | null;
    cancelledAt: Date | null;
    placedAt: Date;
    updatedAt: Date;
    items: Array<{
      id: string;
      dishId: string | null;
      dishNameSnapshot: string;
      vegTypeSnapshot: string;
      allergensSnapshot: string[];
      quantity: number;
      unitPriceSnapshot: number;
      lineTotal: number;
    }>;
    statusHistory: Array<{
      id: string;
      fromStatus: OrderStatus | null;
      toStatus: OrderStatus;
      reason: string | null;
      createdAt: Date;
    }>;
  }): OrderResponse {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      restaurantId: order.restaurantId,
      cartId: order.cartId,
      subtotalPaise: order.subtotal,
      deliveryFeePaise: order.deliveryFee,
      taxAmountPaise: order.taxAmount,
      totalAmountPaise: order.totalAmount,
      totalAmountInr: paiseToInr(order.totalAmount),
      deliveryAddressSnapshot: order.deliveryAddressSnapshot,
      cancelReason: order.cancelReason,
      cancelledAt: order.cancelledAt,
      placedAt: order.placedAt,
      updatedAt: order.updatedAt,
      items: order.items.map((i) => ({
        id: i.id,
        dishId: i.dishId,
        dishNameSnapshot: i.dishNameSnapshot,
        vegTypeSnapshot: i.vegTypeSnapshot,
        allergensSnapshot: i.allergensSnapshot,
        quantity: i.quantity,
        unitPriceSnapshotPaise: i.unitPriceSnapshot,
        lineTotalPaise: i.lineTotal,
      })),
      statusHistory: order.statusHistory.map((h) => ({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        reason: h.reason,
        createdAt: h.createdAt,
      })),
    };
  }

  private async fetchOrderResponse(
    client: Prisma.TransactionClient | PrismaService,
    orderId: string,
    userId: string,
  ): Promise<OrderResponse> {
    const order = await client.order.findFirst({
      where: { id: orderId, userId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        restaurantId: true,
        cartId: true,
        subtotal: true,
        deliveryFee: true,
        taxAmount: true,
        totalAmount: true,
        deliveryAddressSnapshot: true,
        cancelReason: true,
        cancelledAt: true,
        placedAt: true,
        updatedAt: true,
        items: {
          select: {
            id: true,
            dishId: true,
            dishNameSnapshot: true,
            vegTypeSnapshot: true,
            allergensSnapshot: true,
            quantity: true,
            unitPriceSnapshot: true,
            lineTotal: true,
          },
          orderBy: { dishNameSnapshot: 'asc' },
        },
        statusHistory: {
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            reason: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return this.toOrderResponse(order);
  }

  /**
   * POST /orders/preview
   * Validates active personal cart, availability, price drift, owned address, and
   * hard diet/allergen/spice/budget policies. Issues a 10-minute previewToken
   * that CANNOT place an order by itself.
   */
  async previewOrder(userId: string, dto: PreviewOrderDto, now: Date = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const cart = await tx.cart.findFirst({
        where: { userId, status: 'ACTIVE', groupOrderId: null },
        select: { id: true },
      });
      if (!cart) {
        throw new ConflictException({
          code: 'CART_EMPTY',
          message: 'Active personal cart not found',
        });
      }

      const validated = await this.validateCartForOrder(tx, userId, cart.id, dto.addressId, now);

      // Invalidate all previous PENDING confirmations for this cart.
      await tx.orderConfirmation.updateMany({
        where: { cartId: cart.id, status: 'PENDING' },
        data: { status: 'INVALIDATED' },
      });

      const previewToken = this.tokenService.generateOpaqueToken();
      const tokenHash = this.tokenService.hashToken(previewToken);
      const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);
      const requiresHighValueAck = validated.totalAmountPaise > HIGH_VALUE_THRESHOLD_PAISE;

      const confirmation = await tx.orderConfirmation.create({
        data: {
          tokenHash,
          userId,
          cartId: cart.id,
          cartVersion: validated.cartVersion,
          cartSnapshotHash: validated.snapshotHash,
          addressId: validated.addressSnapshot.id,
          totalAmount: validated.totalAmountPaise,
          requiresHighValueAck,
          status: 'PENDING',
          expiresAt,
        },
        select: { id: true, expiresAt: true },
      });

      return {
        confirmationId: confirmation.id,
        previewToken,
        expiresAt: confirmation.expiresAt,
        cartId: cart.id,
        cartVersion: validated.cartVersion,
        restaurant: validated.restaurant,
        deliveryAddress: validated.addressSnapshot,
        items: validated.items.map((i) => ({
          ...i,
          unitPriceInr: paiseToInr(i.unitPricePaise),
          lineTotalInr: paiseToInr(i.lineTotalPaise),
        })),
        pricing: {
          subtotalPaise: validated.subtotalPaise,
          deliveryFeePaise: validated.deliveryFeePaise,
          taxAmountPaise: validated.taxAmountPaise,
          totalAmountPaise: validated.totalAmountPaise,
          totalAmountInr: paiseToInr(validated.totalAmountPaise),
        },
        requiresHighValueAck,
        highValueThresholdPaise: HIGH_VALUE_THRESHOLD_PAISE,
        nextStep: 'USER_APPROVAL_REQUIRED',
      };
    });
  }

  /**
   * POST /orders/confirmations/:id/approve
   * HUMAN HTTP API ONLY — NEVER expose as an AI/MCP tool.
   */
  async approveConfirmation(
    userId: string,
    confirmationId: string,
    dto: ApproveConfirmationDto,
    now: Date = new Date(),
  ) {
    const tokenHash = this.tokenService.hashToken(dto.previewToken);
    const confirmation = await this.prisma.orderConfirmation.findFirst({
      where: { id: confirmationId, userId },
      select: {
        id: true,
        tokenHash: true,
        status: true,
        expiresAt: true,
        totalAmount: true,
        requiresHighValueAck: true,
        approvedAt: true,
      },
    });

    if (!confirmation) {
      throw new NotFoundException('Order confirmation not found');
    }
    if (!safeEqualHex(confirmation.tokenHash, tokenHash)) {
      throw new UnauthorizedException('Invalid preview token');
    }
    if (confirmation.status !== 'PENDING') {
      throw new ConflictException({
        code: 'CONFIRMATION_NOT_PENDING',
        message: 'Order confirmation is no longer pending',
      });
    }
    if (confirmation.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.orderConfirmation.updateMany({
        where: { id: confirmation.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      throw new ConflictException({
        code: 'CONFIRMATION_EXPIRED',
        message: 'Order confirmation has expired. Request a fresh preview.',
      });
    }
    if (confirmation.totalAmount !== dto.expectedTotalPaise) {
      throw new ConflictException({
        code: 'TOTAL_MISMATCH',
        message: 'Expected total does not match preview total',
      });
    }
    if (confirmation.approvedAt !== null) {
      throw new ConflictException({
        code: 'ALREADY_APPROVED',
        message: 'Order confirmation has already been approved',
      });
    }

    const approvalToken = this.tokenService.generateOpaqueToken();
    const approvalTokenHash = this.tokenService.hashToken(approvalToken);

    const updated = await this.prisma.orderConfirmation.updateMany({
      where: {
        id: confirmation.id,
        userId,
        tokenHash,
        status: 'PENDING',
        approvedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        approvedAt: now,
        approvalTokenHash,
      },
    });
    if (updated.count !== 1) {
      throw new ConflictException({
        code: 'APPROVAL_CONFLICT',
        message: 'Order confirmation could not be approved; please request a fresh preview.',
      });
    }

    return {
      confirmationId: confirmation.id,
      approvalToken,
      approvedAt: now,
      expiresAt: confirmation.expiresAt,
      totalAmountPaise: confirmation.totalAmount,
      requiresHighValueAck: confirmation.requiresHighValueAck,
      nextStep: confirmation.requiresHighValueAck
        ? 'HIGH_VALUE_RECONFIRMATION_REQUIRED'
        : 'READY_TO_PLACE_ORDER',
    };
  }

  /**
   * POST /orders/confirmations/:id/approve-high-value
   * HUMAN HTTP API ONLY — NEVER expose as an AI/MCP tool.
   * Required only when totalAmount > 200000 paise (₹2,000).
   */
  async approveHighValueConfirmation(
    userId: string,
    confirmationId: string,
    dto: ApproveHighValueConfirmationDto,
    now: Date = new Date(),
  ) {
    const approvalTokenHash = this.tokenService.hashToken(dto.approvalToken);
    const confirmation = await this.prisma.orderConfirmation.findFirst({
      where: { id: confirmationId, userId },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        totalAmount: true,
        requiresHighValueAck: true,
        approvedAt: true,
        highValueApprovedAt: true,
        approvalTokenHash: true,
      },
    });

    if (!confirmation) {
      throw new NotFoundException('Order confirmation not found');
    }
    if (!confirmation.requiresHighValueAck) {
      throw new BadRequestException('High-value reconfirmation is not required for this order');
    }
    if (
      confirmation.approvedAt === null ||
      !safeEqualHex(confirmation.approvalTokenHash, approvalTokenHash)
    ) {
      throw new UnauthorizedException('Invalid or missing prior approval');
    }
    if (confirmation.status !== 'PENDING') {
      throw new ConflictException({
        code: 'CONFIRMATION_NOT_PENDING',
        message: 'Order confirmation is no longer pending',
      });
    }
    if (confirmation.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.orderConfirmation.updateMany({
        where: { id: confirmation.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      throw new ConflictException({
        code: 'CONFIRMATION_EXPIRED',
        message: 'Order confirmation has expired. Request a fresh preview.',
      });
    }
    if (confirmation.totalAmount !== dto.expectedTotalPaise) {
      throw new ConflictException({
        code: 'TOTAL_MISMATCH',
        message: 'Expected total does not match preview total',
      });
    }
    if (confirmation.highValueApprovedAt !== null) {
      throw new ConflictException({
        code: 'ALREADY_HIGH_VALUE_APPROVED',
        message: 'High-value reconfirmation has already been recorded',
      });
    }

    const updated = await this.prisma.orderConfirmation.updateMany({
      where: {
        id: confirmation.id,
        userId,
        approvalTokenHash,
        status: 'PENDING',
        approvedAt: { not: null },
        highValueApprovedAt: null,
        expiresAt: { gt: now },
      },
      data: { highValueApprovedAt: now },
    });
    if (updated.count !== 1) {
      throw new ConflictException({
        code: 'APPROVAL_CONFLICT',
        message: 'High-value reconfirmation could not be recorded',
      });
    }

    return {
      confirmationId: confirmation.id,
      highValueApprovedAt: now,
      expiresAt: confirmation.expiresAt,
      totalAmountPaise: confirmation.totalAmount,
      nextStep: 'READY_TO_PLACE_ORDER',
    };
  }

  /**
   * Acquires or recovers an idempotency lease using a fencing token stored inside
   * `response_body.leaseToken`. Guarantees no concurrent execution and crash recovery.
   */
  private async acquireIdempotencyLease(
    userId: string,
    operation: string,
    idempotencyKey: string,
    requestHash: string,
    confirmationId: string,
    now: Date,
  ): Promise<
    | { kind: 'cached'; responseStatus: number; responseBody: unknown }
    | { kind: 'acquired'; recordId: string; leaseToken: string }
  > {
    const newId = randomUUID();
    const leaseToken = randomUUID();
    const expiresAt = new Date(now.getTime() + IDEMPOTENCY_TTL_MS);
    const leasePayload = { leaseToken, leasedAt: now.toISOString() };
    const leaseJson = JSON.stringify(leasePayload);

    return this.prisma.$transaction(async (tx) => {
      // Atomic conflict-safe insert; timestamps use typed ISO parameters with explicit UTC leasedAt.
      await tx.$executeRaw`
        INSERT INTO "idempotency_records"
          ("id", "user_id", "operation", "idempotency_key", "request_hash", "status", "response_body", "expires_at", "created_at", "updated_at")
        VALUES
          (${newId}, ${userId}, ${operation}, ${idempotencyKey}, ${requestHash}, 'IN_PROGRESS'::"IdempotencyStatus", ${leaseJson}::jsonb, ${expiresAt}, ${now}, ${now})
        ON CONFLICT ("user_id", "operation", "idempotency_key") DO NOTHING
      `;

      const rows = await tx.$queryRaw<LockedIdempotencyRow[]>`
        SELECT "id", "request_hash", "status"::text AS "status", "response_status", "response_body", "updated_at"
        FROM "idempotency_records"
        WHERE "user_id" = ${userId}
          AND "operation" = ${operation}
          AND "idempotency_key" = ${idempotencyKey}
        FOR UPDATE
      `;
      const row = rows[0];
      if (!row) {
        throw new ConflictException('Unable to acquire idempotency lock');
      }

      if (row.request_hash !== requestHash) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSE',
          message: 'Idempotency-Key was already used with a different request payload',
        });
      }

      if (row.status === 'COMPLETED') {
        return {
          kind: 'cached',
          responseStatus: row.response_status ?? 201,
          responseBody: row.response_body,
        };
      }

      // Newly inserted row belongs to us immediately.
      if (row.id === newId) {
        return { kind: 'acquired', recordId: row.id, leaseToken };
      }

      // Check lease age for IN_PROGRESS rows using explicit UTC ISO leasedAt when present.
      if (row.status === 'IN_PROGRESS') {
        const leasedAtMs = getLeaseTimestampMs(row.response_body, row.updated_at);
        const ageMs = now.getTime() - leasedAtMs;
        if (ageMs < LEASE_DURATION_MS) {
          throw new ConflictException({
            code: 'REQUEST_IN_PROGRESS',
            message: 'A request with this Idempotency-Key is already in progress',
          });
        }
      }

      // For BOTH stale IN_PROGRESS leases AND FAILED records, check if an order already committed.
      const existingOrder = await tx.order.findFirst({
        where: { confirmationId, userId },
        select: { id: true },
      });
      if (existingOrder) {
        const recoveredBody = await this.fetchOrderResponse(tx, existingOrder.id, userId);
        await tx.idempotencyRecord.update({
          where: { id: row.id },
          data: {
            status: 'COMPLETED',
            responseStatus: 201,
            responseBody: recoveredBody as unknown as Prisma.InputJsonValue,
            updatedAt: now,
          },
        });
        return { kind: 'cached', responseStatus: 201, responseBody: recoveredBody };
      }

      // Reclaim stale IN_PROGRESS lease or FAILED record using typed UTC-consistent Prisma update.
      await tx.idempotencyRecord.update({
        where: { id: row.id },
        data: {
          status: 'IN_PROGRESS',
          responseStatus: null,
          responseBody: leasePayload,
          updatedAt: now,
        },
      });
      return { kind: 'acquired', recordId: row.id, leaseToken };
    });
  }

  /**
   * POST /orders
   * Requires server-verified approval state (and highValueApprovedAt when > ₹2,000),
   * fencing-token idempotency, row-level locking, and full transactional rollback.
   */
  async placeOrder(
    userId: string,
    dto: PlaceOrderDto,
    rawIdempotencyKey?: string,
    now: Date = new Date(),
  ): Promise<{ statusCode: number; body: OrderResponse }> {
    const idempotencyKey = validateIdempotencyKey(rawIdempotencyKey);
    const approvalTokenHash = this.tokenService.hashToken(dto.approvalToken);
    const requestHash = computeRequestHash({
      confirmationId: dto.confirmationId,
      approvalTokenHash,
    });

    const lease = await this.acquireIdempotencyLease(
      userId,
      'place_order',
      idempotencyKey,
      requestHash,
      dto.confirmationId,
      now,
    );

    if (lease.kind === 'cached') {
      return {
        statusCode: lease.responseStatus,
        body: lease.responseBody as OrderResponse,
      };
    }

    try {
      const created = await this.executePlaceOrderTransaction(
        userId,
        dto.confirmationId,
        approvalTokenHash,
        lease.recordId,
        lease.leaseToken,
        now,
      );
      return { statusCode: 201, body: created };
    } catch (err: unknown) {
      // Mark lease FAILED only if we still own the fencing token (typed UTC-consistent update).
      await this.prisma.idempotencyRecord.updateMany({
        where: {
          id: lease.recordId,
          status: 'IN_PROGRESS',
          responseBody: {
            path: ['leaseToken'],
            equals: lease.leaseToken,
          },
        },
        data: {
          status: 'FAILED',
          updatedAt: new Date(),
        },
      });

      // If drift invalidated the confirmation inside a rolled-back TX, persist INVALIDATED safely now.
      if (err instanceof DriftInvalidationError) {
        await this.prisma.orderConfirmation.updateMany({
          where: { id: err.confirmationId, userId, status: 'PENDING' },
          data: { status: 'INVALIDATED' },
        });
      }
      throw err;
    }
  }

  /**
   * @internal Exposed strictly for transactional rollback testing; callers must use `placeOrder()`.
   */
  async executePlaceOrderTransaction(
    userId: string,
    confirmationId: string,
    approvalTokenHash: string,
    idempotencyRecordId: string,
    leaseToken: string,
    now: Date = new Date(),
  ): Promise<OrderResponse> {
    return this.prisma.$transaction(async (tx) => {
      const confirmation = await tx.orderConfirmation.findFirst({
        where: { id: confirmationId, userId },
        select: {
          id: true,
          userId: true,
          cartId: true,
          cartVersion: true,
          cartSnapshotHash: true,
          addressId: true,
          totalAmount: true,
          requiresHighValueAck: true,
          status: true,
          approvedAt: true,
          highValueApprovedAt: true,
          approvalTokenHash: true,
          expiresAt: true,
        },
      });

      if (!confirmation) {
        throw new NotFoundException('Order confirmation not found');
      }
      if (confirmation.status !== 'PENDING') {
        throw new ConflictException({
          code: 'CONFIRMATION_NOT_PENDING',
          message: 'Order confirmation has already been used or invalidated',
        });
      }
      if (confirmation.expiresAt.getTime() <= now.getTime()) {
        throw new DriftInvalidationError(confirmation.id, {
          code: 'CONFIRMATION_EXPIRED',
          message: 'Order confirmation has expired. Request a fresh preview.',
        });
      }
      if (
        confirmation.approvedAt === null ||
        !safeEqualHex(confirmation.approvalTokenHash, approvalTokenHash)
      ) {
        throw new UnauthorizedException('Explicit user approval is required before placing an order');
      }
      if (confirmation.requiresHighValueAck && confirmation.highValueApprovedAt === null) {
        throw new ConflictException({
          code: 'HIGH_VALUE_RECONFIRMATION_REQUIRED',
          message: 'Orders exceeding ₹2,000 require explicit second confirmation',
        });
      }

      let validated;
      try {
        validated = await this.validateCartForOrder(
          tx,
          userId,
          confirmation.cartId,
          confirmation.addressId,
          now,
        );
      } catch (err: unknown) {
        if (err instanceof ConflictException || err instanceof NotFoundException) {
          const response = err.getResponse();
          const payload =
            typeof response === 'object' && response !== null
              ? { ...(response as Record<string, unknown>) }
              : { code: 'ORDER_STATE_CHANGED', message: String(response) };
          throw new DriftInvalidationError(confirmation.id, payload);
        }
        throw err;
      }

      if (
        validated.cartVersion !== confirmation.cartVersion ||
        validated.snapshotHash !== confirmation.cartSnapshotHash ||
        validated.totalAmountPaise !== confirmation.totalAmount
      ) {
        throw new DriftInvalidationError(confirmation.id, {
          code: 'PREVIEW_SNAPSHOT_MISMATCH',
          message: 'Order details changed since preview. Request a fresh preview and approval.',
        });
      }

      // Atomic single-use confirmation consumption using typed Prisma updateMany
      // so UTC TIMESTAMP(3) comparisons never drift under non-UTC DB session timezones.
      const consumed = await tx.orderConfirmation.updateMany({
        where: {
          id: confirmation.id,
          userId,
          status: 'PENDING',
          cartVersion: confirmation.cartVersion,
          expiresAt: { gt: now },
        },
        data: {
          status: 'CONSUMED',
          consumedAt: now,
        },
      });
      if (consumed.count !== 1) {
        throw new ConflictException({
          code: 'CONFIRMATION_ALREADY_CONSUMED',
          message: 'Order confirmation was already consumed or invalidated',
        });
      }

      const order = await tx.order.create({
        data: {
          orderNumber: generateOrderNumber(now),
          userId,
          restaurantId: validated.restaurant.id,
          cartId: confirmation.cartId,
          confirmationId: confirmation.id,
          status: 'PLACED',
          subtotal: validated.subtotalPaise,
          deliveryFee: validated.deliveryFeePaise,
          taxAmount: validated.taxAmountPaise,
          totalAmount: validated.totalAmountPaise,
          deliveryAddressSnapshot: validated.addressSnapshot as unknown as Prisma.InputJsonValue,
          placedAt: now,
          items: {
            create: validated.items.map((item) => ({
              dishId: item.dishId,
              dishNameSnapshot: item.name,
              vegTypeSnapshot: item.vegType,
              allergensSnapshot: item.allergens,
              quantity: item.quantity,
              unitPriceSnapshot: item.unitPricePaise,
              lineTotal: item.lineTotalPaise,
            })),
          },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: 'PLACED',
              actorUserId: userId,
              reason: 'Order placed with verified user approval',
              createdAt: now,
            },
          },
        },
        select: { id: true },
      });

      // Transition cart to immutable CHECKED_OUT and bump version.
      await tx.cart.update({
        where: { id: confirmation.cartId },
        data: { status: 'CHECKED_OUT', version: { increment: 1 } },
      });

      const responseBody = await this.fetchOrderResponse(tx, order.id, userId);

      // Fencing-token check prevents stale lease workers from committing duplicates (UTC-consistent Prisma write).
      const completed = await tx.idempotencyRecord.updateMany({
        where: {
          id: idempotencyRecordId,
          status: 'IN_PROGRESS',
          responseBody: {
            path: ['leaseToken'],
            equals: leaseToken,
          },
        },
        data: {
          status: 'COMPLETED',
          responseStatus: 201,
          responseBody: responseBody as unknown as Prisma.InputJsonValue,
          updatedAt: now,
        },
      });
      if (completed.count !== 1) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_LEASE_LOST',
          message: 'Idempotency lease was superseded; transaction rolled back',
        });
      }

      return responseBody;
    });
  }

  /**
   * Lists authenticated user's orders in a single Prisma query (zero N+1) with safe pagination (max 50).
   */
  async listOrders(userId: string, page = 1, limit = 20): Promise<OrderResponse[]> {
    const safePage = Math.max(1, Math.trunc(page));
    const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit)));

    const orders = await this.prisma.order.findMany({
      where: { userId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        restaurantId: true,
        cartId: true,
        subtotal: true,
        deliveryFee: true,
        taxAmount: true,
        totalAmount: true,
        deliveryAddressSnapshot: true,
        cancelReason: true,
        cancelledAt: true,
        placedAt: true,
        updatedAt: true,
        items: {
          select: {
            id: true,
            dishId: true,
            dishNameSnapshot: true,
            vegTypeSnapshot: true,
            allergensSnapshot: true,
            quantity: true,
            unitPriceSnapshot: true,
            lineTotal: true,
          },
          orderBy: { dishNameSnapshot: 'asc' },
        },
        statusHistory: {
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            reason: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });

    return orders.map((order) => this.toOrderResponse(order));
  }

  async getOrderById(userId: string, orderId: string): Promise<OrderResponse> {
    return this.fetchOrderResponse(this.prisma, orderId, userId);
  }

  /**
   * Concurrency-safe centralized lifecycle transition helper.
   */
  async transitionOrderStatus(
    orderId: string,
    expectedCurrent: OrderStatus,
    nextStatus: OrderStatus,
    actorUserId: string | null,
    reason?: string,
    now: Date = new Date(),
  ): Promise<OrderResponse> {
    if (!isOrderTransitionAllowed(expectedCurrent, nextStatus)) {
      throw new ConflictException({
        code: 'INVALID_STATUS_TRANSITION',
        message: `Transition ${expectedCurrent} -> ${nextStatus} is not allowed`,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: {
          id: orderId,
          status: expectedCurrent,
        },
        data: {
          status: nextStatus,
          ...(nextStatus === 'CANCELLED'
            ? { cancelReason: reason ?? null, cancelledAt: now }
            : {}),
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException({
          code: 'STATUS_CONFLICT',
          message: 'Order status changed concurrently; please refresh and retry',
        });
      }

      await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: expectedCurrent,
          toStatus: nextStatus,
          actorUserId,
          reason: reason ?? null,
          createdAt: now,
        },
      });

      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { userId: true },
      });
      return this.fetchOrderResponse(tx, orderId, order.userId);
    });
  }

  /**
   * POST /orders/:id/cancel
   * Allowed ONLY from PLACED, ACCEPTED, or PREPARING (never after OUT_FOR_DELIVERY).
   */
  async cancelOrder(
    userId: string,
    orderId: string,
    dto: CancelOrderDto,
    now: Date = new Date(),
  ): Promise<OrderResponse> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: { id: true, status: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (!isOrderCancellable(order.status)) {
      throw new ConflictException({
        code: 'ORDER_NOT_CANCELLABLE',
        message: `Order cannot be cancelled from status ${order.status}`,
      });
    }

    return this.transitionOrderStatus(
      order.id,
      order.status,
      'CANCELLED',
      userId,
      dto.reason?.trim() || 'Cancelled by customer',
      now,
    );
  }
}
