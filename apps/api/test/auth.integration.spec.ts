import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { PrismaService } from '../src/database/prisma.service';
import { UsersController } from '../src/users/users.controller';
import { UpdateProfileDto } from '../src/users/dto/update-profile.dto';
import { AddressesController } from '../src/addresses/addresses.controller';
import { CreateAddressDto } from '../src/addresses/dto/create-address.dto';
import { UpdateAddressDto } from '../src/addresses/dto/update-address.dto';

// Vitest uses esbuild (no emitDecoratorMetadata); define param type metadata
// so NestJS global ValidationPipe enforces DTO whitelisting identically to tsc dist/.
Reflect.defineMetadata('design:paramtypes', [Object, UpdateProfileDto], UsersController.prototype, 'updateProfile');
Reflect.defineMetadata('design:paramtypes', [Object, CreateAddressDto], AddressesController.prototype, 'create');
Reflect.defineMetadata('design:paramtypes', [Object, String, UpdateAddressDto], AddressesController.prototype, 'update');

const RUN_LIVE = process.env.RUN_LIVE_DB_TESTS === '1';

describe.skipIf(!RUN_LIVE)('Auth, Profile & Addresses (live PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdUserIds: string[] = [];

  const runId = randomUUID().slice(0, 8);
  const emailA = `day2-a-${runId}@example.invalid`;
  const emailB = `day2-b-${runId}@example.invalid`;
  const password = 'VeryStrongPassword!2026';

  let tokenA = '';
  let tokenB = '';
  let userBAddressId = '';
  let userBSessionId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma && createdUserIds.length > 0) {
      // Strictly clean up only test-created users (cascades sessions, profiles, allergens, addresses).
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (app) {
      await app.close();
    }
  });

  it('registers users, hashes secrets, and rejects duplicate emails with 409', async () => {
    const resA = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: emailA.toUpperCase(), password, displayName: 'User A' })
      .expect(201);

    createdUserIds.push(resA.body.user.id);
    tokenA = resA.body.accessToken;

    expect(resA.body.user.email).toBe(emailA);
    expect(JSON.stringify(resA.body)).not.toContain('passwordHash');
    expect(JSON.stringify(resA.body)).not.toContain('tokenHash');
    expect(JSON.stringify(resA.body)).not.toContain(password);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: resA.body.user.id } });
    expect(dbUser.passwordHash?.startsWith('$argon2id$')).toBe(true);

    // Duplicate email rejected with 409
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: emailA, password, displayName: 'Dup User' })
      .expect(409);

    // Register User B for cross-user isolation checks
    const resB = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: emailB, password, displayName: 'User B' })
      .expect(201);

    createdUserIds.push(resB.body.user.id);
    tokenB = resB.body.accessToken;

    const sessionsB = await request(app.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    userBSessionId = sessionsB.body[0].id;
    expect(JSON.stringify(sessionsB.body)).not.toContain('tokenHash');
  });

  it('rejects invalid credentials, disabled accounts, and null passwordHash with identical generic 401', async () => {
    const badPass = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: emailA, password: 'WrongPassword!2026' })
      .expect(401);

    const unknownEmail = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `missing-${runId}@example.invalid`, password })
      .expect(401);

    expect(badPass.body.message).toBe('Invalid email or password');
    expect(unknownEmail.body.message).toBe('Invalid email or password');

    // Temporarily disable User B and assert identical 401
    await prisma.user.update({ where: { email: emailB }, data: { status: 'DISABLED' } });
    const disabledRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: emailB, password })
      .expect(401);
    expect(disabledRes.body.message).toBe('Invalid email or password');
    await prisma.user.update({ where: { email: emailB }, data: { status: 'ACTIVE' } });

    // Create a temporary user with null passwordHash and assert identical 401
    const oauthUser = await prisma.user.create({
      data: { email: `oauth-${runId}@example.invalid`, passwordHash: null },
    });
    createdUserIds.push(oauthUser.id);
    const nullHashRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: oauthUser.email, password })
      .expect(401);
    expect(nullHashRes.body.message).toBe('Invalid email or password');
  });

  it('rejects unauthenticated, expired, and revoked sessions', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer completely-invalid-token')
      .expect(401);

    // Expire a session created via login
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: emailA, password })
      .expect(200);
    const extraToken: string = loginRes.body.accessToken;

    const meSessions = await request(app.getHttpServer())
      .get('/auth/sessions')
      .set('Authorization', `Bearer ${extraToken}`)
      .expect(200);
    const current = meSessions.body.find((s: { isCurrent: boolean }) => s.isCurrent);
    await prisma.authSession.update({
      where: { id: current.id },
      data: { expiresAt: new Date(Date.now() - 10_000) },
    });

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${extraToken}`)
      .expect(401);
  });

  it('updates profile and canonical allergens atomically, rejects unknown allergens and injected userId', async () => {
    const updated = await request(app.getHttpServer())
      .patch('/users/me/profile')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        displayName: 'Chef A',
        preferredCity: 'Bengaluru',
        dietPreference: 'VEG',
        maxSpiceLevel: 3,
        defaultBudgetPaise: 50000,
        excludedAllergens: ['peanut', 'dairy'],
      })
      .expect(200);

    expect(updated.body.displayName).toBe('Chef A');
    expect(updated.body.defaultBudgetPaise).toBe(50000);
    expect(updated.body.excludedAllergens).toEqual(['dairy', 'peanut']);

    await request(app.getHttpServer())
      .patch('/users/me/profile')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ excludedAllergens: ['not_a_real_allergen'] })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/users/me/profile')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ userId: '00000000-0000-0000-0000-000000000000' })
      .expect(400);
  });

  it('enforces first-default, single-default, no-auto-promote on delete, and cross-user isolation', async () => {
    const addr1 = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ label: 'Home', line1: '12 MG Road', city: 'Bengaluru', postalCode: '560001' })
      .expect(201);
    expect(addr1.body.isDefault).toBe(true);

    const addr2 = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        label: 'Office',
        line1: '99 Indiranagar',
        city: 'Bengaluru',
        postalCode: '560038',
        isDefault: true,
      })
      .expect(201);
    expect(addr2.body.isDefault).toBe(true);

    const listA = await request(app.getHttpServer())
      .get('/addresses')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(listA.body.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
    expect(listA.body[0].id).toBe(addr2.body.id);

    // Deleting default address must NOT auto-promote addr1
    await request(app.getHttpServer())
      .delete(`/addresses/${addr2.body.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(204);

    const afterDelete = await request(app.getHttpServer())
      .get('/addresses')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(afterDelete.body).toHaveLength(1);
    expect(afterDelete.body[0].isDefault).toBe(false);

    // Cross-user isolation: User B creates address; User A cannot touch it or User B's session
    const bAddr = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ label: 'B Home', line1: '1 Marine Dr', city: 'Mumbai', postalCode: '400001' })
      .expect(201);
    userBAddressId = bAddr.body.id;

    await request(app.getHttpServer())
      .patch(`/addresses/${userBAddressId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ label: 'Hijacked' })
      .expect(404);
    await request(app.getHttpServer())
      .post(`/addresses/${userBAddressId}/default`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/addresses/${userBAddressId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/auth/sessions/${userBSessionId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(404);
  });

  it('logs out current session and enforces rate limiting on login (429)', async () => {
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(204);

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(401);

    // Exhaust remaining throttle window (5 req / 60s) on login
    let saw429 = false;
    for (let i = 0; i < 6; i++) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: emailA, password: 'WrongPassword!2026' });
      if (res.status === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);
  });
});
