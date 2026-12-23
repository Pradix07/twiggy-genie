import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { VegType } from '@prisma/client';
import { AddressesService } from '../../addresses/addresses.service';
import { CartService, type CartResponse } from '../../cart/cart.service';
import { OrdersService, type OrderResponse } from '../../orders/orders.service';
import { GetMenuDto } from '../../restaurants/dto/get-menu.dto';
import { SearchRestaurantsDto } from '../../restaurants/dto/search-restaurants.dto';
import {
  RestaurantsService,
  type MenuItemResponse,
  type RestaurantSummaryResponse,
} from '../../restaurants/restaurants.service';
import { UsersService } from '../../users/users.service';
import type {
  GenieToolPort,
  GetMenuToolResult,
  PlaceOrderToolResult,
  PreviewOrderToolResult,
  SafeMenuItem,
  SafeRestaurantSummary,
  SearchRestaurantsToolResult,
} from './genie-tool.port';
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  parseToolInput,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
  type AddToCartToolInput,
  type CancelOrderToolInput,
  type GetMenuToolInput,
  type PlaceOrderToolInput,
  type PreviewOrderToolInput,
  type SearchRestaurantsToolInput,
  type TrackOrderToolInput,
  type ViewCartToolInput,
} from './genie-tool.schemas';
import { requireTrustedUser, type TrustedToolContext } from './tool-context.type';
import {
  UNTRUSTED_DATA_NOTICE,
  detectPromptInjectionPattern,
  sanitizeUntrustedText,
} from './untrusted-data.util';

const MIN_APPROVAL_TOKEN_LENGTH = 16;
const MAX_APPROVAL_TOKEN_LENGTH = 128;

function mergeAllergens(profileAllergens: string[], requestedAllergens?: string[]): string[] {
  const merged = new Set<string>();
  for (const a of profileAllergens) {
    const normalized = a.trim().toLowerCase();
    if (normalized) merged.add(normalized);
  }
  if (requestedAllergens) {
    for (const a of requestedAllergens) {
      const normalized = a.trim().toLowerCase();
      if (normalized) merged.add(normalized);
    }
  }
  return [...merged].sort();
}

function enforceDietPreference(
  dietPreference: string,
  requestedVegType?: VegType,
  requestedJainFriendly?: boolean,
): { vegType?: VegType; jainFriendly?: boolean } {
  if (dietPreference === 'VEG') {
    if (requestedVegType === 'nonveg' || requestedVegType === 'egg') {
      throw new BadRequestException(
        'Requested dietary filter conflicts with your saved VEG diet preference',
      );
    }
    return { vegType: 'veg', jainFriendly: requestedJainFriendly };
  }

  if (dietPreference === 'JAIN') {
    if (requestedVegType === 'nonveg' || requestedVegType === 'egg') {
      throw new BadRequestException(
        'Requested dietary filter conflicts with your saved JAIN diet preference',
      );
    }
    if (requestedJainFriendly === false) {
      throw new BadRequestException(
        'Requested jainFriendly=false conflicts with your saved JAIN diet preference',
      );
    }
    return { vegType: 'veg', jainFriendly: true };
  }

  if (dietPreference === 'EGG' && requestedVegType === 'nonveg') {
    throw new BadRequestException(
      'Requested dietary filter conflicts with your saved EGG diet preference',
    );
  }

  return { vegType: requestedVegType, jainFriendly: requestedJainFriendly };
}

function sanitizeRestaurantSummary(row: RestaurantSummaryResponse): SafeRestaurantSummary {
  const name = sanitizeUntrustedText(row.name);
  const description = sanitizeUntrustedText(row.description);
  const cuisineName = sanitizeUntrustedText(row.cuisine.name);
  const suspiciousContentDetected =
    detectPromptInjectionPattern(row.name) ||
    detectPromptInjectionPattern(row.description) ||
    detectPromptInjectionPattern(row.cuisine.name);

  return {
    ...row,
    name,
    description,
    cuisine: {
      slug: row.cuisine.slug,
      name: cuisineName,
    },
    untrustedCatalogData: true,
    suspiciousContentDetected,
  };
}

function sanitizeMenuItem(item: MenuItemResponse): SafeMenuItem {
  const name = sanitizeUntrustedText(item.name);
  const suspiciousContentDetected = detectPromptInjectionPattern(item.name);
  return {
    ...item,
    name,
    untrustedCatalogData: true,
    suspiciousContentDetected,
  };
}

/**
 * Local in-process adapter implementing GenieToolPort directly over existing
 * NestJS services without duplicating business logic or bypassing security checks.
 */
