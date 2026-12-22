import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { SanitizedProfile } from '../auth/auth.service';
import { PrismaService } from '../database/prisma.service';
import type { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getProfile(userId: string): Promise<SanitizedProfile> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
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
    });

    if (!profile) {
      throw new NotFoundException('User profile not found');
    }

    return {
      userId: profile.userId,
      displayName: profile.displayName,
      preferredCity: profile.preferredCity,
      dietPreference: profile.dietPreference,
      maxSpiceLevel: profile.maxSpiceLevel,
      defaultBudgetPaise: profile.defaultBudget,
      excludedAllergens: profile.excludedAllergens.map((a) => a.allergenId),
      updatedAt: profile.updatedAt,
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<SanitizedProfile> {
    const normalizedAllergens =
      dto.excludedAllergens !== undefined
        ? [...new Set(dto.excludedAllergens.map((id) => id.trim().toLowerCase()))]
        : undefined;

    if (normalizedAllergens && normalizedAllergens.length > 0) {
      const existingAllergens = await this.prisma.allergen.findMany({
        where: { id: { in: normalizedAllergens } },
        select: { id: true },
      });
      const existingSet = new Set(existingAllergens.map((a) => a.id));
      const invalid = normalizedAllergens.filter((id) => !existingSet.has(id));
      if (invalid.length > 0) {
        throw new BadRequestException(`Unknown allergen IDs: ${invalid.join(', ')}`);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.userProfile.findUnique({
        where: { userId },
        select: { userId: true },
      });
      if (!current) {
        throw new NotFoundException('User profile not found');
      }

      const data: {
        displayName?: string;
        preferredCity?: string | null;
        dietPreference?: UpdateProfileDto['dietPreference'];
        maxSpiceLevel?: number | null;
        defaultBudget?: number | null;
      } = {};

      if (dto.displayName !== undefined) {
        data.displayName = dto.displayName.trim();
      }
      if (dto.preferredCity !== undefined) {
        data.preferredCity = dto.preferredCity === null ? null : dto.preferredCity.trim();
      }
      if (dto.dietPreference !== undefined) {
        data.dietPreference = dto.dietPreference;
      }
      if (dto.maxSpiceLevel !== undefined) {
        data.maxSpiceLevel = dto.maxSpiceLevel;
      }
      if (dto.defaultBudgetPaise !== undefined) {
        data.defaultBudget = dto.defaultBudgetPaise;
      }

      await tx.userProfile.update({
        where: { userId },
        data,
      });

      if (normalizedAllergens !== undefined) {
        await tx.userAllergenPreference.deleteMany({ where: { userId } });
        if (normalizedAllergens.length > 0) {
          await tx.userAllergenPreference.createMany({
            data: normalizedAllergens.map((allergenId) => ({ userId, allergenId })),
          });
        }
      }

      const updated = await tx.userProfile.findUniqueOrThrow({
        where: { userId },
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
      });

      return {
        userId: updated.userId,
        displayName: updated.displayName,
        preferredCity: updated.preferredCity,
        dietPreference: updated.dietPreference,
        maxSpiceLevel: updated.maxSpiceLevel,
        defaultBudgetPaise: updated.defaultBudget,
        excludedAllergens: updated.excludedAllergens.map((a) => a.allergenId),
        updatedAt: updated.updatedAt,
      };
    });
  }
}
