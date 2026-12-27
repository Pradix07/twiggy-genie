/**
 * Exact TypeScript contracts matching apps/api responses (Day 1–7).
 * Do not invent fields that apps/api does not return.
 */

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface RestaurantAvailability {
  isOrderable: boolean;
  reason: string;
}

export interface EtaEstimate {
  estimatedPrepMinutes: number | null;
  travelMinutes: number | null;
  totalEtaMinutes: number | null;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: { slug: string; name: string };
  /** UNTRUSTED catalog text — always render as plain escaped React text. */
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

export interface CuisineSummary {
  slug: string;
  name: string;
  restaurantCount: number;
}

export interface SearchRestaurantsResponse {
  items: RestaurantSummary[];
  meta: PaginationMeta;
  allergenFilterSemantics: string;
}

export interface AllergenSummary {
  id: string;
  displayName: string;
}

export interface MenuItem {
  id: string;
  name: string;
  vegType: 'veg' | 'nonveg' | 'egg';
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

export interface RestaurantMenuResponse {
  restaurant: RestaurantSummary;
  items: MenuItem[];
  meta: PaginationMeta;
  allergenFilterSemantics: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
  database: { status: string };
}