@Injectable()
export class LocalServicesToolAdapter implements GenieToolPort {
  constructor(
    @Inject(RestaurantsService) private readonly restaurantsService: RestaurantsService,
    @Inject(CartService) private readonly cartService: CartService,
    @Inject(OrdersService) private readonly ordersService: OrdersService,
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(AddressesService) private readonly addressesService: AddressesService,
  ) {}

  async search_restaurants(
    rawInput: SearchRestaurantsToolInput,
    context?: TrustedToolContext,
  ): Promise<SearchRestaurantsToolResult> {
    const input = parseToolInput(searchRestaurantsInputSchema, rawInput, 'search_restaurants');

    let excludedAllergens = mergeAllergens([], input.excludeAllergens);
    let dietPreference: string | null = null;
    let vegType: VegType | undefined = input.vegType;
    let jainFriendly: boolean | undefined = input.jainFriendly;

    if (context?.user) {
      const profile = await this.usersService.getProfile(context.user.id);
      dietPreference = profile.dietPreference;
      excludedAllergens = mergeAllergens(profile.excludedAllergens, input.excludeAllergens);
      const enforced = enforceDietPreference(
        profile.dietPreference,
        input.vegType,
        input.jainFriendly,
      );
      vegType = enforced.vegType;
      jainFriendly = enforced.jainFriendly;
    }

    const dto = Object.assign(new SearchRestaurantsDto(), {
      q: input.q,
      city: input.city,
      cuisine: input.cuisine,
      vegType,
      jainFriendly,
      priceBand: input.priceBand,
      minRating: input.minRating,
      openOnly: input.openOnly,
      excludeAllergens: excludedAllergens.length > 0 ? excludedAllergens.join(',') : undefined,
      addressId: input.addressId,
      lat: input.lat,
      lng: input.lng,
      sortBy: input.sortBy,
      sortOrder: input.sortOrder,
      page: input.page,
      limit: input.limit,
    });

    const result = await this.restaurantsService.searchRestaurants(dto, context?.user);

    return {
      items: result.items.map(sanitizeRestaurantSummary),
      meta: result.meta,
      allergenFilterSemantics: result.allergenFilterSemantics,
      appliedUserConstraints: {
        excludedAllergens,
        dietPreference,
      },
      securityNotice: UNTRUSTED_DATA_NOTICE,
    };
  }

  async get_menu(
    rawInput: GetMenuToolInput,
    context?: TrustedToolContext,
  ): Promise<GetMenuToolResult> {
    const input = parseToolInput(getMenuInputSchema, rawInput, 'get_menu');

    let excludedAllergens = mergeAllergens([], input.excludeAllergens);
    let dietPreference: string | null = null;
    let vegType: VegType | undefined = input.vegType;
    let jainFriendly: boolean | undefined = input.jainFriendly;
    let maxSpiceLevel: number | undefined = input.maxSpiceLevel;

    if (context?.user) {
      const profile = await this.usersService.getProfile(context.user.id);
      dietPreference = profile.dietPreference;
      excludedAllergens = mergeAllergens(profile.excludedAllergens, input.excludeAllergens);
      const enforced = enforceDietPreference(
        profile.dietPreference,
        input.vegType,
        input.jainFriendly,
      );
      vegType = enforced.vegType;
      jainFriendly = enforced.jainFriendly;

      if (profile.maxSpiceLevel !== null) {
        maxSpiceLevel =
          input.maxSpiceLevel !== undefined
            ? Math.min(profile.maxSpiceLevel, input.maxSpiceLevel)
            : profile.maxSpiceLevel;
      }
    }

    const dto = Object.assign(new GetMenuDto(), {
      q: input.q,
      vegType,
      jainFriendly,
      maxSpiceLevel,
      minRating: input.minRating,
      maxPriceInr: input.maxPriceInr,
      availableOnly: input.availableOnly,
      excludeAllergens: excludedAllergens.length > 0 ? excludedAllergens.join(',') : undefined,
      addressId: input.addressId,
      lat: input.lat,
      lng: input.lng,
      sortBy: input.sortBy,
      sortOrder: input.sortOrder,
      page: input.page,
      limit: input.limit,
    });

    const result = await this.restaurantsService.getMenu(
      input.restaurantId,
      dto,
      context?.user,
    );

    return {
      restaurant: sanitizeRestaurantSummary(result.restaurant),
      items: result.items.map(sanitizeMenuItem),
      meta: result.meta,
      allergenFilterSemantics: result.allergenFilterSemantics,
      appliedUserConstraints: {
        excludedAllergens,
        dietPreference,
        maxSpiceLevel: maxSpiceLevel ?? null,
      },
      securityNotice: UNTRUSTED_DATA_NOTICE,
    };
  }

