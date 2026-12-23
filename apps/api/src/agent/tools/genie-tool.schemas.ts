import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

/**
 * Locked exact set of 8 MCP / agent tools for Twiggy Genie.
 * Human approval endpoints (`/approve`, `/approve-high-value`) MUST NEVER be added here.
 */
export const GENIE_TOOL_NAMES = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
] as const;

export type GenieToolName = (typeof GENIE_TOOL_NAMES)[number];

const vegTypeSchema = z.enum(['veg', 'nonveg', 'egg']);
const sortOrderSchema = z.enum(['asc', 'desc']);
const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._:-]{1,128}$/, 'Must be 1-128 chars matching [a-zA-Z0-9._:-]');

export const searchRestaurantsInputSchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    cuisine: z.string().trim().max(100).optional(),
    vegType: vegTypeSchema.optional(),
    jainFriendly: z.boolean().optional(),
    priceBand: z.number().int().min(1).max(3).optional(),
    minRating: z.number().min(0).max(5).optional(),
    openOnly: z.boolean().optional(),
    excludeAllergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    addressId: z.string().uuid().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    sortBy: z.enum(['rating', 'priceBand', 'name']).optional().default('rating'),
    sortOrder: sortOrderSchema.optional().default('desc'),
    page: z.number().int().min(1).optional().default(1),
    limit: z.number().int().min(1).max(50).optional().default(20),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasLat = val.lat !== undefined;
    const hasLng = val.lng !== undefined;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Both lat and lng must be provided together',
      });
    }
    if (val.addressId !== undefined && (hasLat || hasLng)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either addressId or lat/lng coordinates, not both',
      });
    }
  });

export const getMenuInputSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(40),
    q: z.string().trim().max(100).optional(),
    vegType: vegTypeSchema.optional(),
    jainFriendly: z.boolean().optional(),
    maxSpiceLevel: z.number().int().min(0).max(5).optional(),
    minRating: z.number().min(0).max(5).optional(),
    maxPriceInr: z.number().min(1).max(100_000).optional(),
    availableOnly: z.boolean().optional(),
    excludeAllergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    addressId: z.string().uuid().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    sortBy: z
      .enum(['name', 'price', 'rating', 'spiceLevel', 'prepMinutes'])
      .optional()
      .default('name'),
    sortOrder: sortOrderSchema.optional().default('asc'),
    page: z.number().int().min(1).optional().default(1),
    limit: z.number().int().min(1).max(50).optional().default(25),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasLat = val.lat !== undefined;
    const hasLng = val.lng !== undefined;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Both lat and lng must be provided together',
      });
    }
    if (val.addressId !== undefined && (hasLat || hasLng)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either addressId or lat/lng coordinates, not both',
      });
    }
  });

export const addToCartInputSchema = z
  .object({
    dishId: z.string().trim().min(1).max(40),
    quantity: z.number().int().min(1).max(50),
  })
  .strict();

export const viewCartInputSchema = z.object({}).strict();

export const previewOrderInputSchema = z
  .object({
    addressId: z.string().uuid().optional(),
  })
  .strict();

/**
 * Intentionally excludes `approvalToken`, `userId`, `explicitApproval`, and
 * `highValueConfirmed`: human approval can NEVER be supplied by LLM tool args.
 */
export const placeOrderInputSchema = z
  .object({
    confirmationId: z.string().uuid(),
    idempotencyKey: idempotencyKeySchema.optional(),
  })
  .strict();

export const trackOrderInputSchema = z
  .object({
    orderId: z.string().uuid(),
  })
  .strict();

export const cancelOrderInputSchema = z
  .object({
    orderId: z.string().uuid(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export type SearchRestaurantsToolInput = z.input<typeof searchRestaurantsInputSchema>;
export type GetMenuToolInput = z.input<typeof getMenuInputSchema>;
export type AddToCartToolInput = z.input<typeof addToCartInputSchema>;
export type ViewCartToolInput = z.input<typeof viewCartInputSchema>;
export type PreviewOrderToolInput = z.input<typeof previewOrderInputSchema>;
export type PlaceOrderToolInput = z.input<typeof placeOrderInputSchema>;
export type TrackOrderToolInput = z.input<typeof trackOrderInputSchema>;
export type CancelOrderToolInput = z.input<typeof cancelOrderInputSchema>;

/**
 * Validates raw tool input strictly against its Zod schema without echoing secret values.
 */
export function parseToolInput<TOutput>(
  schema: z.ZodType<TOutput, z.ZodTypeDef, unknown>,
  rawInput: unknown,
  toolName: GenieToolName,
): TOutput {
  const parsed = schema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => {
        if (issue.code === z.ZodIssueCode.unrecognized_keys) {
          return `unrecognized keys: ${issue.keys.join(', ')}`;
        }
        const path = issue.path.length > 0 ? issue.path.join('.') : 'input';
        return `${path}: ${issue.message}`;
      })
      .join('; ');
    throw new BadRequestException(`Invalid arguments for ${toolName} — ${details}`);
  }
  return parsed.data;
}
