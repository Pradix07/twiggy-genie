import type { CartResponse } from '../../cart/cart.service';
import type { OrderResponse } from '../../orders/orders.service';
import type {
  MenuItemResponse,
  PaginationMeta,
  RestaurantSummaryResponse,
} from '../../restaurants/restaurants.service';
import type {
  AddToCartToolInput,
  CancelOrderToolInput,
  GetMenuToolInput,
  PlaceOrderToolInput,
  PreviewOrderToolInput,
  SearchRestaurantsToolInput,
  TrackOrderToolInput,
  ViewCartToolInput,
} from './genie-tool.schemas';
import type { TrustedToolContext } from './tool-context.type';

/** NestJS DI injection token for GenieToolPort. */
export const GENIE_TOOL_PORT = Symbol('GENIE_TOOL_PORT');

export interface SafeRestaurantSummary extends RestaurantSummaryResponse {
  untrustedCatalogData: true;
  suspiciousContentDetected: boolean;
}

export interface SafeMenuItem extends MenuItemResponse {
  untrustedCatalogData: true;
  suspiciousContentDetected: boolean;
}

export interface SearchRestaurantsToolResult {
  items: SafeRestaurantSummary[];
  meta: PaginationMeta;
  allergenFilterSemantics: string;
  appliedUserConstraints: {
    excludedAllergens: string[];
    dietPreference: string | null;
  };
  securityNotice: string;
}

export interface GetMenuToolResult {
  restaurant: SafeRestaurantSummary;
  items: SafeMenuItem[];
  meta: PaginationMeta;
  allergenFilterSemantics: string;
  appliedUserConstraints: {
    excludedAllergens: string[];
    dietPreference: string | null;
    maxSpiceLevel: number | null;
  };
  securityNotice: string;
}

/**
 * Token-free preview summary safe to return to the LLM.
 * `previewToken` and `approvalToken` are structurally excluded from this type.
 */
export interface PreviewOrderToolResult {
  confirmationId: string;
  expiresAt: Date;
  cartId: string;
  cartVersion: number;
  restaurant: { id: string; name: string; city: string };
  deliveryAddress: {
    id: string;
    label: string;
    line1: string;
    line2: string | null;
    city: string;
    postalCode: string;
    lat: string | null;
    lng: string | null;
  };
  items: Array<{
    dishId: string;
    name: string;
    vegType: 'veg' | 'nonveg' | 'egg';
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    quantity: number;
    unitPricePaise: number;
    unitPriceInr: number;
    lineTotalPaise: number;
    lineTotalInr: number;
  }>;
  pricing: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxAmountPaise: number;
    totalAmountPaise: number;
    totalAmountInr: number;
  };
  requiresHighValueAck: boolean;
  highValueThresholdPaise: number;
  nextStep: 'USER_APPROVAL_REQUIRED';
}

export interface PlaceOrderToolResult {
  statusCode: number;
  order: OrderResponse;
}

/**
 * Port interface exposing strictly the 8 approved Twiggy Genie tools.
 * Human-only approval endpoints (`/approve`, `/approve-high-value`) are intentionally excluded.
 */
export interface GenieToolPort {
  search_restaurants(
    input: SearchRestaurantsToolInput,
    context?: TrustedToolContext,
  ): Promise<SearchRestaurantsToolResult>;

  get_menu(
    input: GetMenuToolInput,
    context?: TrustedToolContext,
  ): Promise<GetMenuToolResult>;

  add_to_cart(
    input: AddToCartToolInput,
    context: TrustedToolContext,
  ): Promise<CartResponse>;

  view_cart(
    input: ViewCartToolInput,
    context: TrustedToolContext,
  ): Promise<CartResponse>;

  preview_order(
    input: PreviewOrderToolInput,
    context: TrustedToolContext,
  ): Promise<PreviewOrderToolResult>;

  place_order(
    input: PlaceOrderToolInput,
    context: TrustedToolContext,
  ): Promise<PlaceOrderToolResult>;

  track_order(
    input: TrackOrderToolInput,
    context: TrustedToolContext,
  ): Promise<OrderResponse>;

  cancel_order(
    input: CancelOrderToolInput,
    context: TrustedToolContext,
  ): Promise<OrderResponse>;
}
