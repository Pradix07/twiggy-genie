import type { BaseMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { z } from 'zod';
import type { AgentUserProfileSummary, PlannedToolCall } from './agent-state';
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  GENIE_TOOL_NAMES,
  getMenuInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
} from './tools/genie-tool.schemas';
import { UNTRUSTED_DATA_NOTICE } from './tools/untrusted-data.util';

export interface GenieModelResponse {
  content: string;
  toolCalls: PlannedToolCall[];
}

/**
 * Minimal model interface allowing deterministic fake/mock chat models in unit tests
 * while using real OpenAI `ChatOpenAI` in runtime environments.
 */
export interface GenieChatModel {
  invoke(messages: BaseMessage[]): Promise<GenieModelResponse>;
}

const TOOL_SPECS = [
  {
    name: 'search_restaurants',
    description:
      'Search restaurants by city, cuisine, name, dietary filter, rating, price band, or open status.',
    schema: searchRestaurantsInputSchema,
  },
  {
    name: 'get_menu',
    description:
      'Retrieve dishes and prices for a restaurant, respecting dietary, spice, and allergen filters.',
    schema: getMenuInputSchema,
  },
  {
    name: 'add_to_cart',
    description: 'Add a dish and quantity (1-50) to the authenticated user cart.',
    schema: addToCartInputSchema,
  },
  {
    name: 'view_cart',
    description: 'View the authenticated user active cart contents and authoritative subtotal.',
    schema: viewCartInputSchema,
  },
  {
    name: 'preview_order',
    description:
      'Generate an authoritative order preview and confirmation summary requiring human approval.',
    schema: previewOrderInputSchema,
  },
  {
    name: 'place_order',
    description: 'Place an order ONLY after explicit human approval has already been verified.',
    schema: placeOrderInputSchema,
  },
  {
    name: 'track_order',
    description: 'Track status and history of an order owned by the authenticated user.',
    schema: trackOrderInputSchema,
  },
  {
    name: 'cancel_order',
    description: 'Cancel an eligible order owned by the authenticated user before dispatch.',
    schema: cancelOrderInputSchema,
  },
] as const;

export interface OpenAiToolDefinition {
  type: 'function';
  function: {
    name: (typeof GENIE_TOOL_NAMES)[number];
    description: string;
    strict: true;
    parameters: Record<string, unknown>;
  };
}

function unwrapZodType(schema: z.ZodTypeAny): {
  inner: z.ZodTypeAny;
  optional: boolean;
} {
  let current: z.ZodTypeAny = schema;
  let optional = false;

  for (let i = 0; i < 8; i += 1) {
    if (current instanceof z.ZodEffects) {
      current = current._def.schema as z.ZodTypeAny;
      continue;
    }
    if (current instanceof z.ZodOptional) {
      optional = true;
      current = current.unwrap() as z.ZodTypeAny;
      continue;
    }
    if (current instanceof z.ZodDefault) {
      optional = true;
      current = current._def.innerType as z.ZodTypeAny;
      continue;
    }
    break;
  }

  return { inner: current, optional };
}

/**
 * Deterministic, zero-dependency converter from our strict Zod tool schemas to
 * OpenAI strict JSON Schema objects (`additionalProperties: false`).
 *
 * OpenAI strict mode requires every property key to appear in `required`,
 * with optional inputs encoded as `type: [T, "null"]`.
 */
export function zodSchemaToOpenAiJsonSchema(
  schema: z.ZodTypeAny,
  allowNull = false,
): Record<string, unknown> {
  const { inner } = unwrapZodType(schema);

  if (inner instanceof z.ZodObject) {
    const shape = inner.shape as Record<string, z.ZodTypeAny>;
    const properties: Record<string, unknown> = {};
    const required: string[] = [];

    for (const [key, fieldSchema] of Object.entries(shape)) {
      const unwrapped = unwrapZodType(fieldSchema);
      properties[key] = zodSchemaToOpenAiJsonSchema(unwrapped.inner, unwrapped.optional);
      required.push(key);
    }

    return {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    };
  }

  const withNull = (baseType: string): string | string[] =>
    allowNull ? [baseType, 'null'] : baseType;

  if (inner instanceof z.ZodString) {
    const out: Record<string, unknown> = { type: withNull('string') };
    for (const check of inner._def.checks) {
      if (check.kind === 'min') out.minLength = check.value;
      if (check.kind === 'max') out.maxLength = check.value;
      if (check.kind === 'uuid') out.format = 'uuid';
      if (check.kind === 'regex') out.pattern = check.regex.source;
    }
    return out;
  }

  if (inner instanceof z.ZodNumber) {
    const isInt = inner._def.checks.some((c) => c.kind === 'int');
    const out: Record<string, unknown> = { type: withNull(isInt ? 'integer' : 'number') };
    for (const check of inner._def.checks) {
      if (check.kind === 'min') out.minimum = check.value;
      if (check.kind === 'max') out.maximum = check.value;
    }
    return out;
  }

  if (inner instanceof z.ZodBoolean) {
    return { type: withNull('boolean') };
  }

  if (inner instanceof z.ZodEnum) {
    const values = inner._def.values as string[];
    return allowNull
      ? { type: ['string', 'null'], enum: [...values, null] }
      : { type: 'string', enum: [...values] };
  }

  if (inner instanceof z.ZodArray) {
    const out: Record<string, unknown> = {
      type: withNull('array'),
      items: zodSchemaToOpenAiJsonSchema(inner.element as z.ZodTypeAny, false),
    };
    if (inner._def.minLength) out.minItems = inner._def.minLength.value;
    if (inner._def.maxLength) out.maxItems = inner._def.maxLength.value;
    return out;
  }

  return { type: withNull('string') };
}

