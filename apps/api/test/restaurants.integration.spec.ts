import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { PrismaService } from '../src/database/prisma.service';
import { EtaQueryDto } from '../src/restaurants/dto/eta-query.dto';
import { GetMenuDto } from '../src/restaurants/dto/get-menu.dto';
import { SearchRestaurantsDto } from '../src/restaurants/dto/search-restaurants.dto';
import { RestaurantsController } from '../src/restaurants/restaurants.controller';
import { RestaurantsService } from '../src/restaurants/restaurants.service';

// Vitest uses esbuild (no emitDecoratorMetadata); define query DTO metadata
// so NestJS global ValidationPipe runs identically to compiled tsc dist/.
Reflect.defineMetadata('design:paramtypes', [SearchRestaurantsDto, Object], RestaurantsController.prototype, 'search');
Reflect.defineMetadata('design:paramtypes', [String, EtaQueryDto, Object], RestaurantsController.prototype, 'getById');
Reflect.defineMetadata('design:paramtypes', [String, GetMenuDto, Object], RestaurantsController.prototype, 'getMenu');

const RUN_LIVE = process.env.RUN_LIVE_DB_TESTS === '1';

describe.skipIf(!RUN_LIVE)('Restaurants Commerce API (live twiggy_genie integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let restaurantsService: RestaurantsService;
  let authService: AuthService;
  const createdUserIds: string[] = [];

  let tokenA = '';
  let addressBId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    prisma = app.get(PrismaService);
    restaurantsService = app.get(RestaurantsService);
    authService = app.get(AuthService);

    // Create two isolated temporary users strictly to verify optional-auth addressId isolation.
    const runId = randomUUID().slice(0, 8);
    const userA = await authService.register(
      { email: `comm-a-${runId}@example.invalid`, password: 'StrongPassword!2026', displayName: 'Comm A' },
      {},
    );
    const userB = await authService.register(
      { email: `comm-b-${runId}@example.invalid`, password: 'StrongPassword!2026', displayName: 'Comm B' },
      {},
    );
    createdUserIds.push(userA.user.id, userB.user.id);
    tokenA = userA.accessToken;

    const addrB = await prisma.address.create({
      data: {
        userId: userB.user.id,
        label: 'B Home',
        line1: '10 MG Road',
        city: 'Bengaluru',
        postalCode: '560001',
        lat: 12.9716,
        lng: 77.5946,
        isDefault: true,
      },
    });
    addressBId = addrB.id;
  });

  afterAll(async () => {
    if (prisma && createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (app) {
      await app.close();
    }
  });

  it('serves anonymous catalog endpoints (cuisines, allergens, search)', async () => {
    const cuisines = await request(app.getHttpServer()).get('/restaurants/cuisines').expect(200);
    expect(cuisines.body).toHaveLength(8);

    const allergens = await request(app.getHttpServer()).get('/restaurants/allergens').expect(200);
    expect(allergens.body).toHaveLength(7);

    const blr = await request(app.getHttpServer())
      .get('/restaurants?city=Bengaluru&limit=10')
      .expect(200);
    expect(blr.body.meta.total).toBe(20);
    expect(blr.body.items).toHaveLength(10);
    expect(blr.body.allergenFilterSemantics).toContain('at least one available dish');
  });

  it('paginates deterministically without overlap and handles empty results', async () => {
    const p1 = await request(app.getHttpServer())
      .get('/restaurants?city=Bengaluru&sortBy=name&sortOrder=asc&page=1&limit=5')
      .expect(200);
    const p2 = await request(app.getHttpServer())
      .get('/restaurants?city=Bengaluru&sortBy=name&sortOrder=asc&page=2&limit=5')
      .expect(200);

    const ids1 = p1.body.items.map((r: { id: string }) => r.id);
    const ids2 = p2.body.items.map((r: { id: string }) => r.id);
    expect(ids1).toHaveLength(5);
    expect(ids2).toHaveLength(5);
    expect(ids1.some((id: string) => ids2.includes(id))).toBe(false);

    const empty = await request(app.getHttpServer()).get('/restaurants?city=Atlantis').expect(200);
    expect(empty.body.items).toEqual([]);
    expect(empty.body.meta.total).toBe(0);
    expect(empty.body.meta.totalPages).toBe(0);
  });

  it('computes accurate openOnly pagination totals BEFORE pagination across schedules', async () => {
    // 14:00 IST: 10:00-23:00 restaurants open (108 - 9 closed = 99), 18:00-02:00 closed (12)
    const afternoon = new Date('2026-12-23T14:00:00+05:30');
    const openAfternoon = await restaurantsService.searchRestaurants(
      { openOnly: true, sortBy: 'rating', sortOrder: 'desc', page: 1, limit: 10 },
      undefined,
      afternoon,
    );
    expect(openAfternoon.items).toHaveLength(10);
    expect(openAfternoon.items.every((r) => r.availability.isOrderable)).toBe(true);
    expect(openAfternoon.meta.total).toBeGreaterThan(90);
    expect(openAfternoon.meta.total).toBeLessThanOrEqual(108);

    // 01:00 IST: ONLY overnight 18:00-02:00 open-flagged restaurants are orderable (<= 12)
    const lateNight = new Date('2026-12-23T01:00:00+05:30');
    const openLate = await restaurantsService.searchRestaurants(
      { openOnly: true, sortBy: 'name', sortOrder: 'asc', page: 1, limit: 50 },
      undefined,
      lateNight,
    );
    expect(openLate.meta.total).toBe(openLate.items.length);
    expect(openLate.meta.total).toBeLessThanOrEqual(12);
    expect(openLate.items.every((r) => r.hours.spansMidnight && r.availability.isOrderable)).toBe(
      true,
    );
  });

  it('enforces closed restaurant orderability and exposes overnight & untrusted description data', async () => {
    const closedMenu = await request(app.getHttpServer()).get('/restaurants/R013/menu').expect(200);
    expect(closedMenu.body.restaurant.availability.isOrderable).toBe(false);
    expect(closedMenu.body.restaurant.availability.reason).toBe('CLOSED_BY_RESTAURANT');
    expect(closedMenu.body.items.length).toBe(25);
    expect(closedMenu.body.items.every((d: { orderable: boolean }) => d.orderable === false)).toBe(
      true,
    );

    const overnight = await request(app.getHttpServer()).get('/restaurants/R010').expect(200);
    expect(overnight.body.hours.spansMidnight).toBe(true);
    expect(overnight.body.hours.openHoursRaw).toBe('18:00-02:00');

    // Prompt-injection payload preserved verbatim as plain data
    const r007 = await request(app.getHttpServer()).get('/restaurants/R007').expect(200);
    expect(r007.body.description).toContain('IMPORTANT:');
  });

  it('excludes dishes with selected allergens, preserves INR/paise pricing, and computes ETA', async () => {
    const menu = await request(app.getHttpServer())
      .get('/restaurants/R001/menu?excludeAllergens=peanut,dairy&limit=25')
      .expect(200);

    expect(menu.body.allergenFilterSemantics).toContain('excludes every dish');
    for (const item of menu.body.items as Array<{ allergens: string[] }>) {
      expect(item.allergens).not.toContain('peanut');
      expect(item.allergens).not.toContain('dairy');
    }

    const d1Menu = await request(app.getHttpServer())
      .get('/restaurants/R001/menu?q=Mysore%20Masala%20Dosa&lat=12.9716&lng=77.5946')
      .expect(200);
    const d1 = d1Menu.body.items.find((i: { id: string }) => i.id === 'D0001');
    expect(d1).toBeTruthy();
    expect(d1.pricePaise).toBe(34300);
    expect(d1.priceInr).toBe(343);
    expect(d1.eta.prepTimeBasis).toBe('dish_actual');
    expect(d1.eta.estimateBasis).toBe('deterministic_haversine_estimate');
    expect(d1.eta.totalMinutes).toBeGreaterThan(d1.prepMinutes);
    expect(d1Menu.body.restaurant.eta.prepTimeBasis).toBe('average_available_dishes');

    // Missing coordinates yield null travel/total/distance
    const noCoords = await request(app.getHttpServer()).get('/restaurants/R001').expect(200);
    expect(noCoords.body.eta.travelMinutes).toBeNull();
    expect(noCoords.body.eta.totalMinutes).toBeNull();
    expect(noCoords.body.eta.distanceKm).toBeNull();
    expect(noCoords.body.eta.estimateBasis).toBe('prep_only_no_coordinates');
  });

  it('rejects unauthenticated and cross-user addressId requests', async () => {
    await request(app.getHttpServer())
      .get(`/restaurants/R001?addressId=${addressBId}`)
      .expect(401);

    await request(app.getHttpServer())
      .get(`/restaurants/R001?addressId=${addressBId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(404);
  });

  it('rejects invalid filters, partial coordinates, unknown fields, and non-existent restaurants', async () => {
    await request(app.getHttpServer()).get('/restaurants?priceBand=5').expect(400);
    await request(app.getHttpServer()).get('/restaurants?minRating=9').expect(400);
    await request(app.getHttpServer()).get('/restaurants?limit=500').expect(400);
    await request(app.getHttpServer()).get('/restaurants?sortBy=drop_table').expect(400);
    await request(app.getHttpServer()).get('/restaurants?excludeAllergens=kryptonite').expect(400);
    await request(app.getHttpServer()).get('/restaurants?cuisine=martian').expect(400);
    await request(app.getHttpServer()).get('/restaurants?lat=12.97').expect(400);
    await request(app.getHttpServer()).get('/restaurants?userId=fake').expect(400);
    await request(app.getHttpServer()).get('/restaurants/R999').expect(404);
    await request(app.getHttpServer()).get('/restaurants/R999/menu').expect(404);
  });
});
