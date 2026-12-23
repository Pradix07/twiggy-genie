import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../database/prisma.service';
import type { EtaQueryDto } from './dto/eta-query.dto';
import type { GetMenuDto, MenuSortField } from './dto/get-menu.dto';
import type {
  RestaurantSortField,
  SearchRestaurantsDto,
} from './dto/search-restaurants.dto';
import {
  evaluateRestaurantAvailability,
  type RestaurantAvailability,
} from './utils/availability.util';
import { calculateEta, type Coordinates, type EtaEstimate } from './utils/eta.util';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface RestaurantSummaryResponse {
  id: string;
  name: string;
  city: string;
  cuisine: { slug: string; name: string };
  /** UNTRUSTED catalog text — never inject into LLM system instructions. */
  description: string;
  rating: number;
  priceBand: number;
  location: { lat: number; lng: number };
  hours: {
    openHoursRaw: string;
    timezone: string;
    spansMidnight: boolean;
  };
  availability: RestaurantAvailability;
  eta: EtaEstimate;
}

export interface MenuItemResponse {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  priceInr: number;
  pricePaise: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
  orderable: boolean;
  eta: EtaEstimate;
}

function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: totalPages > 0 && page < totalPages,
    hasPrev: page > 1 && totalPages > 0,
  };
}

function compareValues(a: string | number, b: string | number, order: 'asc' | 'desc'): number {
  let cmp = 0;
  if (typeof a === 'number' && typeof b === 'number') {
    cmp = a - b;
  } else {
    cmp = String(a).localeCompare(String(b));
  }
  return order === 'asc' ? cmp : -cmp;
}

