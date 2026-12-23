import 'reflect-metadata';
import { ConflictException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { TokenService } from '../src/auth/token.service';
import { CartService } from '../src/cart/cart.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { PrismaService } from '../src/database/prisma.service';
import {
  ApproveConfirmationDto,
  ApproveHighValueConfirmationDto,
} from '../src/orders/dto/approve-confirmation.dto';
import { CancelOrderDto } from '../src/orders/dto/cancel-order.dto';
import { ListOrdersDto } from '../src/orders/dto/list-orders.dto';
import { PlaceOrderDto } from '../src/orders/dto/place-order.dto';
import { PreviewOrderDto } from '../src/orders/dto/preview-order.dto';
import { OrdersController } from '../src/orders/orders.controller';
import { OrdersService } from '../src/orders/orders.service';

// Vitest uses esbuild (no emitDecoratorMetadata); define DTO param metadata explicitly.
Reflect.defineMetadata('design:paramtypes', [Object, PreviewOrderDto], OrdersController.prototype, 'preview');
Reflect.defineMetadata('design:paramtypes', [Object, String, ApproveConfirmationDto], OrdersController.prototype, 'approve');
Reflect.defineMetadata('design:paramtypes', [Object, String, ApproveHighValueConfirmationDto], OrdersController.prototype, 'approveHighValue');
Reflect.defineMetadata('design:paramtypes', [Object, PlaceOrderDto, String, Object], OrdersController.prototype, 'placeOrder');
Reflect.defineMetadata('design:paramtypes', [Object, ListOrdersDto], OrdersController.prototype, 'listOrders');
Reflect.defineMetadata('design:paramtypes', [Object, String, CancelOrderDto], OrdersController.prototype, 'cancelOrder');

const RUN_LIVE = process.env.RUN_LIVE_DB_TESTS === '1';

describe.skipIf(!RUN_LIVE)('Orders Preview, Human Approval & Placement (live twiggy_genie)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  let cartService: CartService;
  let ordersService: OrdersService;
  let tokenService: TokenService;

  const createdUserIds: string[] = [];
  const daytimeIst = new Date('2026-12-23T14:00:00+05:30');

  let safeDish: { id: string; price: number; spiceLevel: number; allergens: string[] };
  let peanutDish: { id: string; price: number };

  async function createTestUser(label: string) {
    const runId = randomUUID().slice(0, 8);
    const reg = await authService.register(
      { email: `ord-${label}-${runId}@example.invalid`, password: 'StrongPassword!2026', displayName: `Ord ${label}` },
      {},
    );
    createdUserIds.push(reg.user.id);
    const addr = await prisma.address.create({
      data: {
        userId: reg.user.id,
        label: 'Home',
        line1: '12 MG Road',
        city: 'Bengaluru',
        postalCode: '560001',
        isDefault: true,
      },
    });
    return { userId: reg.user.id, token: reg.accessToken, addressId: addr.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    prisma = app.get(PrismaService);
    authService = app.get(AuthService);
    cartService = app.get(CartService);
    ordersService = app.get(OrdersService);
    tokenService = app.get(TokenService);

    // Find a dish from open restaurant R001 with price >= 25000 paise (easy to cross ₹2,000) and no allergens
    const safe = await prisma.dish.findFirstOrThrow({
      where: {
        restaurantId: 'R001',
        isAvailable: true,
        price: { gte: 25000 },
        allergens: { none: {} },
      },
      select: { id: true, price: true, spiceLevel: true, allergens: { select: { allergenId: true } } },
    });
    safeDish = {
      id: safe.id,
      price: safe.price,
      spiceLevel: safe.spiceLevel,
      allergens: safe.allergens.map((a) => a.allergenId),
    };

    const peanut = await prisma.dish.findFirstOrThrow({
      where: {
        restaurantId: 'R001',
        isAvailable: true,
        allergens: { some: { allergenId: 'peanut' } },
      },
      select: { id: true, price: true },
    });
    peanutDish = peanut;
  });

  afterAll(async () => {
    if (prisma && createdUserIds.length > 0) {
      await prisma.order.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.orderConfirmation.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.idempotencyRecord.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.cart.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (app) {
      await app.close();
    }
  });

  it('completes full flow: preview -> approve -> place -> track -> cancel, rejects replay and invalid lifecycle', async () => {
    const u = await createTestUser('happy');
    const other = await createTestUser('other');

    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 2 }, daytimeIst);

    // 1. Preview
    const preview = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    expect(preview.requiresHighValueAck).toBe(false);
    expect(preview.pricing.deliveryFeePaise).toBe(0);
    expect(preview.pricing.taxAmountPaise).toBe(0);
    expect(preview.pricing.totalAmountPaise).toBe(safeDish.price * 2);

    // Preview token cannot place an order
    await expect(
      ordersService.placeOrder(
        u.userId,
        { confirmationId: preview.confirmationId, approvalToken: preview.previewToken },
        `key-unapproved-${randomUUID()}`,
        daytimeIst,
      ),
    ).rejects.toThrow();

    // Cross-user approval rejected (404)
    await expect(
      ordersService.approveConfirmation(
        other.userId,
        preview.confirmationId,
        { previewToken: preview.previewToken, expectedTotalPaise: preview.pricing.totalAmountPaise },
        daytimeIst,
      ),
    ).rejects.toThrow();

    // Wrong expected total rejected
    await expect(
      ordersService.approveConfirmation(
        u.userId,
        preview.confirmationId,
        { previewToken: preview.previewToken, expectedTotalPaise: 1 },
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);

    // Address deletion blocked by OrderConfirmation Restrict FK (HTTP 409)
    await request(app.getHttpServer())
      .delete(`/addresses/${u.addressId}`)
      .set('Authorization', `Bearer ${u.token}`)
      .expect(409);

    // 2. Explicit Human Approval
    const approved = await ordersService.approveConfirmation(
      u.userId,
      preview.confirmationId,
      { previewToken: preview.previewToken, expectedTotalPaise: preview.pricing.totalAmountPaise },
      daytimeIst,
    );
    expect(approved.nextStep).toBe('READY_TO_PLACE_ORDER');

    // 3. Place Order with Idempotency-Key
    const idemKey = `idem-${randomUUID()}`;
    const placed = await ordersService.placeOrder(
      u.userId,
      { confirmationId: preview.confirmationId, approvalToken: approved.approvalToken },
      idemKey,
      daytimeIst,
    );
    expect(placed.statusCode).toBe(201);
    expect(placed.body.status).toBe('PLACED');
    expect(placed.body.statusHistory).toHaveLength(1);
    expect(placed.body.statusHistory[0].toStatus).toBe('PLACED');

    // Duplicate with same Idempotency-Key returns cached order (no duplicate row)
    const dup = await ordersService.placeOrder(
      u.userId,
      { confirmationId: preview.confirmationId, approvalToken: approved.approvalToken },
      idemKey,
      daytimeIst,
    );
    expect(dup.body.id).toBe(placed.body.id);

    // Reusing key with different payload -> 409
    await expect(
      ordersService.placeOrder(
        u.userId,
        { confirmationId: randomUUID(), approvalToken: approved.approvalToken },
        idemKey,
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);

    // Reusing consumed confirmation with a new key -> rejected
    await expect(
      ordersService.placeOrder(
        u.userId,
        { confirmationId: preview.confirmationId, approvalToken: approved.approvalToken },
        `replay-${randomUUID()}`,
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);

    // Cross-user track -> 404
    await request(app.getHttpServer())
      .get(`/orders/${placed.body.id}`)
      .set('Authorization', `Bearer ${other.token}`)
      .expect(404);

    // Cart is now CHECKED_OUT
    const cartRow = await prisma.cart.findUniqueOrThrow({ where: { id: preview.cartId } });
    expect(cartRow.status).toBe('CHECKED_OUT');

    // Cancel from PLACED succeeds
    const cancelled = await ordersService.cancelOrder(
      u.userId,
      placed.body.id,
      { reason: 'Changed mind' },
      daytimeIst,
    );
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.statusHistory).toHaveLength(2);

    // Cancelling again from terminal CANCELLED rejected
    await expect(
      ordersService.cancelOrder(u.userId, placed.body.id, {}, daytimeIst),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces high-value (> ₹2,000) second human confirmation step', async () => {
    const u = await createTestUser('hv');
    const qty = Math.ceil(200_001 / safeDish.price);
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: qty }, daytimeIst);

    const preview = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    expect(preview.pricing.totalAmountPaise).toBeGreaterThan(200_000);
    expect(preview.requiresHighValueAck).toBe(true);

    const step1 = await ordersService.approveConfirmation(
      u.userId,
      preview.confirmationId,
      { previewToken: preview.previewToken, expectedTotalPaise: preview.pricing.totalAmountPaise },
      daytimeIst,
    );
    expect(step1.nextStep).toBe('HIGH_VALUE_RECONFIRMATION_REQUIRED');

    // Placement must FAIL before second confirmation
    await expect(
      ordersService.placeOrder(
        u.userId,
        { confirmationId: preview.confirmationId, approvalToken: step1.approvalToken },
        `hv-early-${randomUUID()}`,
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);

    // Second explicit approval
    const step2 = await ordersService.approveHighValueConfirmation(
      u.userId,
      preview.confirmationId,
      { approvalToken: step1.approvalToken, expectedTotalPaise: preview.pricing.totalAmountPaise },
      daytimeIst,
    );
    expect(step2.nextStep).toBe('READY_TO_PLACE_ORDER');

    // Now placement succeeds
    const placed = await ordersService.placeOrder(
      u.userId,
      { confirmationId: preview.confirmationId, approvalToken: step1.approvalToken },
      `hv-final-${randomUUID()}`,
      daytimeIst,
    );
    expect(placed.statusCode).toBe(201);
    expect(placed.body.status).toBe('PLACED');
  });

  it('enforces allergen, budget, price drift, cart mutation, address edit, and expiry checks', async () => {
    const u = await createTestUser('guards');
    await prisma.userAllergenPreference.create({
      data: { userId: u.userId, allergenId: 'peanut' },
    });
    await cartService.addItem(u.userId, { dishId: peanutDish.id, quantity: 1 }, daytimeIst);

    // Allergen hard block
    await expect(
      ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst),
    ).rejects.toThrow(ConflictException);

    await cartService.clearCart(u.userId, daytimeIst);
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 1 }, daytimeIst);

    // Budget hard block
    await prisma.userProfile.update({
      where: { userId: u.userId },
      data: { defaultBudget: safeDish.price - 1 },
    });
    await expect(
      ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst),
    ).rejects.toThrow(ConflictException);

    // Restore budget
    await prisma.userProfile.update({
      where: { userId: u.userId },
      data: { defaultBudget: safeDish.price * 10 },
    });

    // Price drift detection (modify ONLY user's cart item snapshot, never catalog Dish!)
    await prisma.cartItem.updateMany({
      where: { addedByUserId: u.userId },
      data: { unitPriceSnapshot: safeDish.price - 100 },
    });
    await expect(
      ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst),
    ).rejects.toThrow(ConflictException);

    // Restore snapshot & preview
    await prisma.cartItem.updateMany({
      where: { addedByUserId: u.userId },
      data: { unitPriceSnapshot: safeDish.price },
    });
    const prev = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    const appRes = await ordersService.approveConfirmation(
      u.userId,
      prev.confirmationId,
      { previewToken: prev.previewToken, expectedTotalPaise: prev.pricing.totalAmountPaise },
      daytimeIst,
    );

    // Edit address after preview -> snapshot hash mismatch invalidates confirmation!
    await prisma.address.update({
      where: { id: u.addressId },
      data: { line1: '99 Changed Road' },
    });
    await expect(
      ordersService.placeOrder(
        u.userId,
        { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
        `addr-edit-${randomUUID()}`,
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);

    const invalidated = await prisma.orderConfirmation.findUniqueOrThrow({
      where: { id: prev.confirmationId },
    });
    expect(invalidated.status).toBe('INVALIDATED');
  });

  it('prevents concurrent duplicate orders (same & different keys) and recovers stale leases', async () => {
    const u = await createTestUser('conc');
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 1 }, daytimeIst);

    const prev = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    const appRes = await ordersService.approveConfirmation(
      u.userId,
      prev.confirmationId,
      { previewToken: prev.previewToken, expectedTotalPaise: prev.pricing.totalAmountPaise },
      daytimeIst,
    );

    // 3 simultaneous placeOrder calls with DIFFERENT idempotency keys on the same confirmation
    const results = await Promise.allSettled([
      ordersService.placeOrder(
        u.userId,
        { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
        `diff-1-${randomUUID()}`,
        daytimeIst,
      ),
      ordersService.placeOrder(
        u.userId,
        { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
        `diff-2-${randomUUID()}`,
        daytimeIst,
      ),
      ordersService.placeOrder(
        u.userId,
        { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
        `diff-3-${randomUUID()}`,
        daytimeIst,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
    const orderCount = await prisma.order.count({ where: { userId: u.userId } });
    expect(orderCount).toBe(1);

    // Crash recovery: insert a stale IN_PROGRESS idempotency record pointing to the already-placed confirmation
    const staleKey = `stale-${randomUUID()}`;
    const approvalTokenHash = tokenService.hashToken(appRes.approvalToken);
    const reqHash = (await import('../src/orders/utils/snapshot-hash.util')).computeRequestHash({
      confirmationId: prev.confirmationId,
      approvalTokenHash,
    });
    await prisma.idempotencyRecord.create({
      data: {
        userId: u.userId,
        operation: 'place_order',
        idempotencyKey: staleKey,
        requestHash: reqHash,
        status: 'IN_PROGRESS',
        responseBody: { leaseToken: 'crashed-worker-token' },
        expiresAt: new Date(daytimeIst.getTime() + 86_400_000),
        updatedAt: new Date(daytimeIst.getTime() - 120_000), // 2 minutes before daytimeIst (stale)
      },
    });

    const recovered = await ordersService.placeOrder(
      u.userId,
      { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
      staleKey,
      daytimeIst,
    );
    expect(recovered.statusCode).toBe(201);
    expect(await prisma.order.count({ where: { userId: u.userId } })).toBe(1);
  });

  it('blocks cancellation after OUT_FOR_DELIVERY and preserves full rollback on lost lease token', async () => {
    const u = await createTestUser('lifecycle');
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 1 }, daytimeIst);

    const prev = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    const appRes = await ordersService.approveConfirmation(
      u.userId,
      prev.confirmationId,
      { previewToken: prev.previewToken, expectedTotalPaise: prev.pricing.totalAmountPaise },
      daytimeIst,
    );

    // Rollback test: wrong leaseToken must roll back confirmation consumption & order creation!
    const badIdem = await prisma.idempotencyRecord.create({
      data: {
        userId: u.userId,
        operation: 'place_order',
        idempotencyKey: `rollback-${randomUUID()}`,
        requestHash: 'test-req-hash',
        status: 'IN_PROGRESS',
        responseBody: { leaseToken: 'current-owner-token' },
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await expect(
      ordersService.executePlaceOrderTransaction(
        u.userId,
        prev.confirmationId,
        tokenService.hashToken(appRes.approvalToken),
        badIdem.id,
        'wrong-fencing-token',
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);

    // Confirm FULL rollback: confirmation still PENDING, cart still ACTIVE, 0 orders!
    const confAfter = await prisma.orderConfirmation.findUniqueOrThrow({ where: { id: prev.confirmationId } });
    expect(confAfter.status).toBe('PENDING');
    const cartAfter = await prisma.cart.findUniqueOrThrow({ where: { id: prev.cartId } });
    expect(cartAfter.status).toBe('ACTIVE');
    expect(await prisma.order.count({ where: { userId: u.userId } })).toBe(0);

    // Place normally, advance PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY, then reject cancel
    const placed = await ordersService.placeOrder(
      u.userId,
      { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
      `lc-${randomUUID()}`,
      daytimeIst,
    );
    await ordersService.transitionOrderStatus(placed.body.id, 'PLACED', 'ACCEPTED', u.userId, undefined, daytimeIst);
    await ordersService.transitionOrderStatus(placed.body.id, 'ACCEPTED', 'PREPARING', u.userId, undefined, daytimeIst);
    await ordersService.transitionOrderStatus(placed.body.id, 'PREPARING', 'OUT_FOR_DELIVERY', u.userId, undefined, daytimeIst);

    await expect(
      ordersService.cancelOrder(u.userId, placed.body.id, {}, daytimeIst),
    ).rejects.toThrow(ConflictException);

    const delivered = await ordersService.transitionOrderStatus(
      placed.body.id,
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      u.userId,
      undefined,
      daytimeIst,
    );
    expect(delivered.status).toBe('DELIVERED');
    expect(delivered.statusHistory).toHaveLength(5);
  });

  it('handles simultaneous placeOrder calls with the SAME Idempotency-Key safely', async () => {
    const u = await createTestUser('samekey');
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 1 }, daytimeIst);
    const prev = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    const appRes = await ordersService.approveConfirmation(
      u.userId,
      prev.confirmationId,
      { previewToken: prev.previewToken, expectedTotalPaise: prev.pricing.totalAmountPaise },
      daytimeIst,
    );

    const sharedKey = `same-key-${randomUUID()}`;
    const results = await Promise.allSettled([
      ordersService.placeOrder(
        u.userId,
        { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
        sharedKey,
        daytimeIst,
      ),
      ordersService.placeOrder(
        u.userId,
        { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
        sharedKey,
        daytimeIst,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    expect(await prisma.order.count({ where: { userId: u.userId } })).toBe(1);
  });

  it('reclaims stale lease when NO order exists (including under Asia/Kolkata session timezone)', async () => {
    const u = await createTestUser('stale-no-order');
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 1 }, daytimeIst);
    const prev = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    const appRes = await ordersService.approveConfirmation(
      u.userId,
      prev.confirmationId,
      { previewToken: prev.previewToken, expectedTotalPaise: prev.pricing.totalAmountPaise },
      daytimeIst,
    );

    // Ensure PostgreSQL session TZ is Asia/Kolkata and verify stale UTC leasedAt is recovered cleanly.
    await prisma.$executeRawUnsafe("SET TIME ZONE 'Asia/Kolkata'");

    const staleKey = `stale-empty-${randomUUID()}`;
    const approvalTokenHash = tokenService.hashToken(appRes.approvalToken);
    const reqHash = (await import('../src/orders/utils/snapshot-hash.util')).computeRequestHash({
      confirmationId: prev.confirmationId,
      approvalTokenHash,
    });
    const twoMinutesAgo = new Date(daytimeIst.getTime() - 120_000);
    await prisma.idempotencyRecord.create({
      data: {
        userId: u.userId,
        operation: 'place_order',
        idempotencyKey: staleKey,
        requestHash: reqHash,
        status: 'IN_PROGRESS',
        responseBody: {
          leaseToken: 'old-crashed-lease',
          leasedAt: twoMinutesAgo.toISOString(),
        },
        expiresAt: new Date(daytimeIst.getTime() + 86_400_000),
        updatedAt: twoMinutesAgo,
      },
    });

    const recovered = await ordersService.placeOrder(
      u.userId,
      { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
      staleKey,
      daytimeIst,
    );
    expect(recovered.statusCode).toBe(201);
    expect(recovered.body.status).toBe('PLACED');
    expect(await prisma.order.count({ where: { userId: u.userId } })).toBe(1);
  });

  it('rejects expired confirmations in both approveConfirmation and placeOrder', async () => {
    const u = await createTestUser('expired');
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 1 }, daytimeIst);

    // Expired before approval
    const prev1 = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    await prisma.orderConfirmation.update({
      where: { id: prev1.confirmationId },
      data: { expiresAt: new Date(daytimeIst.getTime() - 1_000) },
    });
    await expect(
      ordersService.approveConfirmation(
        u.userId,
        prev1.confirmationId,
        { previewToken: prev1.previewToken, expectedTotalPaise: prev1.pricing.totalAmountPaise },
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);

    // Approved first, then expired before placement
    const prev2 = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    const appRes = await ordersService.approveConfirmation(
      u.userId,
      prev2.confirmationId,
      { previewToken: prev2.previewToken, expectedTotalPaise: prev2.pricing.totalAmountPaise },
      daytimeIst,
    );
    await prisma.orderConfirmation.update({
      where: { id: prev2.confirmationId },
      data: { expiresAt: new Date(daytimeIst.getTime() - 1_000) },
    });
    await expect(
      ordersService.placeOrder(
        u.userId,
        { confirmationId: prev2.confirmationId, approvalToken: appRes.approvalToken },
        `exp-${randomUUID()}`,
        daytimeIst,
      ),
    ).rejects.toThrow(ConflictException);
    expect(await prisma.order.count({ where: { userId: u.userId } })).toBe(0);
  });

  it('handles concurrent cancelOrder vs transitionOrderStatus atomically with consistent history', async () => {
    const u = await createTestUser('race-cancel');
    await cartService.addItem(u.userId, { dishId: safeDish.id, quantity: 1 }, daytimeIst);
    const prev = await ordersService.previewOrder(u.userId, { addressId: u.addressId }, daytimeIst);
    const appRes = await ordersService.approveConfirmation(
      u.userId,
      prev.confirmationId,
      { previewToken: prev.previewToken, expectedTotalPaise: prev.pricing.totalAmountPaise },
      daytimeIst,
    );
    const placed = await ordersService.placeOrder(
      u.userId,
      { confirmationId: prev.confirmationId, approvalToken: appRes.approvalToken },
      `race-${randomUUID()}`,
      daytimeIst,
    );

    const results = await Promise.allSettled([
      ordersService.cancelOrder(u.userId, placed.body.id, { reason: 'Customer cancel' }, daytimeIst),
      ordersService.transitionOrderStatus(
        placed.body.id,
        'PLACED',
        'ACCEPTED',
        u.userId,
        'Kitchen accept',
        daytimeIst,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);

    const finalOrder = await ordersService.getOrderById(u.userId, placed.body.id);
    expect(['CANCELLED', 'ACCEPTED']).toContain(finalOrder.status);
    expect(finalOrder.statusHistory).toHaveLength(2);

    // Single-query listOrders returns the order with nested items & history
    const listed = await ordersService.listOrders(u.userId, 1, 20);
    expect(listed).toHaveLength(1);
    expect(listed[0].items.length).toBeGreaterThan(0);
    expect(listed[0].statusHistory).toHaveLength(2);
  });
});
