import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { CartController } from '../src/cart/cart.controller';
import { CartService } from '../src/cart/cart.service';
import { AddCartItemDto } from '../src/cart/dto/add-cart-item.dto';
import { UpdateCartItemDto } from '../src/cart/dto/update-cart-item.dto';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { PrismaService } from '../src/database/prisma.service';

// Vitest uses esbuild (no emitDecoratorMetadata); define DTO param metadata explicitly.
Reflect.defineMetadata('design:paramtypes', [Object, AddCartItemDto], CartController.prototype, 'addItem');
Reflect.defineMetadata('design:paramtypes', [Object, String, UpdateCartItemDto], CartController.prototype, 'updateItem');

const RUN_LIVE = process.env.RUN_LIVE_DB_TESTS === '1';

describe.skipIf(!RUN_LIVE)('Cart Management API (live twiggy_genie integration & concurrency)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  let cartService: CartService;

  const createdUserIds: string[] = [];
  const daytimeIst = new Date('2026-12-23T14:00:00+05:30');

  let userAId = '';
  let userBId = '';
  let userCId = '';
  let tokenA = '';
  let tokenB = '';
  let dishR001A = '';
  let dishR001B = '';
  let dishR001Price = 0;
  let dishR002 = '';
  let dishR013Closed = '';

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

    const runId = randomUUID().slice(0, 8);
    const a = await authService.register(
      { email: `cart-a-${runId}@example.invalid`, password: 'StrongPassword!2026', displayName: 'Cart A' },
      {},
    );
    const b = await authService.register(
      { email: `cart-b-${runId}@example.invalid`, password: 'StrongPassword!2026', displayName: 'Cart B' },
      {},
    );
    const c = await authService.register(
      { email: `cart-c-${runId}@example.invalid`, password: 'StrongPassword!2026', displayName: 'Cart C' },
      {},
    );
    userAId = a.user.id;
    userBId = b.user.id;
    userCId = c.user.id;
    tokenA = a.accessToken;
    tokenB = b.accessToken;
    createdUserIds.push(userAId, userBId, userCId);

    const r1Dishes = await prisma.dish.findMany({
      where: { restaurantId: 'R001' },
      select: { id: true, price: true },
      orderBy: { id: 'asc' },
      take: 2,
    });
    dishR001A = r1Dishes[0].id;
    dishR001B = r1Dishes[1].id;
    dishR001Price = r1Dishes[0].price;

    const r2Dish = await prisma.dish.findFirstOrThrow({
      where: { restaurantId: 'R002' },
      select: { id: true },
    });
    dishR002 = r2Dish.id;

    const r13Dish = await prisma.dish.findFirstOrThrow({
      where: { restaurantId: 'R013' },
      select: { id: true },
    });
    dishR013Closed = r13Dish.id;
  });

  afterAll(async () => {
    if (prisma && createdUserIds.length > 0) {
      // Order confirmations & carts have Restrict FKs; remove strictly for test-created users.
      await prisma.orderConfirmation.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.cart.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (app) {
      await app.close();
    }
  });

  it('requires authentication and returns empty cart (id=null, version=0) when none exists', async () => {
    await request(app.getHttpServer()).get('/cart').expect(401);
    await request(app.getHttpServer()).post('/cart/items').send({ dishId: dishR001A, quantity: 1 }).expect(401);

    const empty = await request(app.getHttpServer())
      .get('/cart')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    expect(empty.body.id).toBeNull();
    expect(empty.body.version).toBe(0);
    expect(empty.body.items).toEqual([]);
    expect(empty.body.subtotalPaise).toBe(0);
  });

  it('rejects client-controlled fields (userId, price, unitPriceSnapshot, cartId) and invalid quantities', async () => {
    await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR001A, quantity: 1, userId: userBId })
      .expect(400);

    await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR001A, quantity: 1, price: 1 })
      .expect(400);

    await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR001A, quantity: 1, unitPriceSnapshot: 1 })
      .expect(400);

    await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR001A, quantity: 51 })
      .expect(400);
  });

  it('adds items, increments duplicate dish, enforces single restaurant, rejects closed restaurant, and invalidates pending confirmation', async () => {
    const added = await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR001A, quantity: 2 })
      .expect(201);

    const cartId: string = added.body.id;
    const itemId: string = added.body.items[0].id;
    expect(added.body.version).toBe(2); // starts at 1, first mutation increments to 2
    expect(added.body.restaurant.id).toBe('R001');
    expect(added.body.items[0].unitPriceSnapshotPaise).toBe(dishR001Price);
    expect(added.body.subtotalPaise).toBe(dishR001Price * 2);

    // Duplicate dish increments quantity and keeps exactly 1 row
    const dup = await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR001A, quantity: 1 })
      .expect(201);

    expect(dup.body.version).toBe(3);
    expect(dup.body.items).toHaveLength(1);
    expect(dup.body.items[0].quantity).toBe(3);

    // Mixing different restaurant returns 409
    await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR002, quantity: 1 })
      .expect(409);

    // Closed restaurant (R013) returns 409
    await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR013Closed, quantity: 1 })
      .expect(409);

    // Seed a temp PENDING OrderConfirmation on User A's cart and verify cart mutation invalidates it
    const addr = await prisma.address.create({
      data: {
        userId: userAId,
        label: 'Test',
        line1: '1 Test St',
        city: 'Bengaluru',
        postalCode: '560001',
        isDefault: true,
      },
    });
    const confirmation = await prisma.orderConfirmation.create({
      data: {
        tokenHash: `test-hash-${randomUUID()}`,
        userId: userAId,
        cartId,
        cartVersion: dup.body.version,
        cartSnapshotHash: 'snap-hash',
        addressId: addr.id,
        totalAmount: dup.body.subtotalPaise,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 600_000),
      },
    });

    // Update quantity -> increments version to 4 & invalidates confirmation
    const updated = await request(app.getHttpServer())
      .patch(`/cart/items/${itemId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ quantity: 4 })
      .expect(200);

    expect(updated.body.version).toBe(4);
    expect(updated.body.subtotalPaise).toBe(dishR001Price * 4);

    const checkConf = await prisma.orderConfirmation.findUniqueOrThrow({
      where: { id: confirmation.id },
    });
    expect(checkConf.status).toBe('INVALIDATED');

    // Cross-user isolation: User B cannot modify or delete User A's item
    await request(app.getHttpServer())
      .patch(`/cart/items/${itemId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ quantity: 1 })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/cart/items/${itemId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // Removing last item resets restaurantId to null and increments version
    const afterRemove = await request(app.getHttpServer())
      .delete(`/cart/items/${itemId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    expect(afterRemove.body.version).toBe(5);
    expect(afterRemove.body.restaurant).toBeNull();
    expect(afterRemove.body.items).toEqual([]);
    expect(afterRemove.body.subtotalPaise).toBe(0);

    // Now adding from R002 succeeds
    const r2Added = await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: dishR002, quantity: 1 })
      .expect(201);
    expect(r2Added.body.restaurant.id).toBe('R002');
    expect(r2Added.body.version).toBe(6);

    // Clear cart resets restaurantId and increments version
    const cleared = await request(app.getHttpServer())
      .delete('/cart')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(cleared.body.version).toBe(7);
    expect(cleared.body.restaurant).toBeNull();
    expect(cleared.body.items).toEqual([]);
  });

  it('prevents duplicate carts under parallel first-time requests and keeps version increments exact', async () => {
    // 5 simultaneous addItem calls for brand-new User C with NO existing cart
    const results = await Promise.all([
      cartService.addItem(userCId, { dishId: dishR001A, quantity: 1 }, daytimeIst),
      cartService.addItem(userCId, { dishId: dishR001A, quantity: 1 }, daytimeIst),
      cartService.addItem(userCId, { dishId: dishR001A, quantity: 1 }, daytimeIst),
      cartService.addItem(userCId, { dishId: dishR001A, quantity: 1 }, daytimeIst),
      cartService.addItem(userCId, { dishId: dishR001B, quantity: 2 }, daytimeIst),
    ]);

    expect(results).toHaveLength(5);

    const cartsInDb = await prisma.cart.findMany({
      where: { userId: userCId, status: 'ACTIVE', groupOrderId: null },
    });
    expect(cartsInDb).toHaveLength(1);
    // Initial version=1 + exactly 5 successful mutations = version 6
    expect(cartsInDb[0].version).toBe(6);

    const finalCart = await cartService.getCart(userCId, daytimeIst);
    expect(finalCart.itemCount).toBe(6); // 4 * dishR001A + 2 * dishR001B
    expect(finalCart.items).toHaveLength(2);

    // 4 parallel PATCH quantity updates serialize cleanly via FOR UPDATE
    const targetItemId = finalCart.items[0].id;
    await Promise.all([
      cartService.updateItemQuantity(userCId, targetItemId, { quantity: 2 }, daytimeIst),
      cartService.updateItemQuantity(userCId, targetItemId, { quantity: 3 }, daytimeIst),
      cartService.updateItemQuantity(userCId, targetItemId, { quantity: 4 }, daytimeIst),
      cartService.updateItemQuantity(userCId, targetItemId, { quantity: 5 }, daytimeIst),
    ]);

    const afterParallelPatch = await cartService.getCart(userCId, daytimeIst);
    // 6 + 4 successful updates = version 10 (no lost increments!)
    expect(afterParallelPatch.version).toBe(10);
  });
});
