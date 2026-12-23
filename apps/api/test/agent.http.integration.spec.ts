import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AgentController } from '../src/agent/agent.controller';
import { AgentCheckpointerService, LANGGRAPH_CHECKPOINT_SCHEMA } from '../src/agent/agent-checkpointer.service';
import { CreateThreadDto } from '../src/agent/dto/create-thread.dto';
import { ListThreadsDto } from '../src/agent/dto/list-threads.dto';
import { ResumeThreadDto } from '../src/agent/dto/resume-thread.dto';
import { SendMessageDto } from '../src/agent/dto/send-message.dto';
import { GenieGraphService } from '../src/agent/genie-graph.service';
import { GENIE_TOOL_PORT } from '../src/agent/tools/genie-tool.port';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { PrismaService } from '../src/database/prisma.service';

// Vitest uses esbuild (no emitDecoratorMetadata); define DTO param metadata explicitly.
Reflect.defineMetadata('design:paramtypes', [Object, CreateThreadDto], AgentController.prototype, 'createThread');
Reflect.defineMetadata('design:paramtypes', [Object, ListThreadsDto], AgentController.prototype, 'listThreads');
Reflect.defineMetadata('design:paramtypes', [Object, String, ListThreadsDto], AgentController.prototype, 'listMessages');
Reflect.defineMetadata('design:paramtypes', [Object, String, SendMessageDto], AgentController.prototype, 'sendMessage');
Reflect.defineMetadata('design:paramtypes', [Object, String, ResumeThreadDto], AgentController.prototype, 'resumeThread');

const RUN_LIVE = process.env.RUN_LIVE_DB_TESTS === '1';

