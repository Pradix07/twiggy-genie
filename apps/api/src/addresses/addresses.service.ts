import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import type { CreateAddressDto } from './dto/create-address.dto';
import type { UpdateAddressDto } from './dto/update-address.dto';

export interface SanitizedAddress {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string;
  postalCode: string;
  lat: string | null;
  lng: string | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ADDRESS_SELECT = {
  id: true,
  label: true,
  line1: true,
  line2: true,
  city: true,
  postalCode: true,
  lat: true,
  lng: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} as const;

function toSanitizedAddress(row: {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string;
  postalCode: string;
  lat: Prisma.Decimal | null;
  lng: Prisma.Decimal | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}): SanitizedAddress {
  return {
    id: row.id,
    label: row.label,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    postalCode: row.postalCode,
    lat: row.lat === null ? null : row.lat.toString(),
    lng: row.lng === null ? null : row.lng.toString(),
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class AddressesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<SanitizedAddress[]> {
    const rows = await this.prisma.address.findMany({
      where: { userId },
      select: ADDRESS_SELECT,
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    return rows.map(toSanitizedAddress);
  }

  async create(userId: string, dto: CreateAddressDto): Promise<SanitizedAddress> {
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const existingCount = await tx.address.count({ where: { userId } });
        // First address automatically becomes default.
        const shouldBeDefault = existingCount === 0 || dto.isDefault === true;

        if (shouldBeDefault && existingCount > 0) {
          await tx.address.updateMany({
            where: { userId, isDefault: true },
            data: { isDefault: false },
          });
        }

        return tx.address.create({
          data: {
            userId,
            label: dto.label.trim(),
            line1: dto.line1.trim(),
            line2: dto.line2 === undefined ? null : dto.line2.trim(),
            city: dto.city.trim(),
            postalCode: dto.postalCode.trim(),
            lat: dto.lat !== undefined ? new Prisma.Decimal(dto.lat.toFixed(6)) : null,
            lng: dto.lng !== undefined ? new Prisma.Decimal(dto.lng.toFixed(6)) : null,
            isDefault: shouldBeDefault,
          },
          select: ADDRESS_SELECT,
        });
      });

      return toSanitizedAddress(created);
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Concurrent default address update detected; please retry');
      }
      throw err;
    }
  }

  async update(
    userId: string,
    addressId: string,
    dto: UpdateAddressDto,
  ): Promise<SanitizedAddress> {
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.address.findFirst({
          where: { id: addressId, userId },
          select: { id: true },
        });
        if (!existing) {
          throw new NotFoundException('Address not found');
        }

        if (dto.isDefault === true) {
          await tx.address.updateMany({
            where: { userId, isDefault: true, NOT: { id: addressId } },
            data: { isDefault: false },
          });
        }

        const data: Prisma.AddressUpdateInput = {};
        if (dto.label !== undefined) data.label = dto.label.trim();
        if (dto.line1 !== undefined) data.line1 = dto.line1.trim();
        if (dto.line2 !== undefined) {
          data.line2 = dto.line2 === null ? null : dto.line2.trim();
        }
        if (dto.city !== undefined) data.city = dto.city.trim();
        if (dto.postalCode !== undefined) data.postalCode = dto.postalCode.trim();
        if (dto.lat !== undefined) {
          data.lat = dto.lat === null ? null : new Prisma.Decimal(dto.lat.toFixed(6));
        }
        if (dto.lng !== undefined) {
          data.lng = dto.lng === null ? null : new Prisma.Decimal(dto.lng.toFixed(6));
        }
        if (dto.isDefault !== undefined) data.isDefault = dto.isDefault;

        return tx.address.update({
          where: { id: addressId },
          data,
          select: ADDRESS_SELECT,
        });
      });

      return toSanitizedAddress(updated);
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Concurrent default address update detected; please retry');
      }
      throw err;
    }
  }

  async setDefault(userId: string, addressId: string): Promise<SanitizedAddress> {
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.address.findFirst({
          where: { id: addressId, userId },
          select: { id: true },
        });
        if (!existing) {
          throw new NotFoundException('Address not found');
        }

        await tx.address.updateMany({
          where: { userId, isDefault: true, NOT: { id: addressId } },
          data: { isDefault: false },
        });

        return tx.address.update({
          where: { id: addressId },
          data: { isDefault: true },
          select: ADDRESS_SELECT,
        });
      });

      return toSanitizedAddress(updated);
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Concurrent default address update detected; please retry');
      }
      throw err;
    }
  }

  async remove(userId: string, addressId: string): Promise<void> {
    try {
      // Strictly scoped delete — does NOT auto-promote another address.
      const deleted = await this.prisma.address.deleteMany({
        where: { id: addressId, userId },
      });
      if (deleted.count === 0) {
        throw new NotFoundException('Address not found');
      }
    } catch (err: unknown) {
      const isFkViolation =
        (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') ||
        (err instanceof Prisma.PrismaClientUnknownRequestError &&
          /23001|restrict_violation|foreign key/i.test(err.message));
      if (isFkViolation) {
        throw new ConflictException(
          'Address is referenced by an existing order confirmation and cannot be deleted',
        );
      }
      throw err;
    }
  }
}
