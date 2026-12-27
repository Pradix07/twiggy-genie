import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type { DietPreference, Prisma } from '@prisma/client';
import { TokenService } from '../auth/token.service';
import { PrismaService } from '../database/prisma.service';
import { isDishAllowedForDiet } from '../orders/utils/diet-safety.util';
import {
  computeOrderSnapshotHash,
  computeRequestHash,
} from '../orders/utils/snapshot-hash.util';
import { evaluateRestaurantAvailability } from '../restaurants/utils/availability.util';
import type {
  AddGroupItemDto,
  CreateGroupDto,
  JoinGroupDto,
  PlaceGroupOrderDto,
  PreviewGroupOrderDto,
  UpdateGroupItemDto,
} from './dto/groups.dto';

const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
const HIGH_VALUE_THRESHOLD_PAISE = 200_000; // ₹2,000

function generateJoinCode(): string {
  return randomBytes(18).toString('base64url');
}

function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

@Injectable()
export class GroupsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
  ) {}

  private async getParticipantWithSafety(userId: string) {
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: {
        displayName: true,
        dietPreference: true,
        maxSpiceLevel: true,
        excludedAllergens: { select: { allergenId: true } },
      },
    });
    return {
      displayName: profile?.displayName ?? 'Member',
      dietPreference: (profile?.dietPreference ?? 'ANY') as DietPreference,
      maxSpiceLevel: profile?.maxSpiceLevel ?? null,
      excludedAllergens: profile?.excludedAllergens.map((a) => a.allergenId.toLowerCase()) ?? [],
    };
  }

  private async loadGroupOrThrow(groupId: string, userId: string) {
    const group = await this.prisma.groupOrder.findUnique({
      where: { id: groupId },
      include: {
        restaurant: {
          include: { cuisine: { select: { slug: true, name: true } } },
        },
        participants: {
          include: {
            excludedAllergens: { select: { allergenId: true } },
          },
          orderBy: { joinedAt: 'asc' },
        },
        cart: {
          include: {
            items: {
              include: {
                dish: {
                  include: { allergens: { select: { allergenId: true } } },
                },
                addedByUser: {
                  select: {
                    id: true,
                    profile: { select: { displayName: true } },
                  },
                },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
        },
        order: {
          select: { id: true, orderNumber: true, status: true, totalAmount: true },
        },
      },
    });

    if (!group) {
      throw new NotFoundException('Group order not found');
    }
    const isMember = group.participants.some((p) => p.userId === userId);
    if (!isMember) {
      throw new NotFoundException('Group order not found');
    }
    return group;
  }

  private computeCombinedSafety(
    participants: Array<{
      displayName: string;
      dietPreference: DietPreference;
      maxSpiceLevel: number | null;
      excludedAllergens: Array<{ allergenId: string }>;
    }>,
  ) {
    const excludedAllergens = new Set<string>();
    const allergenOwners = new Map<string, string[]>();
    let strictestSpice: number | null = null;
    const requiredDiets = new Set<DietPreference>();

    for (const p of participants) {
      requiredDiets.add(p.dietPreference);
      if (p.maxSpiceLevel !== null) {
        strictestSpice =
          strictestSpice === null ? p.maxSpiceLevel : Math.min(strictestSpice, p.maxSpiceLevel);
      }
      for (const a of p.excludedAllergens) {
        const key = a.allergenId.toLowerCase();
        excludedAllergens.add(key);
        const list = allergenOwners.get(key) ?? [];
        list.push(p.displayName);
        allergenOwners.set(key, list);
      }
    }

    let combinedDiet: DietPreference = 'ANY';
    if (requiredDiets.has('JAIN')) combinedDiet = 'JAIN';
    else if (requiredDiets.has('VEG')) combinedDiet = 'VEG';
    else if (requiredDiets.has('EGG')) combinedDiet = 'EGG';
    else if (requiredDiets.has('NONVEG')) combinedDiet = 'NONVEG';

    return {
      excludedAllergens: Array.from(excludedAllergens).sort(),
      allergenOwners,
      combinedDiet,
      strictestSpice,
    };
  }

  private formatGroupResponse(
    group: Awaited<ReturnType<GroupsService['loadGroupOrThrow']>>,
    userId: string,
  ) {
    const isHost = group.hostUserId === userId;
    const combined = this.computeCombinedSafety(group.participants);
    const items = (group.cart?.items ?? []).map((item) => {
      const allergens = item.dish.allergens.map((a) => a.allergenId.toLowerCase());
      const lineTotalPaise = item.unitPriceSnapshot * item.quantity;
      return {
        id: item.id,
        dishId: item.dishId,
        dishName: item.dish.name,
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        spiceLevel: item.dish.spiceLevel,
        allergens,
        isAvailable: item.dish.isAvailable,
        quantity: item.quantity,
        unitPriceSnapshotPaise: item.unitPriceSnapshot,
        currentPricePaise: item.dish.price,
        priceChanged: item.dish.price !== item.unitPriceSnapshot,
        lineTotalPaise,
        lineTotalInr: paiseToInr(lineTotalPaise),
        addedByUserId: item.addedByUserId,
        addedByDisplayName: item.addedByUser.profile?.displayName ?? 'Member',
        isMine: item.addedByUserId === userId,
      };
    });

    const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
    const availability = evaluateRestaurantAvailability({
      isOpen: group.restaurant.isOpen,
      openMinute: group.restaurant.openMinute,
      closeMinute: group.restaurant.closeMinute,
      spansMidnight: group.restaurant.spansMidnight,
      timezone: group.restaurant.timezone,
    });

    return {
      id: group.id,
      status: group.status,
      isHost,
      // Only expose the joinCode while OPEN and non-expired to participants.
      joinCode:
        group.status === 'OPEN' && group.expiresAt.getTime() > Date.now() ? group.joinCode : null,
      expiresAt: group.expiresAt.toISOString(),
      restaurant: {
        id: group.restaurant.id,
        name: group.restaurant.name,
        city: group.restaurant.city,
        cuisine: group.restaurant.cuisine,
        availability,
      },
      // Privacy: NEVER leak participant emails, addresses, or private orders.
      participants: group.participants.map((p) => ({
        id: p.id,
        userId: p.userId,
        displayName: p.displayName,
        role: p.role,
        dietPreference: p.dietPreference,
        maxSpiceLevel: p.maxSpiceLevel,
        excludedAllergens: p.excludedAllergens.map((a) => a.allergenId.toLowerCase()),
        dietaryNote: p.dietaryNote,
        joinedAt: p.joinedAt.toISOString(),
      })),
      combinedSafety: {
        excludedAllergens: combined.excludedAllergens,
        combinedDiet: combined.combinedDiet,
        strictestSpice: combined.strictestSpice,
      },
      cart: {
        id: group.cart?.id ?? null,
        version: group.cart?.version ?? 0,
        items,
        itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
        subtotalPaise,
        subtotalInr: paiseToInr(subtotalPaise),
      },
      order: group.order
        ? {
            id: group.order.id,
            orderNumber: group.order.orderNumber,
            status: group.order.status,
            totalAmountPaise: group.order.totalAmount,
            totalAmountInr: paiseToInr(group.order.totalAmount),
          }
        : null,
      createdAt: group.createdAt.toISOString(),
      updatedAt: group.updatedAt.toISOString(),
    };
  }

  async createGroup(userId: string, dto: CreateGroupDto) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: dto.restaurantId },
      select: {
        id: true,
        name: true,
        isOpen: true,
        openMinute: true,
        closeMinute: true,
        spansMidnight: true,
        timezone: true,
      },
    });
    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }

    const hostSafety = await this.getParticipantWithSafety(userId);
    const expiresAt = new Date(Date.now() + (dto.expiresInHours ?? 24) * 60 * 60 * 1000);
    const joinCode = generateJoinCode();

    const groupId = await this.prisma.$transaction(async (tx) => {
      const group = await tx.groupOrder.create({
        data: {
          hostUserId: userId,
          restaurantId: restaurant.id,
          joinCode,
          status: 'OPEN',
          expiresAt,
        },
        select: { id: true },
      });

      const participant = await tx.groupParticipant.create({
        data: {
          groupOrderId: group.id,
          userId,
          displayName: hostSafety.displayName,
          role: 'HOST',
          dietPreference: hostSafety.dietPreference,
          maxSpiceLevel: hostSafety.maxSpiceLevel,
        },
        select: { id: true },
      });

      if (hostSafety.excludedAllergens.length > 0) {
        await tx.groupParticipantAllergen.createMany({
          data: hostSafety.excludedAllergens.map((allergenId) => ({
            groupParticipantId: participant.id,
            allergenId,
          })),
        });
      }

      await tx.cart.create({
        data: {
          userId,
          restaurantId: restaurant.id,
          groupOrderId: group.id,
          status: 'ACTIVE',
          version: 1,
        },
      });

      return group.id;
    });

    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async listGroups(userId: string) {
    const groups = await this.prisma.groupOrder.findMany({
      where: {
        participants: { some: { userId } },
      },
      include: {
        restaurant: { select: { id: true, name: true, city: true } },
        _count: { select: { participants: true } },
        cart: {
          select: {
            items: { select: { quantity: true, unitPriceSnapshot: true } },
          },
        },
        order: { select: { id: true, orderNumber: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    return groups.map((g) => {
      const items = g.cart?.items ?? [];
      const subtotalPaise = items.reduce((s, i) => s + i.unitPriceSnapshot * i.quantity, 0);
      return {
        id: g.id,
        status: g.status,
        isHost: g.hostUserId === userId,
        restaurant: g.restaurant,
        participantCount: g._count.participants,
        itemCount: items.reduce((s, i) => s + i.quantity, 0),
        subtotalPaise,
        subtotalInr: paiseToInr(subtotalPaise),
        expiresAt: g.expiresAt.toISOString(),
        order: g.order,
        createdAt: g.createdAt.toISOString(),
      };
    });
  }

  async getGroup(userId: string, groupId: string) {
    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async joinGroup(userId: string, dto: JoinGroupDto) {
    const group = await this.prisma.groupOrder.findUnique({
      where: { joinCode: dto.joinCode.trim() },
      include: {
        participants: { select: { userId: true } },
      },
    });

    if (!group) {
      throw new NotFoundException('Invalid or revoked group invitation code');
    }
    if (group.status !== 'OPEN') {
      throw new ConflictException(`Group order is ${group.status} and not accepting new members`);
    }
    if (group.expiresAt.getTime() <= Date.now()) {
      throw new ConflictException('Group invitation has expired');
    }

    const alreadyJoined = group.participants.some((p) => p.userId === userId);
    if (!alreadyJoined) {
      const safety = await this.getParticipantWithSafety(userId);
      await this.prisma.$transaction(async (tx) => {
        const participant = await tx.groupParticipant.create({
          data: {
            groupOrderId: group.id,
            userId,
            displayName: safety.displayName,
            role: 'MEMBER',
            dietPreference: safety.dietPreference,
            maxSpiceLevel: safety.maxSpiceLevel,
            dietaryNote: dto.dietaryNote?.trim() || null,
          },
          select: { id: true },
        });
        if (safety.excludedAllergens.length > 0) {
          await tx.groupParticipantAllergen.createMany({
            data: safety.excludedAllergens.map((allergenId) => ({
              groupParticipantId: participant.id,
              allergenId,
            })),
          });
        }
        // Invalidate any pending confirmation whenever participant restrictions change.
        await tx.orderConfirmation.updateMany({
          where: { cart: { groupOrderId: group.id }, status: 'PENDING' },
          data: { status: 'INVALIDATED' },
        });
      });
    }

    const loaded = await this.loadGroupOrThrow(group.id, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async rotateJoinCode(userId: string, groupId: string) {
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.hostUserId !== userId) {
      throw new ForbiddenException('Only the group host can rotate the invitation code');
    }
    if (group.status !== 'OPEN') {
      throw new ConflictException('Can only rotate invitation code while group is OPEN');
    }
    const newCode = generateJoinCode();
    await this.prisma.groupOrder.update({
      where: { id: groupId },
      data: { joinCode: newCode },
    });
    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async setGroupLock(userId: string, groupId: string, locked: boolean) {
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.hostUserId !== userId) {
      throw new ForbiddenException('Only the group host can lock or unlock the group cart');
    }
    const expected = locked ? 'OPEN' : 'LOCKED';
    const next = locked ? 'LOCKED' : 'OPEN';
    if (group.status !== expected) {
      throw new ConflictException(`Group order must be ${expected} to transition to ${next}`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.groupOrder.update({
        where: { id: groupId },
        data: { status: next },
      });
      if (!locked && group.cart) {
        await tx.orderConfirmation.updateMany({
          where: { cartId: group.cart.id, status: 'PENDING' },
          data: { status: 'INVALIDATED' },
        });
      }
    });
    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async cancelGroup(userId: string, groupId: string) {
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.hostUserId !== userId) {
      throw new ForbiddenException('Only the group host can cancel this group order');
    }
    if (group.status !== 'OPEN' && group.status !== 'LOCKED') {
      throw new ConflictException(`Group order in status ${group.status} cannot be cancelled`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.groupOrder.update({
        where: { id: groupId },
        data: { status: 'CANCELLED', joinCode: generateJoinCode() },
      });
      if (group.cart) {
        await tx.cart.update({
          where: { id: group.cart.id },
          data: { status: 'ABANDONED' },
        });
        await tx.orderConfirmation.updateMany({
          where: { cartId: group.cart.id, status: 'PENDING' },
          data: { status: 'INVALIDATED' },
        });
      }
    });
    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async addItem(userId: string, groupId: string, dto: AddGroupItemDto) {
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.status !== 'OPEN') {
      throw new ConflictException('Group cart is locked or closed; items cannot be added');
    }
    if (group.expiresAt.getTime() <= Date.now()) {
      throw new ConflictException('Group order has expired');
    }
    if (!group.cart) {
      throw new ConflictException('Group cart is unavailable');
    }

    const availability = evaluateRestaurantAvailability({
      isOpen: group.restaurant.isOpen,
      openMinute: group.restaurant.openMinute,
      closeMinute: group.restaurant.closeMinute,
      spansMidnight: group.restaurant.spansMidnight,
      timezone: group.restaurant.timezone,
    });
    if (!availability.isOrderable) {
      throw new ConflictException('Restaurant is currently closed');
    }

    const dish = await this.prisma.dish.findFirst({
      where: { id: dto.dishId, restaurantId: group.restaurantId },
      include: { allergens: { select: { allergenId: true } } },
    });
    if (!dish) {
      throw new NotFoundException('Dish not found at this group restaurant');
    }
    if (!dish.isAvailable) {
      throw new ConflictException('Dish is currently unavailable');
    }

    // HARD GROUP ALLERGEN SAFETY: block ANY dish containing an allergen excluded by ANY participant.
    const combined = this.computeCombinedSafety(group.participants);
    const dishAllergens = dish.allergens.map((a) => a.allergenId.toLowerCase());
    const conflictingAllergens = dishAllergens.filter((a) =>
      combined.excludedAllergens.includes(a),
    );
    if (conflictingAllergens.length > 0) {
      throw new BadRequestException({
        code: 'GROUP_ALLERGEN_CONFLICT',
        message: `Cannot add "${dish.name}" because it contains allergen(s) excluded by a group member: ${conflictingAllergens.join(', ')}`,
        allergens: conflictingAllergens,
      });
    }

    const cartId = group.cart.id;
    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.upsert({
        where: {
          cartId_dishId_addedByUserId: {
            cartId,
            dishId: dish.id,
            addedByUserId: userId,
          },
        },
        create: {
          cartId,
          dishId: dish.id,
          addedByUserId: userId,
          quantity: dto.quantity,
          unitPriceSnapshot: dish.price,
        },
        update: {
          quantity: dto.quantity,
          unitPriceSnapshot: dish.price,
        },
      });
      await tx.cart.update({
        where: { id: cartId },
        data: { version: { increment: 1 } },
      });
      await tx.orderConfirmation.updateMany({
        where: { cartId, status: 'PENDING' },
        data: { status: 'INVALIDATED' },
      });
    });

    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async updateItem(userId: string, groupId: string, itemId: string, dto: UpdateGroupItemDto) {
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.status !== 'OPEN') {
      throw new ConflictException('Group cart is locked or closed');
    }
    if (!group.cart) {
      throw new NotFoundException('Group cart not found');
    }

    const item = group.cart.items.find((i) => i.id === itemId);
    if (!item) {
      throw new NotFoundException('Group cart item not found');
    }
    if (item.addedByUserId !== userId) {
      throw new ForbiddenException('You can only update items that you added');
    }

    const cartId = group.cart.id;
    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.update({
        where: { id: itemId },
        data: { quantity: dto.quantity },
      });
      await tx.cart.update({
        where: { id: cartId },
        data: { version: { increment: 1 } },
      });
      await tx.orderConfirmation.updateMany({
        where: { cartId, status: 'PENDING' },
        data: { status: 'INVALIDATED' },
      });
    });

    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async removeItem(userId: string, groupId: string, itemId: string) {
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.status !== 'OPEN') {
      throw new ConflictException('Group cart is locked or closed');
    }
    if (!group.cart) {
      throw new NotFoundException('Group cart not found');
    }

    const item = group.cart.items.find((i) => i.id === itemId);
    if (!item) {
      throw new NotFoundException('Group cart item not found');
    }
    if (item.addedByUserId !== userId) {
      throw new ForbiddenException('You can only remove items that you added');
    }

    const cartId = group.cart.id;
    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.delete({ where: { id: itemId } });
      await tx.cart.update({
        where: { id: cartId },
        data: { version: { increment: 1 } },
      });
      await tx.orderConfirmation.updateMany({
        where: { cartId, status: 'PENDING' },
        data: { status: 'INVALIDATED' },
      });
    });

    const loaded = await this.loadGroupOrThrow(groupId, userId);
    return this.formatGroupResponse(loaded, userId);
  }

  async previewGroupOrder(userId: string, groupId: string, dto: PreviewGroupOrderDto) {
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.hostUserId !== userId) {
      throw new ForbiddenException('Only the group host can preview and place the group order');
    }
    if (group.status !== 'LOCKED') {
      throw new ConflictException('Lock the group cart before previewing the consolidated order');
    }
    if (!group.cart || group.cart.items.length === 0) {
      throw new BadRequestException('Group cart is empty');
    }

    const address = await this.prisma.address.findFirst({
      where: { id: dto.addressId, userId },
    });
    if (!address) {
      throw new NotFoundException('Delivery address not found');
    }

    const availability = evaluateRestaurantAvailability({
      isOpen: group.restaurant.isOpen,
      openMinute: group.restaurant.openMinute,
      closeMinute: group.restaurant.closeMinute,
      spansMidnight: group.restaurant.spansMidnight,
      timezone: group.restaurant.timezone,
    });
    if (!availability.isOrderable) {
      throw new ConflictException('Restaurant is currently closed');
    }

    const combined = this.computeCombinedSafety(group.participants);
    const violations: Array<{ code: string; message: string; dishId?: string }> = [];
    const snapshotItems: Array<{ dishId: string; quantity: number; unitPricePaise: number }> = [];
    let subtotalPaise = 0;

    for (const item of group.cart.items) {
      if (!item.dish.isAvailable) {
        violations.push({
          code: 'DISH_UNAVAILABLE',
          dishId: item.dishId,
          message: `"${item.dish.name}" is currently unavailable`,
        });
      }
      const allergens = item.dish.allergens.map((a) => a.allergenId.toLowerCase());
      const badAllergens = allergens.filter((a) => combined.excludedAllergens.includes(a));
      if (badAllergens.length > 0) {
        violations.push({
          code: 'GROUP_ALLERGEN_CONFLICT',
          dishId: item.dishId,
          message: `"${item.dish.name}" contains excluded group allergen(s): ${badAllergens.join(', ')}`,
        });
      }
      if (
        !isDishAllowedForDiet(
          {
            id: item.dish.id,
            name: item.dish.name,
            vegType: item.dish.vegType,
            jainFriendly: item.dish.jainFriendly,
            spiceLevel: item.dish.spiceLevel,
            allergens,
          },
          combined.combinedDiet,
        )
      ) {
        violations.push({
          code: 'GROUP_DIET_WARNING',
          dishId: item.dishId,
          message: `"${item.dish.name}" conflicts with group dietary restriction ${combined.combinedDiet}`,
        });
      }
      if (item.dish.price !== item.unitPriceSnapshot) {
        violations.push({
          code: 'PRICE_DRIFT',
          dishId: item.dishId,
          message: `"${item.dish.name}" price changed from ₹${paiseToInr(item.unitPriceSnapshot)} to ₹${paiseToInr(item.dish.price)}`,
        });
      }

      const unitPrice = item.dish.price;
      subtotalPaise += unitPrice * item.quantity;
      snapshotItems.push({ dishId: item.dishId, quantity: item.quantity, unitPricePaise: unitPrice });
    }

    const deliveryFeePaise = 0;
    const taxAmountPaise = 0;
    const totalAmountPaise = subtotalPaise + deliveryFeePaise + taxAmountPaise;
    const requiresHighValueAck = totalAmountPaise > HIGH_VALUE_THRESHOLD_PAISE;

    // Hard block ONLY allergen conflicts and unavailable dishes (no override allowed).
    const blockingViolations = violations.filter(
      (v) => v.code === 'GROUP_ALLERGEN_CONFLICT' || v.code === 'DISH_UNAVAILABLE',
    );
    if (blockingViolations.length > 0) {
      throw new BadRequestException({
        code: 'GROUP_ORDER_SAFETY_BLOCKED',
        message: 'Group order is blocked by safety or availability constraints',
        violations: blockingViolations,
      });
    }

    // Aggregate per-dish snapshot hashes deterministically (group carts may have same dish by multiple users).
    const aggregatedMap = new Map<string, { dishId: string; quantity: number; unitPricePaise: number }>();
    for (const si of snapshotItems) {
      const existing = aggregatedMap.get(si.dishId);
      if (existing) existing.quantity += si.quantity;
      else aggregatedMap.set(si.dishId, { ...si });
    }

    const snapshotHash = computeOrderSnapshotHash({
      userId,
      cartId: group.cart.id,
      cartVersion: group.cart.version,
      restaurantId: group.restaurantId,
      address: {
        id: address.id,
        label: address.label,
        line1: address.line1,
        line2: address.line2,
        city: address.city,
        postalCode: address.postalCode,
        lat: address.lat?.toString() ?? null,
        lng: address.lng?.toString() ?? null,
      },
      items: Array.from(aggregatedMap.values()),
      subtotalPaise,
      deliveryFeePaise,
      taxAmountPaise,
      totalAmountPaise,
    });

    const previewToken = this.tokenService.generateOpaqueToken();
    const tokenHash = this.tokenService.hashToken(previewToken);
    const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

    const confirmation = await this.prisma.$transaction(async (tx) => {
      await tx.orderConfirmation.updateMany({
        where: { cartId: group.cart!.id, status: 'PENDING' },
        data: { status: 'INVALIDATED' },
      });

      return tx.orderConfirmation.create({
        data: {
          tokenHash,
          userId,
          cartId: group.cart!.id,
          cartVersion: group.cart!.version,
          cartSnapshotHash: snapshotHash,
          addressId: address.id,
          totalAmount: totalAmountPaise,
          requiresHighValueAck,
          status: 'PENDING',
          expiresAt,
        },
        select: { id: true, expiresAt: true },
      });
    });

    return {
      confirmationId: confirmation.id,
      previewToken,
      expiresAt: confirmation.expiresAt.toISOString(),
      requiresHighValueAck,
      subtotalPaise,
      deliveryFeePaise,
      taxAmountPaise,
      totalAmountPaise,
      totalAmountInr: paiseToInr(totalAmountPaise),
      warnings: violations,
      restaurant: {
        id: group.restaurant.id,
        name: group.restaurant.name,
        city: group.restaurant.city,
      },
      address: {
        id: address.id,
        label: address.label,
        line1: address.line1,
        city: address.city,
        postalCode: address.postalCode,
      },
      itemCount: snapshotItems.reduce((s, i) => s + i.quantity, 0),
    };
  }

  async placeGroupOrder(
    userId: string,
    groupId: string,
    dto: PlaceGroupOrderDto,
    idempotencyKey: string | undefined,
  ) {
    if (!idempotencyKey || idempotencyKey.trim().length < 8) {
      throw new BadRequestException('Idempotency-Key header (min 8 chars) is required');
    }
    const cleanKey = idempotencyKey.trim().slice(0, 128);
    const group = await this.loadGroupOrThrow(groupId, userId);
    if (group.hostUserId !== userId) {
      throw new ForbiddenException('Only the group host can place the group order');
    }

    const requestHash = computeRequestHash({
      groupId,
      confirmationId: dto.confirmationId,
      previewTokenHash: this.tokenService.hashToken(dto.previewToken),
      approvalTokenHash: this.tokenService.hashToken(dto.approvalToken),
    });

    const existingIdem = await this.prisma.idempotencyRecord.findUnique({
      where: {
        userId_operation_idempotencyKey: {
          userId,
          operation: 'place_group_order',
          idempotencyKey: cleanKey,
        },
      },
    });
    if (existingIdem) {
      if (existingIdem.requestHash !== requestHash) {
        throw new ConflictException('Idempotency-Key already used with different request payload');
      }
      if (existingIdem.status === 'COMPLETED' && existingIdem.responseBody) {
        return {
          statusCode: existingIdem.responseStatus ?? 200,
          body: existingIdem.responseBody,
        };
      }
      throw new ConflictException('Duplicate group order request is already in progress');
    }

    if (group.status !== 'LOCKED' || !group.cart || group.cart.items.length === 0) {
      throw new ConflictException('Group order must be LOCKED with items before placement');
    }

    const previewHash = this.tokenService.hashToken(dto.previewToken);
    const approvalHash = this.tokenService.hashToken(dto.approvalToken);
    const combined = this.computeCombinedSafety(group.participants);

    const responseBody = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const confirmation = await tx.orderConfirmation.findUnique({
        where: { id: dto.confirmationId },
        include: { address: true },
      });
      if (!confirmation || confirmation.userId !== userId || confirmation.cartId !== group.cart!.id) {
        throw new NotFoundException('Order confirmation not found');
      }
      if (confirmation.status !== 'PENDING') {
        throw new ConflictException(`Order confirmation is ${confirmation.status}`);
      }
      if (confirmation.expiresAt.getTime() <= Date.now()) {
        throw new ConflictException('Order confirmation has expired');
      }
      if (confirmation.tokenHash !== previewHash) {
        throw new ForbiddenException('Invalid preview token');
      }
      if (!confirmation.approvedAt || confirmation.approvalTokenHash !== approvalHash) {
        throw new ForbiddenException('Order confirmation requires explicit human approval');
      }
      if (confirmation.requiresHighValueAck && !confirmation.highValueApprovedAt) {
        throw new ForbiddenException(
          'Orders above ₹2,000 require separate high-value human confirmation',
        );
      }

      // Re-validate allergen safety inside the transaction.
      for (const item of group.cart!.items) {
        if (!item.dish.isAvailable) {
          throw new ConflictException(`"${item.dish.name}" is no longer available`);
        }
        const allergens = item.dish.allergens.map((a) => a.allergenId.toLowerCase());
        if (allergens.some((a) => combined.excludedAllergens.includes(a))) {
          throw new ConflictException(
            `Group order blocked: "${item.dish.name}" violates a participant allergen restriction`,
          );
        }
      }

      const consumed = await tx.orderConfirmation.updateMany({
        where: { id: confirmation.id, status: 'PENDING', cartVersion: group.cart!.version },
        data: { status: 'CONSUMED', consumedAt: new Date() },
      });
      if (consumed.count !== 1) {
        throw new ConflictException('Confirmation already consumed or cart modified');
      }

      const idem = await tx.idempotencyRecord.create({
        data: {
          userId,
          operation: 'place_group_order',
          idempotencyKey: cleanKey,
          requestHash,
          status: 'IN_PROGRESS',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
        select: { id: true },
      });

      const orderNumber = `TGG-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const subtotalPaise = group.cart!.items.reduce(
        (sum, i) => sum + i.dish.price * i.quantity,
        0,
      );
      if (subtotalPaise !== confirmation.totalAmount) {
        throw new ConflictException('Live prices changed since preview; please preview again');
      }

      const order = await tx.order.create({
        data: {
          orderNumber,
          userId,
          restaurantId: group.restaurantId,
          cartId: group.cart!.id,
          confirmationId: confirmation.id,
          groupOrderId: group.id,
          status: 'PLACED',
          subtotal: subtotalPaise,
          deliveryFee: 0,
          taxAmount: 0,
          totalAmount: subtotalPaise,
          deliveryAddressSnapshot: {
            id: confirmation.address.id,
            label: confirmation.address.label,
            line1: confirmation.address.line1,
            line2: confirmation.address.line2,
            city: confirmation.address.city,
            postalCode: confirmation.address.postalCode,
          },
          items: {
            create: group.cart!.items.map((i) => ({
              dishId: i.dishId,
              dishNameSnapshot: i.dish.name,
              vegTypeSnapshot: i.dish.vegType,
              allergensSnapshot: i.dish.allergens.map((a) => a.allergenId),
              quantity: i.quantity,
              unitPriceSnapshot: i.dish.price,
              lineTotal: i.dish.price * i.quantity,
            })),
          },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: 'PLACED',
              actorUserId: userId,
              reason: 'Group order placed with explicit host approval',
            },
          },
        },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          totalAmount: true,
          placedAt: true,
        },
      });

      await tx.cart.update({
        where: { id: group.cart!.id },
        data: { status: 'CHECKED_OUT' },
      });
      await tx.groupOrder.update({
        where: { id: group.id },
        data: { status: 'ORDERED', joinCode: generateJoinCode() },
      });

      const body = {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        groupOrderId: group.id,
        totalAmountPaise: order.totalAmount,
        totalAmountInr: paiseToInr(order.totalAmount),
        placedAt: order.placedAt.toISOString(),
      };

      await tx.idempotencyRecord.update({
        where: { id: idem.id },
        data: { status: 'COMPLETED', responseStatus: 201, responseBody: body },
      });

      return body;
    });

    return { statusCode: 201, body: responseBody };
  }
}
