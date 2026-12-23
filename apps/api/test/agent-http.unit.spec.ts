import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOpenAiToolDefinitions } from '../src/agent/agent-chat-model.factory';
import { AgentController } from '../src/agent/agent.controller';
import {
  ConversationStoreService,
  redactMessageContent,
} from '../src/agent/conversation-store.service';
import { GenieGraphService } from '../src/agent/genie-graph.service';
import { GENIE_TOOL_NAMES } from '../src/agent/tools/genie-tool.schemas';
import { MemorySaver } from '@langchain/langgraph';
import type { AuthenticatedUser } from '../src/auth/types/authenticated-user.type';

const USER_A: AuthenticatedUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'alice@example.com',
  role: 'USER',
  sessionId: 'sess-alice',
};

const USER_B_ID = '22222222-2222-4222-8222-222222222222';
const CONF_ID = '44444444-4444-4444-8444-444444444444';
const ORDER_ID = '55555555-5555-4555-8555-555555555555';
const PREVIEW_TOKEN = 'prev_secret_http_only_123456789';
const APPROVAL_TOKEN = 'aprv_secret_server_issued_123456';

describe('OpenAI Strict Tool Definitions (Milestone 3 Follow-up A)', () => {
  it('generates strict OpenAI JSON Schemas for exactly the 8 locked tools', () => {
    const defs = buildOpenAiToolDefinitions();
    expect(defs).toHaveLength(8);
    expect(defs.map((d) => d.function.name)).toEqual([...GENIE_TOOL_NAMES]);

    for (const def of defs) {
      expect(def.type).toBe('function');
      expect(def.function.strict).toBe(true);
      const params = def.function.parameters as {
        type: string;
        additionalProperties: boolean;
        properties: Record<string, unknown>;
        required: string[];
      };
      expect(params.type).toBe('object');
      expect(params.additionalProperties).toBe(false);
      expect(params.required).toEqual(Object.keys(params.properties));

      // Forbidden/human-only fields must never appear in OpenAI tool schemas.
      expect(params.properties).not.toHaveProperty('userId');
      expect(params.properties).not.toHaveProperty('approvalToken');
      expect(params.properties).not.toHaveProperty('previewToken');
      expect(params.properties).not.toHaveProperty('explicitApproval');
      expect(params.properties).not.toHaveProperty('highValueConfirmed');
    }
  });
});

