import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { Command } from '@langchain/langgraph';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import type { AppEnv } from '../config/env.schema';
import { UsersService } from '../users/users.service';
import {
  createOpenAIChatModel,
  type GenieChatModel,
} from './agent-chat-model.factory';
import { AgentCheckpointerService } from './agent-checkpointer.service';
import {
  genieRunContextStorage,
  type ApprovalResumePayload,
  type GenieTrustedRunContext,
  type PendingOrderApprovalSummary,
  type PlacedOrderSummary,
} from './agent-state';
import { ConversationStoreService, redactMessageContent } from './conversation-store.service';
import type { ResumeThreadDto } from './dto/resume-thread.dto';
import { buildGenieStateGraph } from './genie-graph.builder';
import { GENIE_TOOL_PORT, type GenieToolPort } from './tools/genie-tool.port';
import type { PreviewTokenSideChannelPayload } from './tools/tool-context.type';

export interface AgentTurnResponse {
  status: 'completed' | 'awaiting_approval' | 'rejected' | 'expired';
  threadId: string;
  message: string;
  approvalRequest: PendingOrderApprovalSummary | null;
  /**
   * Delivered EXCLUSIVELY in the authenticated human owner's HTTP response so the
   * browser can call `POST /orders/confirmations/:id/approve` (and high-value
   * reconfirmation above ₹2,000). NEVER persisted in LLM messages, checkpoints,
   * or Conversation/Message database rows.
   */
  approvalChallenge: {
    confirmationId: string;
    previewToken: string;
    expiresAt: string;
    requiresHighValueAck: boolean;
    totalAmountPaise: number;
  } | null;
  finalOrderSummary: PlacedOrderSummary | null;
}

function extractLastAssistantText(messages: BaseMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg instanceof AIMessage && typeof msg.content === 'string' && msg.content.trim()) {
      return redactMessageContent(msg.content);
    }
  }
  return '';
}

/**
 * Orchestrates Twiggy Genie LangGraph turns and interrupt/resume approval flows.
 * Trusted user and approval tokens are passed exclusively via AsyncLocalStorage
 * and never persisted into checkpoints or Conversation/Message rows.
 */
@Injectable()
export class GenieGraphService {
  private chatModel: GenieChatModel | null = null;
  private compiledGraph: ReturnType<typeof buildGenieStateGraph> | null = null;

  constructor(
    @Inject(ConfigService) private readonly configService: ConfigService<AppEnv, true>,
    @Inject(GENIE_TOOL_PORT) private readonly toolPort: GenieToolPort,
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(ConversationStoreService)
    private readonly conversationStore: ConversationStoreService,
    @Inject(AgentCheckpointerService)
    private readonly checkpointerService: AgentCheckpointerService,
  ) {}

  /**
   * Allows tests to supply a deterministic fake/mock chat model without live OpenAI calls.
   */
  setChatModelForTesting(model: GenieChatModel | null): void {
    this.chatModel = model;
    this.compiledGraph = null;
  }

  private resolveChatModel(): GenieChatModel | null {
    if (this.chatModel) {
      return this.chatModel;
    }
    const apiKey = this.configService.get('OPENAI_API_KEY', { infer: true });
    if (!apiKey) {
      return null;
    }
    const modelName = this.configService.get('OPENAI_MODEL', { infer: true });
    this.chatModel = createOpenAIChatModel(apiKey, modelName);
    return this.chatModel;
  }

  private getCompiledGraph() {
    if (this.compiledGraph) {
      return this.compiledGraph;
    }
    const defaultMaxSteps = this.configService.get('AGENT_MAX_STEPS', { infer: true });
    this.compiledGraph = buildGenieStateGraph({
      toolPort: this.toolPort,
      usersService: this.usersService,
      conversationStore: this.conversationStore,
      resolveChatModel: () => this.resolveChatModel(),
      checkpointer: this.checkpointerService.getSaver(),
      defaultMaxSteps,
    });
    return this.compiledGraph;
  }

