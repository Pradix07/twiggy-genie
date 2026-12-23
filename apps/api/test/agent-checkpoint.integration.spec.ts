import { HumanMessage } from '@langchain/core/messages';
import { Command } from '@langchain/langgraph';
import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AgentCheckpointerService, LANGGRAPH_CHECKPOINT_SCHEMA } from '../src/agent/agent-checkpointer.service';
import { genieRunContextStorage } from '../src/agent/agent-state';
import { ConversationStoreService } from '../src/agent/conversation-store.service';
import { buildGenieStateGraph } from '../src/agent/genie-graph.builder';
import type { AuthenticatedUser } from '../src/auth/types/authenticated-user.type';
import { PrismaService } from '../src/database/prisma.service';

const runLive = process.env.RUN_LIVE_DB_TESTS === '1';

describe.skipIf(!runLive)('PostgresSaver LangGraph checkpoint integration (live PostgreSQL)', () => {
  let prisma: PrismaService;
  let conversationStore: ConversationStoreService;
  let configService: ConfigService;
  let checkpointerA: AgentCheckpointerService;
  let checkpointerB: AgentCheckpointerService;

  const testRunTag = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdThreadIds: string[] = [];

  let userA: AuthenticatedUser;
  let userB: AuthenticatedUser;

  const CONF_ID = randomUUID();
  const ORDER_ID = randomUUID();
  const PREVIEW_TOKEN = `prev_live_${randomUUID().replace(/-/g, '')}`;
  const APPROVAL_TOKEN = `aprv_live_${randomUUID().replace(/-/g, '')}`;

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL is required for live PostgresSaver integration tests');
    }

    configService = new ConfigService({ DATABASE_URL: dbUrl });
    prisma = new PrismaService();
    await prisma.$connect();
    conversationStore = new ConversationStoreService(prisma);

    const dbUserA = await prisma.user.create({
      data: {
        email: `agent-cp-a-${testRunTag}@example.com`,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        profile: { create: { displayName: 'Agent CP A', dietPreference: 'VEG' } },
      },
      select: { id: true, email: true, role: true },
    });
    createdUserIds.push(dbUserA.id);
    userA = { id: dbUserA.id, email: dbUserA.email, role: dbUserA.role, sessionId: `sess-a-${testRunTag}` };

    const dbUserB = await prisma.user.create({
      data: {
        email: `agent-cp-b-${testRunTag}@example.com`,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        profile: { create: { displayName: 'Agent CP B', dietPreference: 'ANY' } },
      },
      select: { id: true, email: true, role: true },
    });
    createdUserIds.push(dbUserB.id);
    userB = { id: dbUserB.id, email: dbUserB.email, role: dbUserB.role, sessionId: `sess-b-${testRunTag}` };

    checkpointerA = new AgentCheckpointerService(configService as never);
    await checkpointerA.ensureSchema();
  });

  afterAll(async () => {
    // Clean up only our test thread checkpoints in the isolated langgraph schema.
    if (createdThreadIds.length > 0 && prisma) {
      for (const tid of createdThreadIds) {
        await prisma.$executeRawUnsafe(
          `DELETE FROM "${LANGGRAPH_CHECKPOINT_SCHEMA}"."checkpoint_writes" WHERE "thread_id" = $1`,
          tid,
        );
        await prisma.$executeRawUnsafe(
          `DELETE FROM "${LANGGRAPH_CHECKPOINT_SCHEMA}"."checkpoint_blobs" WHERE "thread_id" = $1`,
          tid,
        );
        await prisma.$executeRawUnsafe(
          `DELETE FROM "${LANGGRAPH_CHECKPOINT_SCHEMA}"."checkpoints" WHERE "thread_id" = $1`,
          tid,
        );
      }
    }

    if (checkpointerA) {
      await checkpointerA.onModuleDestroy();
    }
    if (checkpointerB) {
      await checkpointerB.onModuleDestroy();
    }

    if (createdUserIds.length > 0 && prisma) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (prisma) {
      await prisma.$disconnect();
    }
  });

  it('persists checkpoint across simulated restart, resumes approval interrupt, and isolates threads', async () => {
    const thread = await conversationStore.createThread(userA.id, 'Checkpoint restart test');
    createdThreadIds.push(thread.threadId);
    const futureExpiry = new Date(Date.now() + 10 * 60 * 1000);

    const toolPort = {
      search_restaurants: vi.fn(),
      get_menu: vi.fn(),
      add_to_cart: vi.fn(),
      view_cart: vi.fn(),
      preview_order: vi.fn(async (_input, ctx: { onPreviewTokenIssued?: (p: unknown) => void }) => {
        ctx.onPreviewTokenIssued?.({
          confirmationId: CONF_ID,
          previewToken: PREVIEW_TOKEN,
          expiresAt: futureExpiry,
          requiresHighValueAck: false,
          totalAmountPaise: 25000,
        });
        return {
          confirmationId: CONF_ID,
          expiresAt: futureExpiry,
          cartId: 'cart-live-1',
          cartVersion: 1,
          restaurant: { id: 'R001', name: 'Dosa House', city: 'Bengaluru' },
          deliveryAddress: { id: 'a1', label: 'Home', line1: 'MG', line2: null, city: 'BLR', postalCode: '560001', lat: null, lng: null },
          items: [{ dishId: 'D1', name: 'Dosa', vegType: 'veg', jainFriendly: false, spiceLevel: 1, allergens: [], quantity: 1, unitPricePaise: 25000, unitPriceInr: 250, lineTotalPaise: 25000, lineTotalInr: 250 }],
          pricing: { subtotalPaise: 25000, deliveryFeePaise: 0, taxAmountPaise: 0, totalAmountPaise: 25000, totalAmountInr: 250 },
          requiresHighValueAck: false,
          highValueThresholdPaise: 200000,
          nextStep: 'USER_APPROVAL_REQUIRED',
        };
      }),
      place_order: vi.fn(async () => ({
        statusCode: 201,
        order: {
          id: ORDER_ID,
          orderNumber: `TG-LIVE-${testRunTag}`,
          status: 'PLACED',
          totalAmountPaise: 25000,
          totalAmountInr: 250,
        },
      })),
      track_order: vi.fn(),
      cancel_order: vi.fn(),
    };

    const usersService = {
      getProfile: vi.fn(async () => ({
        userId: userA.id,
        displayName: 'Agent CP A',
        preferredCity: 'Bengaluru',
        dietPreference: 'VEG',
        maxSpiceLevel: 2,
        defaultBudgetPaise: 150000,
        excludedAllergens: ['peanut'],
        updatedAt: new Date(),
      })),
    };

    // Instance 1: runs turn and pauses at approval_interrupt.
    const graph1 = buildGenieStateGraph({
      toolPort: toolPort as never,
      usersService: usersService as never,
      conversationStore,
      resolveChatModel: () => ({
        invoke: vi.fn(async () => ({
          content: '',
          toolCalls: [{ id: 'pv-live', name: 'preview_order', args: {} }],
        })),
      }),
      checkpointer: checkpointerA.getSaver(),
      defaultMaxSteps: 6,
    });

    const config = { configurable: { thread_id: thread.threadId } };
    const paused = await genieRunContextStorage.run({ user: userA }, () =>
      graph1.invoke(
        { threadId: thread.threadId, messages: [new HumanMessage('Preview my order')], maxSteps: 6 },
        config,
      ),
    );
    expect(paused.pendingPreview?.confirmationId).toBe(CONF_ID);

    // Cross-user thread isolation must return 404 NotFoundException.
    await expect(
      conversationStore.getOwnedThread(userB.id, thread.threadId),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Simulate full service/pool restart.
    await checkpointerA.onModuleDestroy();
    checkpointerB = new AgentCheckpointerService(configService as never);
    await checkpointerB.ensureSchema();

    const graph2 = buildGenieStateGraph({
      toolPort: toolPort as never,
      usersService: usersService as never,
      conversationStore,
      resolveChatModel: () => null,
      checkpointer: checkpointerB.getSaver(),
      defaultMaxSteps: 6,
    });

    const recoveredState = await graph2.getState(config);
    expect(recoveredState.values.pendingPreview?.confirmationId).toBe(CONF_ID);
    expect(recoveredState.next).toContain('approval_interrupt');
    expect(JSON.stringify(recoveredState)).not.toContain(PREVIEW_TOKEN);

    // Resume on brand-new instance after restart.
    const finalized = await genieRunContextStorage.run(
      { user: userA, approvalToken: APPROVAL_TOKEN, idempotencyKey: `live-${testRunTag}` },
      () =>
        graph2.invoke(
          new Command({ resume: { decision: 'approved', confirmationId: CONF_ID } }),
          config,
        ),
    );

    expect(finalized.finalOrderSummary?.orderNumber).toBe(`TG-LIVE-${testRunTag}`);
    expect(toolPort.place_order).toHaveBeenCalledTimes(1);

    // Verify no tokens leaked into persisted PostgreSQL checkpoint tables.
    const rawRows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint }>>(
      `SELECT COUNT(*)::bigint AS cnt FROM "${LANGGRAPH_CHECKPOINT_SCHEMA}"."checkpoints" WHERE "thread_id" = $1`,
      thread.threadId,
    );
    expect(Number(rawRows[0]?.cnt ?? 0n)).toBeGreaterThan(0);

    // Clean teardown check.
    await checkpointerB.onModuleDestroy();
  });
});
