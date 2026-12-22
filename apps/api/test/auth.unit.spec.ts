import 'reflect-metadata';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { LoginDto } from '../src/auth/dto/login.dto';
import { RegisterDto } from '../src/auth/dto/register.dto';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { ARGON2ID_OPTIONS, PasswordService } from '../src/auth/password.service';
import { TokenService } from '../src/auth/token.service';
import type { PrismaService } from '../src/database/prisma.service';
import { UpdateProfileDto } from '../src/users/dto/update-profile.dto';

function makeContext(authorization?: string): {
  ctx: ExecutionContext;
  req: Record<string, unknown>;
} {
  const req: Record<string, unknown> = {
    headers: authorization ? { authorization } : {},
  };
  const ctx = {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

describe('PasswordService (Argon2id)', () => {
  const service = new PasswordService();

  it('hashes with Argon2id and never equals plaintext', async () => {
    const plain = 'a-very-strong-password-12345';
    const hash = await service.hash(plain);

    expect(hash.startsWith(`$argon2id$v=19$m=${ARGON2ID_OPTIONS.memoryCost},t=${ARGON2ID_OPTIONS.timeCost},p=${ARGON2ID_OPTIONS.parallelism}$`)).toBe(true);
    expect(hash).not.toBe(plain);
    expect(await service.verify(hash, plain)).toBe(true);
    expect(await service.verify(hash, 'wrong-password-12345')).toBe(false);
    await expect(service.verifyDummy(plain)).resolves.toBeUndefined();
  });

  it('does not truncate passwords longer than 72 bytes', async () => {
    const base = 'x'.repeat(80);
    const hash = await service.hash(`${base}A`);

    expect(await service.verify(hash, `${base}A`)).toBe(true);
    expect(await service.verify(hash, `${base}B`)).toBe(false);
  });
});

describe('TokenService', () => {
  const service = new TokenService();

  it('generates unique opaque tokens and deterministic SHA-256 digests', () => {
    const t1 = service.generateOpaqueToken();
    const t2 = service.generateOpaqueToken();

    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(t1).not.toBe(t2);
    expect(service.hashToken(t1)).toBe(service.hashToken(t1));
    expect(service.hashToken(t1)).not.toBe(t1);
    expect(service.hashToken(t1)).toHaveLength(64);
  });
});

describe('AuthGuard', () => {
  const tokenService = new TokenService();

  it('rejects missing or malformed Authorization headers', async () => {
    const mockPrisma = { authSession: { findUnique: vi.fn() } } as unknown as PrismaService;
    const guard = new AuthGuard(mockPrisma, tokenService);

    await expect(guard.canActivate(makeContext().ctx)).rejects.toThrow(UnauthorizedException);
    await expect(guard.canActivate(makeContext('Basic abc').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('bearer tok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer ').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer tok extra').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer  tok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext(' Bearer tok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer tok ').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(guard.canActivate(makeContext('Bearer\ttok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects unknown, revoked, expired, and disabled-user sessions', async () => {
    const findUnique = vi.fn();
    const mockPrisma = { authSession: { findUnique } } as unknown as PrismaService;
    const guard = new AuthGuard(mockPrisma, tokenService);

    findUnique.mockResolvedValueOnce(null);
    await expect(guard.canActivate(makeContext('Bearer tok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );

    findUnique.mockResolvedValueOnce({
      id: 's1',
      userId: 'u1',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(),
      user: { id: 'u1', email: 'a@b.com', role: 'CUSTOMER', status: 'ACTIVE' },
    });
    await expect(guard.canActivate(makeContext('Bearer tok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );

    findUnique.mockResolvedValueOnce({
      id: 's1',
      userId: 'u1',
      expiresAt: new Date(Date.now() - 1_000),
      revokedAt: null,
      user: { id: 'u1', email: 'a@b.com', role: 'CUSTOMER', status: 'ACTIVE' },
    });
    await expect(guard.canActivate(makeContext('Bearer tok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );

    findUnique.mockResolvedValueOnce({
      id: 's1',
      userId: 'u1',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user: { id: 'u1', email: 'a@b.com', role: 'CUSTOMER', status: 'DISABLED' },
    });
    await expect(guard.canActivate(makeContext('Bearer tok').ctx)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('attaches sanitized authenticated user on valid active session', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce({
      id: 'sess-1',
      userId: 'user-1',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user: { id: 'user-1', email: 'user@example.com', role: 'CUSTOMER', status: 'ACTIVE' },
    });
    const mockPrisma = { authSession: { findUnique } } as unknown as PrismaService;
    const guard = new AuthGuard(mockPrisma, tokenService);

    const { ctx, req } = makeContext('Bearer valid-token');
    expect(await guard.canActivate(ctx)).toBe(true);
    expect(req.user).toEqual({
      id: 'user-1',
      email: 'user@example.com',
      role: 'CUSTOMER',
      sessionId: 'sess-1',
    });
  });
});

describe('DTO validation', () => {
  it('enforces minimum password length of 12 and maximum of 256 without truncation', async () => {
    const shortDto = Object.assign(new RegisterDto(), {
      email: 'valid@example.com',
      password: 'a'.repeat(11),
      displayName: 'Test User',
    });
    expect((await validate(shortDto)).some((e) => e.property === 'password')).toBe(true);

    const minOkDto = Object.assign(new RegisterDto(), {
      email: 'valid@example.com',
      password: 'a'.repeat(12),
      displayName: 'Test User',
    });
    expect((await validate(minOkDto)).some((e) => e.property === 'password')).toBe(false);

    const maxOkDto = Object.assign(new RegisterDto(), {
      email: 'valid@example.com',
      password: 'a'.repeat(256),
      displayName: 'Test User',
    });
    expect((await validate(maxOkDto)).some((e) => e.property === 'password')).toBe(false);

    const tooLongReg = Object.assign(new RegisterDto(), {
      email: 'valid@example.com',
      password: 'a'.repeat(257),
      displayName: 'Test User',
    });
    expect((await validate(tooLongReg)).some((e) => e.property === 'password')).toBe(true);

    const maxOkLogin = Object.assign(new LoginDto(), {
      email: 'valid@example.com',
      password: 'a'.repeat(256),
    });
    expect((await validate(maxOkLogin)).some((e) => e.property === 'password')).toBe(false);

    const tooLongLogin = Object.assign(new LoginDto(), {
      email: 'valid@example.com',
      password: 'a'.repeat(257),
    });
    expect((await validate(tooLongLogin)).some((e) => e.property === 'password')).toBe(true);
  });

  it('rejects out-of-range spice level and negative defaultBudgetPaise on UpdateProfileDto', async () => {
    const dto = Object.assign(new UpdateProfileDto(), {
      maxSpiceLevel: 6,
      defaultBudgetPaise: -500,
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'maxSpiceLevel')).toBe(true);
    expect(errors.some((e) => e.property === 'defaultBudgetPaise')).toBe(true);
  });
});