describe('ConversationStoreService secret redaction & 404 isolation', () => {
  it('redacts tokens, bearer headers, and API keys from persisted message content', () => {
    const raw =
      '{"previewToken":"prev_abc","approvalToken":"aprv_xyz"} Authorization: Bearer secret123 key sk-proj-abcdefghijklmno';
    const clean = redactMessageContent(raw);
    expect(clean).not.toContain('prev_abc');
    expect(clean).not.toContain('aprv_xyz');
    expect(clean).not.toContain('secret123');
    expect(clean).not.toContain('sk-proj-abcdefghijklmno');
    expect(clean).toContain('[REDACTED]');
  });

  it('returns 404 NotFoundException for cross-user thread access', async () => {
    const prisma = {
      conversation: {
        findFirst: vi.fn().mockResolvedValue(null),
        findUnique: vi.fn().mockResolvedValue({
          id: 'conv-b',
          threadId: 'thread-b',
          userId: USER_B_ID,
        }),
      },
      message: {
        findMany: vi.fn(),
        count: vi.fn(),
      },
    };
    const store = new ConversationStoreService(prisma as never);

    await expect(store.getOwnedThread(USER_A.id, 'thread-b')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(store.listMessages(USER_A.id, 'thread-b')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(store.assertAndGetConversation(USER_A.id, 'thread-b')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('AgentModule HTTP API orchestration (Day 6 Milestone 4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function createServiceHarness() {
    const checkpointer = new MemorySaver();
    const configService = {
      get: vi.fn((key: string) => {
        if (key === 'AGENT_MAX_STEPS') return 6;
        if (key === 'OPENAI_MODEL') return 'gpt-4o-mini';
        return undefined;
      }),
    };
    const toolPort = {
      search_restaurants: vi.fn(),
      get_menu: vi.fn(),
      add_to_cart: vi.fn(),
      view_cart: vi.fn(),
      preview_order: vi.fn(),
      place_order: vi.fn(),
      track_order: vi.fn(),
      cancel_order: vi.fn(),
    };
    const usersService = {
      getProfile: vi.fn(async () => ({
        userId: USER_A.id,
        displayName: 'Alice',
        preferredCity: 'Bengaluru',
        dietPreference: 'VEG',
        maxSpiceLevel: 2,
        defaultBudgetPaise: 150000,
        excludedAllergens: ['peanut'],
        updatedAt: new Date(),
      })),
    };
    const persistedMessages: Array<{ role: string; content: string; metadata?: unknown }> = [];
    const conversationStore = {
      createThread: vi.fn(async (_uid: string, title?: string) => ({
        id: 'conv-1',
        threadId: 'thread-1',
        title: title ?? null,
        status: 'ACTIVE',
        activeCartId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      listThreads: vi.fn(async () => ({ items: [], page: 1, limit: 20, total: 0 })),
      listMessages: vi.fn(async () => ({ threadId: 'thread-1', items: [], page: 1, limit: 50, total: 0 })),
      getOwnedThread: vi.fn(async (uid: string, tid: string) => ({
        id: 'conv-1',
        threadId: tid,
        userId: uid,
      })),
      assertAndGetConversation: vi.fn(async (uid: string, tid: string) => ({
        id: 'conv-1',
        threadId: tid,
        userId: uid,
      })),
      appendMessage: vi.fn(async (_cid: string, _uid: string, payload: { role: string; content: string; metadata?: unknown }) => {
        persistedMessages.push(payload);
      }),
    };
    const checkpointerService = {
      ensureSchema: vi.fn(async () => undefined),
      getSaver: vi.fn(() => checkpointer),
    };

    const service = new GenieGraphService(
      configService as never,
      toolPort as never,
      usersService as never,
      conversationStore as never,
      checkpointerService as never,
    );
    const controller = new AgentController(conversationStore as never, service);

    return { controller, service, toolPort, conversationStore, persistedMessages };
  }

  it('delegates thread creation/listing/message reading using @CurrentUser() exclusively', async () => {
    const { controller, conversationStore } = createServiceHarness();

    await controller.createThread(USER_A, { title: 'Friday dinner' });
    expect(conversationStore.createThread).toHaveBeenCalledWith(USER_A.id, 'Friday dinner');

    await controller.listThreads(USER_A, { page: 1, limit: 10 });
    expect(conversationStore.listThreads).toHaveBeenCalledWith(USER_A.id, 1, 10);

    await controller.listMessages(USER_A, 'thread-1', { page: 1, limit: 20 });
    expect(conversationStore.listMessages).toHaveBeenCalledWith(USER_A.id, 'thread-1', 1, 20);
  });

  it('returns awaiting_approval with approvalChallenge while keeping previewToken out of persisted messages', async () => {
    const { controller, service, toolPort, persistedMessages } = createServiceHarness();
    const futureExpiry = new Date(Date.now() + 10 * 60 * 1000);

    service.setChatModelForTesting({
      invoke: vi.fn(async () => ({
        content: '',
        toolCalls: [{ id: 'pv-1', name: 'preview_order', args: {} }],
      })),
    });

    toolPort.preview_order.mockImplementation(async (_input, ctx) => {
      ctx.onPreviewTokenIssued?.({
        confirmationId: CONF_ID,
        previewToken: PREVIEW_TOKEN,
        expiresAt: futureExpiry,
        requiresHighValueAck: false,
        totalAmountPaise: 30000,
      });
      return {
        confirmationId: CONF_ID,
        expiresAt: futureExpiry,
        cartId: 'cart-1',
        cartVersion: 1,
        restaurant: { id: 'R001', name: 'Dosa House', city: 'Bengaluru' },
        deliveryAddress: {
          id: 'addr-1',
          label: 'Home',
          line1: 'MG Road',
          line2: null,
          city: 'BLR',
          postalCode: '560001',
          lat: null,
          lng: null,
        },
        items: [
          {
            dishId: 'D0001',
            name: 'Dosa',
            vegType: 'veg',
            jainFriendly: false,
            spiceLevel: 1,
            allergens: [],
            quantity: 2,
            unitPricePaise: 15000,
            unitPriceInr: 150,
            lineTotalPaise: 30000,
            lineTotalInr: 300,
          },
        ],
        pricing: {
          subtotalPaise: 30000,
          deliveryFeePaise: 0,
          taxAmountPaise: 0,
          totalAmountPaise: 30000,
          totalAmountInr: 300,
        },
        requiresHighValueAck: false,
        highValueThresholdPaise: 200000,
        nextStep: 'USER_APPROVAL_REQUIRED',
      };
    });

    const turn = await controller.sendMessage(USER_A, 'thread-1', {
      message: 'Checkout my cart',
    });

    expect(turn.status).toBe('awaiting_approval');
    expect(turn.approvalChallenge?.previewToken).toBe(PREVIEW_TOKEN);
    expect(turn.approvalRequest?.confirmationId).toBe(CONF_ID);

    // Persisted Conversation/Message rows must NEVER contain previewToken.
    expect(JSON.stringify(persistedMessages)).not.toContain(PREVIEW_TOKEN);

    // Attempting to resume approved without approvalToken must fail with 400.
    await expect(
      controller.resumeThread(USER_A, 'thread-1', { decision: 'approved' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Resuming with a valid approvalToken succeeds and places order.
    toolPort.place_order.mockResolvedValue({
      statusCode: 201,
      order: {
        id: ORDER_ID,
        orderNumber: 'TG-20261223-XYZ999',
        status: 'PLACED',
        totalAmountPaise: 30000,
        totalAmountInr: 300,
      },
    });

    const resumed = await controller.resumeThread(USER_A, 'thread-1', {
      decision: 'approved',
      approvalToken: APPROVAL_TOKEN,
    });

    expect(resumed.status).toBe('completed');
    expect(resumed.finalOrderSummary?.orderNumber).toBe('TG-20261223-XYZ999');
    expect(JSON.stringify(persistedMessages)).not.toContain(APPROVAL_TOKEN);

    // Resuming again when no interrupt is pending must fail with 409.
    await expect(
      controller.resumeThread(USER_A, 'thread-1', { decision: 'rejected' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
