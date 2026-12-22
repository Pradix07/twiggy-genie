import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../database/prisma.service';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface SanitizedUser {
  id: string;
  email: string;
  role: string;
  status: string;
  createdAt: Date;
}

export interface SanitizedProfile {
  userId: string;
  displayName: string;
  preferredCity: string | null;
  dietPreference: string;
  maxSpiceLevel: number | null;
  defaultBudgetPaise: number | null;
  excludedAllergens: string[];
  updatedAt: Date;
}

export interface AuthSessionResponse {
  id: string;
  userAgent: string | null;
  expiresAt: Date;
  createdAt: Date;
  isCurrent: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PasswordService) private readonly passwordService: PasswordService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(ConfigService) private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private getSessionExpiresAt(): Date {
    const ttlHours = this.configService.get('SESSION_TTL_HOURS', { infer: true });
    return new Date(Date.now() + ttlHours * 60 * 60 * 1000);
  }

  async register(
    dto: RegisterDto,
    meta: SessionMeta,
  ): Promise<{
    user: SanitizedUser;
    profile: SanitizedProfile;
    accessToken: string;
    expiresAt: Date;
  }> {
    const email = this.normalizeEmail(dto.email);
    const displayName = dto.displayName.trim();
    const passwordHash = await this.passwordService.hash(dto.password);
    const rawToken = this.tokenService.generateOpaqueToken();
    const tokenHash = this.tokenService.hashToken(rawToken);
    const expiresAt = this.getSessionExpiresAt();

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            passwordHash,
            role: 'CUSTOMER',
            status: 'ACTIVE',
          },
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
            createdAt: true,
          },
        });

        const profile = await tx.userProfile.create({
          data: {
            userId: user.id,
            displayName,
            dietPreference: 'ANY',
          },
          select: {
            userId: true,
            displayName: true,
            preferredCity: true,
            dietPreference: true,
            maxSpiceLevel: true,
            defaultBudget: true,
            updatedAt: true,
          },
        });

        await tx.authSession.create({
          data: {
            userId: user.id,
            tokenHash,
            expiresAt,
            userAgent: meta.userAgent?.slice(0, 255),
            ipAddress: meta.ipAddress?.slice(0, 64),
          },
        });

        return { user, profile };
      });

      return {
        user: result.user,
        profile: {
          userId: result.profile.userId,
          displayName: result.profile.displayName,
          preferredCity: result.profile.preferredCity,
          dietPreference: result.profile.dietPreference,
          maxSpiceLevel: result.profile.maxSpiceLevel,
          defaultBudgetPaise: result.profile.defaultBudget,
          excludedAllergens: [],
          updatedAt: result.profile.updatedAt,
        },
        accessToken: rawToken,
        expiresAt,
      };
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('An account with this email already exists');
      }
      throw err;
    }
  }

  async login(
    dto: LoginDto,
    meta: SessionMeta,
  ): Promise<{
    user: SanitizedUser;
    accessToken: string;
    expiresAt: Date;
  }> {
    const email = this.normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        status: true,
        createdAt: true,
      },
    });

    if (!user || user.status !== 'ACTIVE' || !user.passwordHash) {
      // Equalize response timing with a precomputed dummy Argon2id verify.
      await this.passwordService.verifyDummy(dto.password);
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const passwordValid = await this.passwordService.verify(user.passwordHash, dto.password);
    if (!passwordValid) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const rawToken = this.tokenService.generateOpaqueToken();
    const tokenHash = this.tokenService.hashToken(rawToken);
    const expiresAt = this.getSessionExpiresAt();

    await this.prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 255),
        ipAddress: meta.ipAddress?.slice(0, 64),
      },
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        status: user.status,
        createdAt: user.createdAt,
      },
      accessToken: rawToken,
      expiresAt,
    };
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async logoutAll(userId: string): Promise<{ revokedCount: number }> {
    const updated = await this.prisma.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revokedCount: updated.count };
  }

  async getMe(userId: string): Promise<{
    user: SanitizedUser;
    profile: SanitizedProfile | null;
  }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        createdAt: true,
        profile: {
          select: {
            userId: true,
            displayName: true,
            preferredCity: true,
            dietPreference: true,
            maxSpiceLevel: true,
            defaultBudget: true,
            updatedAt: true,
            excludedAllergens: {
              select: { allergenId: true },
              orderBy: { allergenId: 'asc' },
            },
          },
        },
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Authentication required');
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        status: user.status,
        createdAt: user.createdAt,
      },
      profile: user.profile
        ? {
            userId: user.profile.userId,
            displayName: user.profile.displayName,
            preferredCity: user.profile.preferredCity,
            dietPreference: user.profile.dietPreference,
            maxSpiceLevel: user.profile.maxSpiceLevel,
            defaultBudgetPaise: user.profile.defaultBudget,
            excludedAllergens: user.profile.excludedAllergens.map((a) => a.allergenId),
            updatedAt: user.profile.updatedAt,
          }
        : null,
    };
  }

  async listSessions(userId: string, currentSessionId: string): Promise<AuthSessionResponse[]> {
    const sessions = await this.prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        userAgent: true,
        expiresAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return sessions.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      expiresAt: s.expiresAt,
      createdAt: s.createdAt,
      isCurrent: s.id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const updated = await this.prisma.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (updated.count === 0) {
      throw new NotFoundException('Session not found');
    }
  }
}
