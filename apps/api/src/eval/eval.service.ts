import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { DietPreference } from '@prisma/client';
import { TokenService } from '../auth/token.service';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../database/prisma.service';
import type { CreateEvalTokenDto } from './dto/eval-token.dto';

export interface EvalTokenResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresAt: string;
  user: {
    id: string;
    email: string;
    profile: {
      displayName: string;
      dietPreference: DietPreference;
      excludedAllergens: string[];
      preferredCity: string | null;
      defaultBudgetPaise: number | null;
      maxSpiceLevel: number | null;
    };
  };
}

@Injectable()
export class EvalService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(ConfigService) private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  async issueEvalToken(dto: CreateEvalTokenDto): Promise<EvalTokenResponse> {
    const requestedAllergens = Array.from(
      new Set((dto.allergens ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean)),
    );

    if (requestedAllergens.length > 0) {
      const existing = await this.prisma.allergen.findMany({
        where: { id: { in: requestedAllergens } },
        select: { id: true },
      });
      const validSet = new Set(existing.map((a) => a.id));
      const invalid = requestedAllergens.filter((id) => !validSet.has(id));
      if (invalid.length > 0) {
        throw new BadRequestException(`Unknown allergen identifier(s): ${invalid.join(', ')}`);
      }
    }

    const dietPreference: DietPreference = dto.diet ?? 'ANY';
    const budgetPaise =
      dto.budgetPaise !== undefined
        ? Math.round(dto.budgetPaise)
        : dto.budget !== undefined
          ? Math.round(dto.budget * 100)
          : null;

    const email = `eval+${randomUUID()}@eval.twiggygenie.local`;
    const displayName = dto.displayName?.trim() || 'Evaluator User';
    const preferredCity = dto.city?.trim() || null;
    const maxSpiceLevel = dto.maxSpiceLevel ?? null;

    const rawToken = this.tokenService.generateOpaqueToken();
    const tokenHash = this.tokenService.hashToken(rawToken);
    // Short-lived evaluator session (capped at 24h or SESSION_TTL_HOURS, whichever is lower).
    const configuredHours = this.configService.get('SESSION_TTL_HOURS', { infer: true });
    const ttlHours = Math.min(24, Math.max(1, configuredHours));
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash: null, // Eval tokens are session-only; cannot log in with a password.
          role: 'CUSTOMER',
          status: 'ACTIVE',
        },
        select: { id: true, email: true },
      });

      await tx.userProfile.create({
        data: {
          userId: user.id,
          displayName,
          preferredCity,
          dietPreference,
          maxSpiceLevel,
          defaultBudget: budgetPaise,
        },
      });

      if (requestedAllergens.length > 0) {
        await tx.userAllergenPreference.createMany({
          data: requestedAllergens.map((allergenId) => ({
            userId: user.id,
            allergenId,
          })),
        });
      }

      await tx.authSession.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
          userAgent: 'twiggy-genie-eval-client',
        },
      });

      return user;
    });

    // Security: NEVER log rawToken or email details tied to tokens.
    return {
      accessToken: rawToken,
      tokenType: 'Bearer',
      expiresAt: expiresAt.toISOString(),
      user: {
        id: created.id,
        email: created.email,
        profile: {
          displayName,
          dietPreference,
          excludedAllergens: requestedAllergens,
          preferredCity,
          defaultBudgetPaise: budgetPaise,
          maxSpiceLevel,
        },
      },
    };
  }
}