describe.skipIf(!RUN_LIVE)('AgentModule HTTP API (Supertest live integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  let genieGraphService: GenieGraphService;
  let checkpointerService: AgentCheckpointerService;

  const createdUserIds: string[] = [];
  const createdThreadIds: string[] = [];
  const runId = randomUUID().slice(0, 8);

  let tokenA = '';
  let tokenB = '';
  let threadAId = '';

  const CONF_ID = randomUUID();
  const PREVIEW_TOKEN = `prev_http_${randomUUID().replace(/-/g, '')}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    prisma = app.get(PrismaService);
    authService = app.get(AuthService);
    genieGraphService = app.get(GenieGraphService);
    checkpointerService = app.get(AgentCheckpointerService);

    const a = await authService.register(
      {
        email: `agent-http-a-${runId}@example.invalid`,
        password: 'StrongPassword!2026',
        displayName: 'Agent HTTP A',
      },
      {},
    );
    const b = await authService.register(
      {
        email: `agent-http-b-${runId}@example.invalid`,
        password: 'StrongPassword!2026',
        displayName: 'Agent HTTP B',
      },
      {},
    );
    tokenA = a.accessToken;
    tokenB = b.accessToken;
    createdUserIds.push(a.user.id, b.user.id);
  });

  afterAll(async () => {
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
    if (checkpointerService) {
      await checkpointerService.onModuleDestroy();
    }
    if (createdUserIds.length > 0 && prisma) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (app) {
      await app.close();
    }
  });

  it('rejects unauthenticated requests on all 5 agent endpoints with 401', async () => {
    const fakeThread = randomUUID();
    await request(app.getHttpServer()).post('/agent/threads').send({}).expect(401);
    await request(app.getHttpServer()).get('/agent/threads').expect(401);
    await request(app.getHttpServer()).get(`/agent/threads/${fakeThread}/messages`).expect(401);
    await request(app.getHttpServer())
      .post(`/agent/threads/${fakeThread}/messages`)
      .send({ message: 'hi' })
      .expect(401);
    await request(app.getHttpServer())
      .post(`/agent/threads/${fakeThread}/resume`)
      .send({ decision: 'rejected' })
      .expect(401);
  });

  it('creates, lists, and enforces DTO validation (unknown keys & invalid payloads)', async () => {
    // Reject unknown userId field via global ValidationPipe.
    await request(app.getHttpServer())
      .post('/agent/threads')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Bad', userId: randomUUID() })
      .expect(400);

    const created = await request(app.getHttpServer())
      .post('/agent/threads')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Dinner search' })
      .expect(201);

    threadAId = created.body.threadId;
    createdThreadIds.push(threadAId);
    expect(typeof threadAId).toBe('string');

    const listed = await request(app.getHttpServer())
      .get('/agent/threads?page=1&limit=10')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(listed.body.items.some((t: { threadId: string }) => t.threadId === threadAId)).toBe(true);

    // Invalid message payloads.
    await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: '' })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: 'x'.repeat(2001) })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: 'hi', userId: randomUUID() })
      .expect(400);
  });

  it('enforces strict cross-user 404 isolation across all thread endpoints', async () => {
    await request(app.getHttpServer())
      .get(`/agent/threads/${threadAId}/messages`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/messages`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ message: 'sneak in' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/resume`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ decision: 'rejected' })
      .expect(404);
  });

  it('handles normal chat, invalid resume, approval rejection, and expired confirmation', async () => {
    // 1. Normal chat turn.
    genieGraphService.setChatModelForTesting({
      invoke: vi.fn(async () => ({
        content: 'Sure! Which city would you like to search in?',
        toolCalls: [],
      })),
    });

    const chatRes = await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: 'Find me dinner' })
      .expect(200);

    expect(chatRes.body.status).toBe('completed');
    expect(chatRes.body.message).toContain('Which city');

    const msgs = await request(app.getHttpServer())
      .get(`/agent/threads/${threadAId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(msgs.body.items.length).toBeGreaterThanOrEqual(2);

    // 2. Resume when no interrupt is pending -> 409.
    await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/resume`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ decision: 'rejected' })
      .expect(409);

    // 3. Unknown field in resume -> 400.
    await request(app.getHttpServer())
      .post(`/agent/threads/${threadAId}/resume`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ decision: 'approved', explicitApproval: true })
      .expect(400);

    // 4. Approval interrupt -> rejected flow (never places order).
    const rejThread = await request(app.getHttpServer())
      .post('/agent/threads')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Reject test' })
      .expect(201);
    createdThreadIds.push(rejThread.body.threadId);

    const toolPort = app.get(GENIE_TOOL_PORT);
    const previewSpy = vi.spyOn(toolPort, 'preview_order').mockImplementation(async (_i, ctx) => {
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      ctx.onPreviewTokenIssued?.({
        confirmationId: CONF_ID,
        previewToken: PREVIEW_TOKEN,
        expiresAt,
        requiresHighValueAck: false,
        totalAmountPaise: 25000,
      });
      return {
        confirmationId: CONF_ID,
        expiresAt,
        cartId: 'cart-http-1',
        cartVersion: 1,
        restaurant: { id: 'R001', name: 'Dosa House', city: 'Bengaluru' },
        deliveryAddress: { id: 'a1', label: 'Home', line1: 'MG', line2: null, city: 'BLR', postalCode: '560001', lat: null, lng: null },
        items: [{ dishId: 'D1', name: 'Dosa', vegType: 'veg', jainFriendly: false, spiceLevel: 1, allergens: [], quantity: 1, unitPricePaise: 25000, unitPriceInr: 250, lineTotalPaise: 25000, lineTotalInr: 250 }],
        pricing: { subtotalPaise: 25000, deliveryFeePaise: 0, taxAmountPaise: 0, totalAmountPaise: 25000, totalAmountInr: 250 },
        requiresHighValueAck: false,
        highValueThresholdPaise: 200000,
        nextStep: 'USER_APPROVAL_REQUIRED',
      };
    });
    const placeSpy = vi.spyOn(toolPort, 'place_order');

    genieGraphService.setChatModelForTesting({
      invoke: vi.fn(async () => ({
        content: '',
        toolCalls: [{ id: 'pv-http', name: 'preview_order', args: {} }],
      })),
    });

    const pausedRes = await request(app.getHttpServer())
      .post(`/agent/threads/${rejThread.body.threadId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: 'Checkout' })
      .expect(200);

    expect(pausedRes.body.status).toBe('awaiting_approval');
    expect(pausedRes.body.approvalChallenge.previewToken).toBe(PREVIEW_TOKEN);

    // Sending another chat message while approval is pending -> 409 Conflict.
    await request(app.getHttpServer())
      .post(`/agent/threads/${rejThread.body.threadId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: 'Wait add something else' })
      .expect(409);

    // Approving without approvalToken -> 400 Bad Request.
    await request(app.getHttpServer())
      .post(`/agent/threads/${rejThread.body.threadId}/resume`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ decision: 'approved' })
      .expect(400);

    // Rejecting finishes safely without placing order.
    const rejectedRes = await request(app.getHttpServer())
      .post(`/agent/threads/${rejThread.body.threadId}/resume`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ decision: 'rejected', reason: 'Changed my mind' })
      .expect(200);
    expect(rejectedRes.body.status).toBe('rejected');
    expect(placeSpy).not.toHaveBeenCalled();

    // 5. Expired confirmation flow.
    const expThread = await request(app.getHttpServer())
      .post('/agent/threads')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Expired test' })
      .expect(201);
    createdThreadIds.push(expThread.body.threadId);

    previewSpy.mockImplementationOnce(async (_i, ctx) => {
      const expiresAt = new Date(Date.now() - 1000);
      ctx.onPreviewTokenIssued?.({
        confirmationId: CONF_ID,
        previewToken: PREVIEW_TOKEN,
        expiresAt,
        requiresHighValueAck: false,
        totalAmountPaise: 25000,
      });
      return {
        confirmationId: CONF_ID,
        expiresAt,
        cartId: 'cart-http-2',
        cartVersion: 1,
        restaurant: { id: 'R001', name: 'Dosa House', city: 'Bengaluru' },
        deliveryAddress: { id: 'a1', label: 'Home', line1: 'MG', line2: null, city: 'BLR', postalCode: '560001', lat: null, lng: null },
        items: [{ dishId: 'D1', name: 'Dosa', vegType: 'veg', jainFriendly: false, spiceLevel: 1, allergens: [], quantity: 1, unitPricePaise: 25000, unitPriceInr: 250, lineTotalPaise: 25000, lineTotalInr: 250 }],
        pricing: { subtotalPaise: 25000, deliveryFeePaise: 0, taxAmountPaise: 0, totalAmountPaise: 25000, totalAmountInr: 250 },
        requiresHighValueAck: false,
        highValueThresholdPaise: 200000,
        nextStep: 'USER_APPROVAL_REQUIRED',
      };
    });

    await request(app.getHttpServer())
      .post(`/agent/threads/${expThread.body.threadId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: 'Checkout expired' })
      .expect(200);

    const expiredRes = await request(app.getHttpServer())
      .post(`/agent/threads/${expThread.body.threadId}/resume`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ decision: 'approved', approvalToken: 'aprv_valid_dummy_token_123456' })
      .expect(200);

    expect(expiredRes.body.status).toBe('expired');
    expect(placeSpy).not.toHaveBeenCalled();

    // Ensure previewToken never entered persisted Conversation/Message rows.
    const stored = await prisma.message.findMany({
      where: { conversation: { userId: { in: createdUserIds } } },
      select: { content: true, metadata: true },
    });
    expect(JSON.stringify(stored)).not.toContain(PREVIEW_TOKEN);

    previewSpy.mockRestore();
    placeSpy.mockRestore();
  });
});
