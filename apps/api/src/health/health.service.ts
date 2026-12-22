import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: 'twiggy-genie-api';
  timestamp: string;
  database: {
    status: 'up' | 'down';
  };
}

@Injectable()
export class HealthService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getHealth(): Promise<HealthResponse> {
    const database = await this.prisma.checkHealth();
    return {
      status: database.status === 'up' ? 'ok' : 'degraded',
      service: 'twiggy-genie-api',
      timestamp: new Date().toISOString(),
      database,
    };
  }
}
