import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { createGlobalValidationPipe } from './common/pipes/validation.pipe';
import type { AppEnv } from './config/env.schema';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { bufferLogs: false });

  const configService = app.get<ConfigService<AppEnv, true>>(ConfigService);
  const port = configService.get('API_PORT', { infer: true });
  const corsOrigin = configService.get('CORS_ORIGIN', { infer: true });
  const trustProxyHops = configService.get('TRUST_PROXY_HOPS', { infer: true });

  // Only trust an explicit number of proxy hops (disabled when 0; never blindly trust all proxies).
  if (trustProxyHops > 0) {
    const expressApp = app.getHttpAdapter().getInstance() as {
      set: (key: string, value: number) => void;
    };
    expressApp.set('trust proxy', trustProxyHops);
  }

  app.enableCors({
    origin: corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean),
    credentials: true,
  });
  app.useGlobalPipes(createGlobalValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  await app.listen(port);
  logger.log(JSON.stringify({ event: 'api_started', port }));
}

bootstrap().catch((err: unknown) => {
  const logger = new Logger('Bootstrap');
  const errorName = err instanceof Error ? err.name : 'UnknownError';
  // Never print raw database driver errors, stack traces, or environment values.
  logger.error(
    JSON.stringify({
      event: 'api_bootstrap_failed',
      errorName,
      category:
        err instanceof Error && err.message.startsWith('Invalid environment configuration')
          ? 'env_validation'
          : 'startup_failure',
    }),
  );
  process.exit(1);
});