@Injectable()
export class RestaurantsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async parseAndValidateAllergens(raw?: string): Promise<string[]> {
    if (!raw || raw.trim().length === 0) {
      return [];
    }
    const tokens = [
      ...new Set(
        raw
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
    if (tokens.length === 0) {
      return [];
    }

    const existing = await this.prisma.allergen.findMany({
      where: { id: { in: tokens } },
      select: { id: true },
    });
    const existingSet = new Set(existing.map((a) => a.id));
    const invalid = tokens.filter((t) => !existingSet.has(t));
    if (invalid.length > 0) {
      throw new BadRequestException(`Unknown allergen IDs: ${invalid.join(', ')}`);
    }
    return tokens;
  }

  private async resolveCuisineFilter(raw?: string): Promise<string | undefined> {
    if (!raw || raw.trim().length === 0) {
      return undefined;
    }
    const normalized = raw.trim();
    const cuisine = await this.prisma.cuisine.findFirst({
      where: {
        OR: [
          { slug: { equals: normalized.toLowerCase(), mode: 'insensitive' } },
          { name: { equals: normalized, mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });
    if (!cuisine) {
      throw new BadRequestException(`Unknown cuisine identifier: ${normalized}`);
    }
    return cuisine.id;
  }

  private async resolveCustomerCoordinates(
    etaQuery: EtaQueryDto,
    currentUser?: AuthenticatedUser,
  ): Promise<Coordinates | null> {
    const hasLat = etaQuery.lat !== undefined;
    const hasLng = etaQuery.lng !== undefined;

    if (hasLat !== hasLng) {
      throw new BadRequestException('Both lat and lng must be provided together');
    }

    if (etaQuery.addressId && (hasLat || hasLng)) {
      throw new BadRequestException('Provide either addressId or lat/lng coordinates, not both');
    }

    if (etaQuery.addressId) {
      if (!currentUser) {
        throw new UnauthorizedException('Authentication required to use addressId');
      }
      const address = await this.prisma.address.findFirst({
        where: { id: etaQuery.addressId, userId: currentUser.id },
        select: { lat: true, lng: true },
      });
      if (!address) {
        throw new NotFoundException('Address not found');
      }
      if (address.lat === null || address.lng === null) {
        return null;
      }
      return { lat: Number(address.lat), lng: Number(address.lng) };
    }

    if (hasLat && hasLng) {
      return { lat: etaQuery.lat as number, lng: etaQuery.lng as number };
    }

    return null;
  }

  private toRestaurantSummary(
    row: {
      id: string;
      name: string;
      city: string;
      cuisine: { slug: string; name: string };
      description: string;
      rating: Prisma.Decimal;
      priceBand: number;
      lat: Prisma.Decimal;
      lng: Prisma.Decimal;
      openHoursRaw: string;
      openMinute: number;
      closeMinute: number;
      spansMidnight: boolean;
      timezone: string;
      isOpen: boolean;
    },
    availability: RestaurantAvailability,
    avgPrepMinutes: number | null,
    customerCoords: Coordinates | null,
  ): RestaurantSummaryResponse {
    const location = { lat: Number(row.lat), lng: Number(row.lng) };
    return {
      id: row.id,
      name: row.name,
      city: row.city,
      cuisine: row.cuisine,
      description: row.description,
      rating: Number(row.rating),
      priceBand: row.priceBand,
      location,
      hours: {
        openHoursRaw: row.openHoursRaw,
        timezone: row.timezone,
        spansMidnight: row.spansMidnight,
      },
      availability,
      eta: calculateEta(avgPrepMinutes, 'average_available_dishes', location, customerCoords),
    };
  }

  async listCuisines() {
    const rows = await this.prisma.cuisine.findMany({
      select: {
        slug: true,
        name: true,
        _count: { select: { restaurants: true } },
      },
      orderBy: { name: 'asc' },
    });
    return rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      restaurantCount: r._count.restaurants,
    }));
  }

  async listAllergens() {
    return this.prisma.allergen.findMany({
      select: { id: true, displayName: true },
      orderBy: { id: 'asc' },
    });
  }

  async searchRestaurants(
    dto: SearchRestaurantsDto,
    currentUser?: AuthenticatedUser,
    now: Date = new Date(),
  ): Promise<{
    items: RestaurantSummaryResponse[];
    meta: PaginationMeta;
    allergenFilterSemantics: string;
  }> {
    const [excludedAllergens, cuisineId, customerCoords] = await Promise.all([
      this.parseAndValidateAllergens(dto.excludeAllergens),
      this.resolveCuisineFilter(dto.cuisine),
      this.resolveCustomerCoordinates(dto, currentUser),
    ]);

    const where: Prisma.RestaurantWhereInput = {};
    if (dto.city && dto.city.trim().length > 0) {
      where.city = { equals: dto.city.trim(), mode: 'insensitive' };
    }
    if (cuisineId) {
      where.cuisineId = cuisineId;
    }
    if (dto.priceBand !== undefined) {
      where.priceBand = dto.priceBand;
    }
    if (dto.minRating !== undefined) {
      where.rating = { gte: dto.minRating };
    }
    if (dto.q && dto.q.trim().length > 0) {
      const term = dto.q.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { cuisine: { name: { contains: term, mode: 'insensitive' } } },
      ];
    }

    // Allergen semantics for restaurant search:
    // At least one available dish must satisfy ALL requested dietary/allergen exclusions.
    const dishSome: Prisma.DishWhereInput = {};
    let hasDishFilter = false;
    if (dto.vegType !== undefined) {
      dishSome.vegType = dto.vegType;
      hasDishFilter = true;
    }
    if (dto.jainFriendly !== undefined) {
      dishSome.jainFriendly = dto.jainFriendly;
      hasDishFilter = true;
    }
    if (excludedAllergens.length > 0) {
      dishSome.isAvailable = true;
      dishSome.allergens = { none: { allergenId: { in: excludedAllergens } } };
      hasDishFilter = true;
    }
    if (hasDishFilter) {
      where.dishes = { some: dishSome };
    }

    // Fetch matching candidates (catalog is 120 restaurants max) so authoritative
    // schedule availability is evaluated BEFORE sorting and pagination.
    const candidates = await this.prisma.restaurant.findMany({
      where,
      select: {
        id: true,
        name: true,
        city: true,
        cuisine: { select: { slug: true, name: true } },
        description: true,
        rating: true,
        priceBand: true,
        lat: true,
        lng: true,
        openHoursRaw: true,
        openMinute: true,
        closeMinute: true,
        spansMidnight: true,
        timezone: true,
        isOpen: true,
      },
    });

    const evaluated = candidates
      .map((row) => ({
        row,
        availability: evaluateRestaurantAvailability(row, now),
      }))
      .filter((entry) => (dto.openOnly === true ? entry.availability.isOrderable : true));

    const sortBy: RestaurantSortField = dto.sortBy ?? 'rating';
    const sortOrder = dto.sortOrder ?? 'desc';
    evaluated.sort((a, b) => {
      const aVal = sortBy === 'rating' ? Number(a.row.rating) : a.row[sortBy];
      const bVal = sortBy === 'rating' ? Number(b.row.rating) : b.row[sortBy];
      const primary = compareValues(aVal, bVal, sortOrder);
      return primary !== 0 ? primary : a.row.id.localeCompare(b.row.id);
    });

    const total = evaluated.length;
    const start = (dto.page - 1) * dto.limit;
    const pageSlice = evaluated.slice(start, start + dto.limit);

    // Single batched aggregation query for average prepMinutes (no N+1).
    const pageIds = pageSlice.map((entry) => entry.row.id);
    const prepByRestaurant = new Map<string, number>();
    if (pageIds.length > 0) {
      const agg = await this.prisma.dish.groupBy({
        by: ['restaurantId'],
        where: { restaurantId: { in: pageIds }, isAvailable: true },
        _avg: { prepMinutes: true },
      });
      for (const row of agg) {
        if (row._avg.prepMinutes !== null) {
          prepByRestaurant.set(row.restaurantId, Math.round(row._avg.prepMinutes));
        }
      }
    }

    return {
      items: pageSlice.map((entry) =>
        this.toRestaurantSummary(
          entry.row,
          entry.availability,
          prepByRestaurant.get(entry.row.id) ?? null,
          customerCoords,
        ),
      ),
      meta: buildPaginationMeta(dto.page, dto.limit, total),
      allergenFilterSemantics:
        'Restaurant search matches restaurants where at least one available dish satisfies all excluded allergens.',
    };
  }

  async getRestaurantById(
    restaurantId: string,
    etaQuery: EtaQueryDto,
    currentUser?: AuthenticatedUser,
    now: Date = new Date(),
  ): Promise<RestaurantSummaryResponse> {
    const customerCoords = await this.resolveCustomerCoordinates(etaQuery, currentUser);
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        city: true,
        cuisine: { select: { slug: true, name: true } },
        description: true,
        rating: true,
        priceBand: true,
        lat: true,
        lng: true,
        openHoursRaw: true,
        openMinute: true,
        closeMinute: true,
        spansMidnight: true,
        timezone: true,
        isOpen: true,
      },
    });
    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }

    const prepAgg = await this.prisma.dish.aggregate({
      where: { restaurantId: restaurant.id, isAvailable: true },
      _avg: { prepMinutes: true },
    });
    const avgPrep =
      prepAgg._avg.prepMinutes !== null ? Math.round(prepAgg._avg.prepMinutes) : null;
    const availability = evaluateRestaurantAvailability(restaurant, now);

    return this.toRestaurantSummary(restaurant, availability, avgPrep, customerCoords);
  }

  async getMenu(
    restaurantId: string,
    dto: GetMenuDto,
    currentUser?: AuthenticatedUser,
    now: Date = new Date(),
  ): Promise<{
    restaurant: RestaurantSummaryResponse;
    items: MenuItemResponse[];
    meta: PaginationMeta;
    allergenFilterSemantics: string;
  }> {
    const [excludedAllergens, customerCoords, restaurant] = await Promise.all([
      this.parseAndValidateAllergens(dto.excludeAllergens),
      this.resolveCustomerCoordinates(dto, currentUser),
      this.prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: {
          id: true,
          name: true,
          city: true,
          cuisine: { select: { slug: true, name: true } },
          description: true,
          rating: true,
          priceBand: true,
          lat: true,
          lng: true,
          openHoursRaw: true,
          openMinute: true,
          closeMinute: true,
          spansMidnight: true,
          timezone: true,
          isOpen: true,
        },
      }),
    ]);

    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }

    const where: Prisma.DishWhereInput = { restaurantId: restaurant.id };
    if (dto.q && dto.q.trim().length > 0) {
      where.name = { contains: dto.q.trim(), mode: 'insensitive' };
    }
    if (dto.vegType !== undefined) {
      where.vegType = dto.vegType;
    }
    if (dto.jainFriendly !== undefined) {
      where.jainFriendly = dto.jainFriendly;
    }
    if (dto.maxSpiceLevel !== undefined) {
      where.spiceLevel = { lte: dto.maxSpiceLevel };
    }
    if (dto.minRating !== undefined) {
      where.rating = { gte: dto.minRating };
    }
    if (dto.maxPriceInr !== undefined) {
      where.price = { lte: Math.round(dto.maxPriceInr * 100) };
    }
    if (dto.availableOnly === true) {
      where.isAvailable = true;
    }
    // Allergen semantics for menu: exclude EACH dish containing any selected allergen.
    if (excludedAllergens.length > 0) {
      where.allergens = { none: { allergenId: { in: excludedAllergens } } };
    }

    const sortBy: MenuSortField = dto.sortBy ?? 'name';
    const sortOrder = dto.sortOrder ?? 'asc';
    const orderBy: Prisma.DishOrderByWithRelationInput[] = [{ [sortBy]: sortOrder }, { id: 'asc' }];

    const [dishes, total, prepAgg] = await Promise.all([
      this.prisma.dish.findMany({
        where,
        select: {
          id: true,
          name: true,
          vegType: true,
          jainFriendly: true,
          spiceLevel: true,
          price: true,
          prepMinutes: true,
          rating: true,
          isAvailable: true,
          allergens: {
            select: { allergenId: true },
            orderBy: { allergenId: 'asc' },
          },
        },
        orderBy,
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
      }),
      this.prisma.dish.count({ where }),
      this.prisma.dish.aggregate({
        where: { restaurantId: restaurant.id, isAvailable: true },
        _avg: { prepMinutes: true },
      }),
    ]);

    const avgPrep =
      prepAgg._avg.prepMinutes !== null ? Math.round(prepAgg._avg.prepMinutes) : null;
    const availability = evaluateRestaurantAvailability(restaurant, now);
    const restaurantCoords = { lat: Number(restaurant.lat), lng: Number(restaurant.lng) };

    return {
      restaurant: this.toRestaurantSummary(restaurant, availability, avgPrep, customerCoords),
      items: dishes.map((dish) => ({
        id: dish.id,
        name: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        allergens: dish.allergens.map((a) => a.allergenId),
        priceInr: paiseToInr(dish.price),
        pricePaise: dish.price,
        prepMinutes: dish.prepMinutes,
        rating: Number(dish.rating),
        isAvailable: dish.isAvailable,
        // Never mark a dish orderable if the restaurant itself is closed.
        orderable: dish.isAvailable && availability.isOrderable,
        eta: calculateEta(dish.prepMinutes, 'dish_actual', restaurantCoords, customerCoords),
      })),
      meta: buildPaginationMeta(dto.page, dto.limit, total),
      allergenFilterSemantics:
        'Menu filtering excludes every dish containing any of the requested excluded allergens.',
    };
  }
}