  async runUserTurn(
    threadId: string,
    userText: string,
    runContext: GenieTrustedRunContext,
  ): Promise<AgentTurnResponse> {
    await this.checkpointerService.ensureSchema();
    const graph = this.getCompiledGraph();
    const maxSteps = this.configService.get('AGENT_MAX_STEPS', { infer: true });

    let capturedPreviewChallenge: PreviewTokenSideChannelPayload | null = null;
    const wrappedContext: GenieTrustedRunContext = {
      ...runContext,
      onPreviewTokenIssued: (payload) => {
        capturedPreviewChallenge = payload;
        runContext.onPreviewTokenIssued?.(payload);
      },
    };

    return genieRunContextStorage.run(wrappedContext, async () => {
      const conversation = await this.conversationStore.getOwnedThread(
        runContext.user.id,
        threadId,
      );
      const config = { configurable: { thread_id: threadId } };
      const existingState = await graph.getState(config);
      if (
        Boolean(existingState.values?.pendingPreview) &&
        Array.isArray(existingState.next) &&
        existingState.next.includes('approval_interrupt')
      ) {
        throw new ConflictException(
          'Pending order approval must be approved or rejected before sending a new message',
        );
      }

      await this.conversationStore.appendMessage(conversation.id, runContext.user.id, {
        role: 'USER',
        content: userText,
      });

      const result = await graph.invoke(
        {
          threadId,
          maxSteps,
          messages: [new HumanMessage(userText)],
          pendingToolCalls: [],
        },
        config,
      );

      const state = await graph.getState(config);
      const isInterrupted = Array.isArray(state.next) && state.next.includes('approval_interrupt');

      if (isInterrupted || result.pendingPreview) {
        const preview = result.pendingPreview;
        const msg = preview
          ? preview.requiresHighValueAck
            ? `Order preview ready (${preview.restaurantName}, ₹${preview.totalAmountInr.toFixed(2)}). Orders above ₹2,000 require explicit approval and high-value reconfirmation.`
            : `Order preview ready (${preview.restaurantName}, ₹${preview.totalAmountInr.toFixed(2)}). Please review and approve to place your order.`
          : 'Explicit user approval is required before placing this order.';

        await this.conversationStore.appendMessage(conversation.id, runContext.user.id, {
          role: 'ASSISTANT',
          content: msg,
          metadata: preview
            ? {
                status: 'awaiting_approval',
                confirmationId: preview.confirmationId,
                requiresHighValueAck: preview.requiresHighValueAck,
                totalAmountPaise: preview.totalAmountPaise,
              }
            : { status: 'awaiting_approval' },
        });

        const challenge = capturedPreviewChallenge as PreviewTokenSideChannelPayload | null;
        return {
          status: 'awaiting_approval',
          threadId,
          message: msg,
          approvalRequest: preview,
          approvalChallenge: challenge
            ? {
                confirmationId: challenge.confirmationId,
                previewToken: challenge.previewToken,
                expiresAt: challenge.expiresAt.toISOString(),
                requiresHighValueAck: challenge.requiresHighValueAck,
                totalAmountPaise: challenge.totalAmountPaise,
              }
            : null,
          finalOrderSummary: null,
        };
      }

      const assistantText =
        extractLastAssistantText(result.messages) || 'Done.';
      await this.conversationStore.appendMessage(conversation.id, runContext.user.id, {
        role: 'ASSISTANT',
        content: assistantText,
      });

      return {
        status: 'completed',
        threadId,
        message: assistantText,
        approvalRequest: null,
        approvalChallenge: null,
        finalOrderSummary: result.finalOrderSummary ?? null,
      };
    });
  }

  async resumeOrderApproval(
    user: AuthenticatedUser,
    threadId: string,
    dto: ResumeThreadDto,
    accessToken?: string,
  ): Promise<AgentTurnResponse> {
    await this.checkpointerService.ensureSchema();
    const graph = this.getCompiledGraph();

    const conversation = await this.conversationStore.getOwnedThread(user.id, threadId);
    const config = { configurable: { thread_id: threadId } };
    const currentState = await graph.getState(config);
    const hasPendingApproval =
      Boolean(currentState.values?.pendingPreview) &&
      Array.isArray(currentState.next) &&
      currentState.next.includes('approval_interrupt');

    if (!hasPendingApproval) {
      throw new ConflictException('No pending order approval interrupt for this thread');
    }

    if (dto.decision === 'approved') {
      const token = dto.approvalToken?.trim() ?? '';
      if (token.length < 16 || token.length > 128) {
        throw new BadRequestException(
          'A valid server-issued approvalToken is required to resume an approved order',
        );
      }
    }

    const pendingPreview = currentState.values.pendingPreview as PendingOrderApprovalSummary;
    const resumePayload: ApprovalResumePayload = {
      decision: dto.decision,
      confirmationId: pendingPreview.confirmationId,
      highValueAcknowledged: dto.highValueAcknowledged,
      reason: dto.reason,
    };

    const runContext: GenieTrustedRunContext = {
      user,
      accessToken,
      approvalToken: dto.decision === 'approved' ? dto.approvalToken?.trim() : undefined,
      idempotencyKey: dto.idempotencyKey ?? `agent-${pendingPreview.confirmationId}`,
    };

    return genieRunContextStorage.run(runContext, async () => {
      const result = await graph.invoke(new Command({ resume: resumePayload }), config);
      const outcomeDecision = result.approvalOutcome?.decision;
      const assistantText =
        extractLastAssistantText(result.messages) ||
        (outcomeDecision === 'approved'
          ? 'Your order has been processed.'
          : 'Your order was not placed.');

      await this.conversationStore.appendMessage(conversation.id, user.id, {
        role: 'ASSISTANT',
        content: assistantText,
        metadata: result.finalOrderSummary
          ? {
              status: 'completed',
              orderId: result.finalOrderSummary.orderId,
              orderNumber: result.finalOrderSummary.orderNumber,
            }
          : { status: outcomeDecision ?? 'completed' },
      });

      const status: AgentTurnResponse['status'] =
        result.finalOrderSummary
          ? 'completed'
          : outcomeDecision === 'expired'
            ? 'expired'
            : outcomeDecision === 'rejected'
              ? 'rejected'
              : 'completed';

      return {
        status,
        threadId,
        message: assistantText,
        approvalRequest: null,
        approvalChallenge: null,
        finalOrderSummary: result.finalOrderSummary ?? null,
      };
    });
  }
}
