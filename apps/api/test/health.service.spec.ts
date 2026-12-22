import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma.service';
import { HealthService } from '../src/health/health.service';

describe('HealthService', () => {
  it('returns ok when database is up', async () => {
    const mockPrisma = {
      checkHealth: vi.fn().mockResolvedValue({ status: 'up' }),
    } as unknown as PrismaService;

    const service = new HealthService(mockPrisma);
    const result = await service.getHealth();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('twiggy-genie-api');
    expect(result.database.status).toBe('up');
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });

  it('returns degraded when database is down without exposing internal errors', async () => {
    const mockPrisma = {
      checkHealth: vi.fn().mockResolvedValue({ status: 'down' }),
    } as unknown as PrismaService;

    const service = new HealthService(mockPrisma);
    const result = await service.getHealth();

    expect(result.status).toBe('degraded');
    expect(result.database.status).toBe('down');
    expect(Object.keys(result.database)).toEqual(['status']);
  });
});
