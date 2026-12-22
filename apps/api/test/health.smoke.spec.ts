import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { PrismaService } from '../src/database/prisma.service';

describe('GET /health (smoke integration test)', () => {
  let app: INestApplication;
  const mockCheckHealth = vi.fn().mockResolvedValue({ status: 'up' });

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      'postgresql://test:test@localhost:5432/twiggy_genie?schema=public';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        onModuleInit: vi.fn(),
        onModuleDestroy: vi.fn(),
        checkHealth: mockCheckHealth,
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('returns 200 and structured health payload when database is up', async () => {
    mockCheckHealth.mockResolvedValueOnce({ status: 'up' });

    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('twiggy-genie-api');
    expect(res.body.database).toEqual({ status: 'up' });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('returns 503 and degraded status when database is down without leaking secrets', async () => {
    mockCheckHealth.mockResolvedValueOnce({ status: 'down' });

    const res = await request(app.getHttpServer()).get('/health').expect(503);

    expect(res.body.status).toBe('degraded');
    expect(res.body.database).toEqual({ status: 'down' });
    expect(JSON.stringify(res.body)).not.toContain('DATABASE_URL');
  });

  it('formats 404 responses consistently via AllExceptionsFilter', async () => {
    const res = await request(app.getHttpServer()).get('/does-not-exist').expect(404);

    expect(res.body.statusCode).toBe(404);
    expect(res.body.path).toBe('/does-not-exist');
    expect(res.body.timestamp).toBeTruthy();
    expect(res.body.requestId).toBeTruthy();
  });
});