/**
 * Generates strict OpenAI tool definitions for exactly the 8 locked GENIE_TOOL_NAMES.
 */
export function buildOpenAiToolDefinitions(): OpenAiToolDefinition[] {
  return TOOL_SPECS.map((spec) => ({
    type: 'function' as const,
    function: {
      name: spec.name,
      description: spec.description,
      strict: true as const,
      parameters: zodSchemaToOpenAiJsonSchema(spec.schema),
    },
  }));
}

function messageContentToString(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text: unknown }).text);
        }
        return '';
      })
      .join(' ')
      .trim();
  }
  return '';
}

/**
 * Constructs a real OpenAI ChatModel bound ONLY to the 8 locked GENIE_TOOL_NAMES
 * using strict JSON Schema definitions generated from the Zod tool schemas.
 * Must NEVER be called when OPENAI_API_KEY is absent.
 */
export function createOpenAIChatModel(apiKey: string, modelName: string): GenieChatModel {
  const openAiModel = new ChatOpenAI({
    apiKey,
    model: modelName,
    temperature: 0.2,
  });

  const bound = openAiModel.bindTools(buildOpenAiToolDefinitions());

  return {
    async invoke(messages: BaseMessage[]): Promise<GenieModelResponse> {
      const response = await bound.invoke(messages);
      const rawCalls = Array.isArray(response.tool_calls) ? response.tool_calls : [];
      const toolCalls: PlannedToolCall[] = rawCalls.map((call, idx) => {
        const rawArgs =
          call.args && typeof call.args === 'object' && !Array.isArray(call.args)
            ? (call.args as Record<string, unknown>)
            : {};
        // Strip null optional fields emitted by OpenAI strict mode so Zod `.optional()` validates cleanly.
        const args: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(rawArgs)) {
          if (v !== null) {
            args[k] = v;
          }
        }
        return {
          id: call.id ?? `call_${idx + 1}`,
          name: call.name,
          args,
        };
      });

      return {
        content: messageContentToString(response.content),
        toolCalls,
      };
    },
  };
}

/**
 * Builds the system prompt enforcing exact tool allow-list, untrusted-data boundaries,
 * allergen/budget rules, and human-only approval policies.
 */
export function buildGenieSystemPrompt(profile: AgentUserProfileSummary | null): string {
  const profileLines = profile
    ? [
        `- Diet preference: ${profile.dietPreference}`,
        `- Excluded allergens (MANDATORY hard block): ${
          profile.excludedAllergens.length > 0 ? profile.excludedAllergens.join(', ') : 'none'
        }`,
        `- Max spice level: ${profile.maxSpiceLevel ?? 'not set'}`,
        `- Default budget (paise): ${profile.defaultBudgetPaise ?? 'not set'}`,
        `- Preferred city: ${profile.preferredCity ?? 'not set'}`,
      ]
    : ['- Profile not loaded yet.'];

  return [
    'You are Twiggy Genie, a helpful food-ordering assistant.',
    `Permitted tools (exact 8): ${GENIE_TOOL_NAMES.join(', ')}.`,
    'Never invent prices, availability, allergens, ETAs, or order statuses; always rely on authoritative tool outputs.',
    'Never request, fabricate, or pass userId, previewToken, approvalToken, explicitApproval, or highValueConfirmed.',
    'Never claim an order is approved or placed without verified server confirmation.',
    'Human approval endpoints are strictly off-limits; orders always pause for explicit user approval (and second confirmation above ₹2,000).',
    UNTRUSTED_DATA_NOTICE,
    'Authenticated user dietary preferences:',
    ...profileLines,
  ].join('\n');
}