  async add_to_cart(
    rawInput: AddToCartToolInput,
    context: TrustedToolContext,
  ): Promise<CartResponse> {
    const user = requireTrustedUser(context);
    const input = parseToolInput(addToCartInputSchema, rawInput, 'add_to_cart');
    return this.cartService.addItem(user.id, {
      dishId: input.dishId,
      quantity: input.quantity,
    });
  }

  async view_cart(
    rawInput: ViewCartToolInput,
    context: TrustedToolContext,
  ): Promise<CartResponse> {
    const user = requireTrustedUser(context);
    parseToolInput(viewCartInputSchema, rawInput, 'view_cart');
    return this.cartService.getCart(user.id);
  }

  async preview_order(
    rawInput: PreviewOrderToolInput,
    context: TrustedToolContext,
  ): Promise<PreviewOrderToolResult> {
    const user = requireTrustedUser(context);
    const input = parseToolInput(previewOrderInputSchema, rawInput, 'preview_order');

    let addressId = input.addressId;
    if (!addressId) {
      const addresses = await this.addressesService.list(user.id);
      const defaultAddress = addresses.find((a) => a.isDefault);
      if (!defaultAddress) {
        throw new BadRequestException(
          'No default delivery address found. Please select or add a delivery address.',
        );
      }
      addressId = defaultAddress.id;
    }

    const preview = await this.ordersService.previewOrder(user.id, { addressId });

    // Forward previewToken ONLY to the trusted host side-channel if supplied.
    // It is NEVER included in the tool return value visible to the LLM.
    if (context.onPreviewTokenIssued) {
      context.onPreviewTokenIssued({
        confirmationId: preview.confirmationId,
        previewToken: preview.previewToken,
        expiresAt: preview.expiresAt,
        requiresHighValueAck: preview.requiresHighValueAck,
        totalAmountPaise: preview.pricing.totalAmountPaise,
      });
    }

    return {
      confirmationId: preview.confirmationId,
      expiresAt: preview.expiresAt,
      cartId: preview.cartId,
      cartVersion: preview.cartVersion,
      restaurant: {
        ...preview.restaurant,
        name: sanitizeUntrustedText(preview.restaurant.name),
      },
      deliveryAddress: preview.deliveryAddress,
      items: preview.items.map((item) => ({
        ...item,
        name: sanitizeUntrustedText(item.name),
      })),
      pricing: preview.pricing,
      requiresHighValueAck: preview.requiresHighValueAck,
      highValueThresholdPaise: preview.highValueThresholdPaise,
      nextStep: 'USER_APPROVAL_REQUIRED',
    };
  }

  async place_order(
    rawInput: PlaceOrderToolInput,
    context: TrustedToolContext,
  ): Promise<PlaceOrderToolResult> {
    const user = requireTrustedUser(context);
    const input = parseToolInput(placeOrderInputSchema, rawInput, 'place_order');

    // approvalToken MUST come exclusively from trusted runtime context (issued by
    // the human-only HTTP approval endpoint), never from LLM tool arguments.
    const approvalToken =
      typeof context.approvalToken === 'string' ? context.approvalToken.trim() : '';
    if (
      approvalToken.length < MIN_APPROVAL_TOKEN_LENGTH ||
      approvalToken.length > MAX_APPROVAL_TOKEN_LENGTH
    ) {
      throw new UnauthorizedException(
        'Explicit human approval token is required in trusted runtime context before placing an order',
      );
    }

    const idempotencyKey = input.idempotencyKey ?? context.idempotencyKey;
    const placed = await this.ordersService.placeOrder(
      user.id,
      {
        confirmationId: input.confirmationId,
        approvalToken,
      },
      idempotencyKey,
    );

    return {
      statusCode: placed.statusCode,
      order: placed.body,
    };
  }

  async track_order(
    rawInput: TrackOrderToolInput,
    context: TrustedToolContext,
  ): Promise<OrderResponse> {
    const user = requireTrustedUser(context);
    const input = parseToolInput(trackOrderInputSchema, rawInput, 'track_order');
    return this.ordersService.getOrderById(user.id, input.orderId);
  }

  async cancel_order(
    rawInput: CancelOrderToolInput,
    context: TrustedToolContext,
  ): Promise<OrderResponse> {
    const user = requireTrustedUser(context);
    const input = parseToolInput(cancelOrderInputSchema, rawInput, 'cancel_order');
    return this.ordersService.cancelOrder(user.id, input.orderId, {
      reason: input.reason,
    });
  }
}
