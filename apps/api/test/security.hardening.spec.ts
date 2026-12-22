import 'reflect-metadata';
import { Body, Controller, Get, INestApplication, Logger, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { RequestLoggingMiddleware } from '../src/common/middleware/request-logging.middleware';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';

class SampleDto {
  @IsString()
  name!: string;
}

@Controller('test-security')
class TestSecurityController {
  @Get('boom')
  boom(): string {
    throw new Error(
      'SQL syntax error near SELECT * FROM users WHERE password = "SUPER_SECRET_PASSWORD_123" token=FAKE_SECRET_TOKEN',
    );
  }

  @Post('validate')
  validate(@Body() body: SampleDto): SampleDto {
    return body;
  }
}

// Vitest uses esbuild (no emitDecoratorMetadata); define param type metadata
// explicitly so NestJS global ValidationPipe resolves SampleDto over HTTP.
Reflect.defineMetadata('design:paramtypes', [SampleDto], TestSecurityController.prototype, 'validate');

describe('Security hardening (filter, validation, logging)', () => {
  let app: INestApplication;
  const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  const errSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TestSecurityController],
    }).compile();

    app = moduleRef.createNestApplication();
    const loggerMiddleware = new RequestLoggingMiddleware();
    app.use((req: never, res: never, next: never) => loggerMiddleware.use(req, res, next));
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    logSpy.mockRestore();
    errSpy.mockRestore();
    if (app) {
      await app.close();
    }
  });

  it('never leaks SQL, secret-like text, or stack traces on unexpected 5xx errors', async () => {
    errSpy.mockClear();

    const res = await request(app.getHttpServer())
      .get('/test-security/boom?token=QUERY_SECRET_XYZ')
      .expect(500);

    const rawBody = JSON.stringify(res.body);
    expect(res.body.statusCode).toBe(500);
    expect(res.body.error).toBe('Internal Server Error');
    expect(res.body.message).toBe('An unexpected error occurred');
    expect(res.body.path).toBe('/test-security/boom');
    expect(rawBody).not.toContain('SELECT');
    expect(rawBody).not.toContain('SUPER_SECRET_PASSWORD_123');
    expect(rawBody).not.toContain('FAKE_SECRET_TOKEN');
    expect(rawBody).not.toContain('QUERY_SECRET_XYZ');
    expect(rawBody).not.toContain('stack');

    const loggedText = errSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(loggedText).not.toContain('SUPER_SECRET_PASSWORD_123');
    expect(loggedText).not.toContain('FAKE_SECRET_TOKEN');
    expect(loggedText).not.toContain('QUERY_SECRET_XYZ');
    expect(loggedText).toContain('/test-security/boom');
  });

  it('rejects unknown request properties via global ValidationPipe', async () => {
    const res = await request(app.getHttpServer())
      .post('/test-security/validate')
      .send({ name: 'ok', unexpectedField: 'injected' })
      .expect(400);

    expect(res.body.statusCode).toBe(400);
    expect(JSON.stringify(res.body.message)).toContain('unexpectedField');
  });

  it('logs pathname only (req.path) and excludes query strings', async () => {
    logSpy.mockClear();

    await request(app.getHttpServer())
      .post('/test-security/validate?api_key=TOP_SECRET_QUERY_TOKEN')
      .send({ name: 'valid' })
      .expect(201);

    const loggedText = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(loggedText).toContain('/test-security/validate');
    expect(loggedText).not.toContain('TOP_SECRET_QUERY_TOKEN');
    expect(loggedText).not.toContain('api_key');
  });
});
