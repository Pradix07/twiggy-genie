import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

export interface DatabaseHealthResult {
  status: 'up' | 'down';
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log(JSON.stringify({ event: 'prisma_connected' }));
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log(JSON.stringify({ event: 'prisma_disconnected' }));
  }

  /**
   * Executes a lightweight read-only connectivity check without exposing
   * credentials or raw database driver errors to API callers.
   */
  async checkHealth(): Promise<DatabaseHealthResult> {
    try {
      await this.$queryRaw`SELECT 1`;
      return { status: 'up' };
    } catch {
      this.logger.error(JSON.stringify({ event: 'prisma_health_check_failed' }));
      return { status: 'down' };
    }
  }
}
