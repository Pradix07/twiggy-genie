import { createHash } from 'node:crypto';

export interface SnapshotItemInput {
  dishId: string;
  quantity: number;
  unitPricePaise: number;
}

export interface SnapshotAddressInput {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string;
  postalCode: string;
  lat: string | null;
  lng: string | null;
}

export interface OrderSnapshotInput {
  userId: string;
  cartId: string;
  cartVersion: number;
  restaurantId: string;
  address: SnapshotAddressInput;
  items: SnapshotItemInput[];
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxAmountPaise: number;
  totalAmountPaise: number;
}

/**
 * Computes a deterministic SHA-256 hash over the canonical order preview snapshot.
 * Any change to items, quantities, authoritative prices, restaurant, delivery
 * address fields, fees, taxes, or total changes the hash.
 */
export function computeOrderSnapshotHash(input: OrderSnapshotInput): string {
  const sortedItems = [...input.items]
    .map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
    }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId));

  const canonical = {
    userId: input.userId,
    cartId: input.cartId,
    cartVersion: input.cartVersion,
    restaurantId: input.restaurantId,
    address: {
      id: input.address.id,
      label: input.address.label,
      line1: input.address.line1,
      line2: input.address.line2,
      city: input.address.city,
      postalCode: input.address.postalCode,
      lat: input.address.lat,
      lng: input.address.lng,
    },
    items: sortedItems,
    subtotalPaise: input.subtotalPaise,
    deliveryFeePaise: input.deliveryFeePaise,
    taxAmountPaise: input.taxAmountPaise,
    totalAmountPaise: input.totalAmountPaise,
  };

  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

export function computeRequestHash(payload: Record<string, unknown>): string {
  const sortedKeys = Object.keys(payload).sort();
  const canonical: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    canonical[k] = payload[k];
  }
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}
