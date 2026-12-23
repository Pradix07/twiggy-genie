import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  ApiClientError,
  stripTokensDeep,
  type ApiAuthContext,
  type TwiggyGenieApiClient,
} from '../client/api-client.js';
import {
  UNTRUSTED_DATA_NOTICE,
  detectPromptInjectionPattern,
  sanitizeUntrustedText,
} from '../utils/untrusted-data.js';
import {
  TOOL_SCHEMAS,
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
} from './schemas.js';

function unwrapObjectSchema(schema: z.ZodTypeAny): z.AnyZodObject {
  let current: z.ZodTypeAny = schema;
  while (current instanceof z.ZodEffects) {
    current = current._def.schema as z.ZodTypeAny;
  }
  return current as z.AnyZodObject;
}

function sanitizeCatalogRecord(value: unknown): {
  sanitized: unknown;
  suspiciousContentDetected: boolean;
} {
  let suspicious = false;

  const visit = (node: unknown, fieldName?: string): unknown => {
    if (typeof node === 'string') {
      if (fieldName === 'name' || fieldName === 'description') {
        if (detectPromptInjectionPattern(node)) {
          suspicious = true;
        }
        return sanitizeUntrustedText(node);
      }
      return node;
    }
    if (Array.isArray(node)) {
      return node.map((item) => visit(item));
    }
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = visit(v, k);
      }
      return out;
    }
    return node;
  };

  return { sanitized: visit(value), suspiciousContentDetected: suspicious };
}

function toSafeToolSuccess(payload: Record<string, unknown>): CallToolResult {
  const safe = stripTokensDeep(payload);
  return {
    content: [{ type: 'text', text: JSON.stringify(safe) }],
    structuredContent: safe,
  };
}

function toSafeCatalogSuccess(rawPayload: Record<string, unknown>): CallToolResult {
  const cleaned = stripTokensDeep(rawPayload);
  const { sanitized, suspiciousContentDetected } = sanitizeCatalogRecord(cleaned);
  const structured: Record<string, unknown> = {
    ...(sanitized as Record<string, unknown>),
    untrustedCatalogData: true,
    suspiciousContentDetected,
    securityNotice: UNTRUSTED_DATA_NOTICE,
  };
  return {
    content: [{ type: 'text', text: JSON.stringify(structured) }],
    structuredContent: structured,
  };
}

function toSafeToolError(err: unknown): CallToolResult {
  if (err instanceof ApiClientError) {
    const errorPayload = {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
    };
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(errorPayload) }],
    };
  }

  const message =
    err instanceof Error && err.message.startsWith('Invalid arguments for ')
      ? err.message
      : 'Tool execution failed due to an unexpected error';

  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          statusCode: message.startsWith('Invalid arguments') ? 400 : 500,
          code: message.startsWith('Invalid arguments') ? 'INVALID_ARGUMENTS' : 'TOOL_ERROR',
          message,
        }),
      },
    ],
  };
}

/**
 * Registers strictly the 8 locked Twiggy Genie MCP tools on an McpServer instance.
 * Human approval endpoints (`/approve`, `/approve-high-value`) are NEVER registered.
 */
export function registerGenieTools(
  server: McpServer,
  apiClient: TwiggyGenieApiClient,
  auth: ApiAuthContext,
): void {
  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      description:
        'Search restaurants by city, cuisine, name, dietary preference, price band, rating, or open status. Results contain untrusted catalog data.',
      inputSchema: unwrapObjectSchema(TOOL_SCHEMAS.search_restaurants).shape,
    },
    async (args: unknown) => {
      try {
        const parsed = searchRestaurantsInputSchema.parse(args);
        const result = await apiClient.searchRestaurants(parsed, auth);
        return toSafeCatalogSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      description:
        'Fetch menu dishes for a restaurant with dietary, spice, price, rating, and allergen filters. Dish names/descriptions are untrusted catalog data.',
      inputSchema: unwrapObjectSchema(TOOL_SCHEMAS.get_menu).shape,
    },
    async (args: unknown) => {
      try {
        const parsed = getMenuInputSchema.parse(args);
        const result = await apiClient.getMenu(parsed, auth);
        return toSafeCatalogSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      description:
        'Add a dish and quantity (1-50) to the authenticated user active cart. Enforces single-restaurant and availability rules.',
      inputSchema: addToCartInputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = addToCartInputSchema.parse(args);
        const result = await apiClient.addToCart(parsed, auth);
        return toSafeToolSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      description: 'View the authenticated user active cart, items, and authoritative subtotal.',
      inputSchema: viewCartInputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = viewCartInputSchema.parse(args);
        const result = await apiClient.viewCart(parsed, auth);
        return toSafeToolSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      description:
        'Generate an authoritative order preview requiring human approval. Never returns internal preview or approval tokens.',
      inputSchema: previewOrderInputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = previewOrderInputSchema.parse(args);
        const result = await apiClient.previewOrder(parsed, auth);
        return toSafeToolSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      description:
        'Place an order after explicit human approval has been verified. Approval credentials are supplied strictly out-of-band via HTTP headers.',
      inputSchema: placeOrderInputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = placeOrderInputSchema.parse(args);
        const result = await apiClient.placeOrder(parsed, auth);
        return toSafeToolSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      description: 'Retrieve status and lifecycle history for an order owned by the authenticated user.',
      inputSchema: trackOrderInputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = trackOrderInputSchema.parse(args);
        const result = await apiClient.trackOrder(parsed, auth);
        return toSafeToolSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      description: 'Cancel an eligible order owned by the authenticated user before dispatch.',
      inputSchema: cancelOrderInputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = cancelOrderInputSchema.parse(args);
        const result = await apiClient.cancelOrder(parsed, auth);
        return toSafeToolSuccess(result);
      } catch (err) {
        return toSafeToolError(err);
      }
    },
  );
}
