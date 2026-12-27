import {
  AIMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import {
  END,
  START,
  StateGraph,
  interrupt,
  type BaseCheckpointSaver,
} from '@langchain/langgraph';
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { UsersService } from '../users/users.service';
import {
  buildGenieSystemPrompt,
  type GenieChatModel,
} from './agent-chat-model.factory';
import {
  GenieAgentStateAnnotation,
  getTrustedRunContext,
  type AgentUserProfileSummary,
  type ApprovalResumePayload,
  type GenieAgentState,
  type GenieAgentStateUpdate,
  type PendingOrderApprovalSummary,
  type PlannedToolCall,
} from './agent-state';
import type { ConversationStoreService } from './conversation-store.service';
import type { GenieToolPort, PreviewOrderToolResult } from './tools/genie-tool.port';
import { GENIE_TOOL_NAMES, type GenieToolName } from './tools/genie-tool.schemas';
import { detectPromptInjectionPattern } from './tools/untrusted-data.util';

const ALLOWED_TOOL_NAME_SET = new Set<string>(GENIE_TOOL_NAMES);

const FORBIDDEN_LLM_ARG_KEYS = new Set<string>([
  'userId',
  'user_id',
  'price',
  'unitPrice',
  'unitPricePaise',
  'totalAmount',
  'totalAmountPaise',
  'approvalToken',
  'previewToken',
  'explicitApproval',
  'highValueConfirmed',
  'highValueApproved',
  'status',
  'role',
]);

const MIN_APPROVAL_TOKEN_LENGTH = 16;
const MAX_APPROVAL_TOKEN_LENGTH = 128;

export interface GenieGraphDependencies {
  toolPort: GenieToolPort;
  usersService: UsersService;
  conversationStore?: ConversationStoreService;
  resolveChatModel: () => GenieChatModel | null;
  checkpointer: BaseCheckpointSaver;
  defaultMaxSteps?: number;
}

function isAllowedToolName(name: string): name is GenieToolName {
  return ALLOWED_TOOL_NAME_SET.has(name);
}

function findForbiddenKeys(args: Record<string, unknown>): string[] {
  return Object.keys(args).filter((key) => FORBIDDEN_LLM_ARG_KEYS.has(key));
}

function stripSecretsDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripSecretsDeep);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (/^(previewToken|approvalToken|tokenHash|approvalTokenHash|passwordHash)$/i.test(key)) {
        continue;
      }
      out[key] = stripSecretsDeep(entry);
    }
    return out;
  }
  return value;
}

function serializeSafeToolOutput(output: unknown): string {
  return JSON.stringify(stripSecretsDeep(output));
}

function toPendingPreviewSummary(preview: PreviewOrderToolResult): PendingOrderApprovalSummary {
  const itemCount = preview.items.reduce((sum, item) => sum + item.quantity, 0);
  return {
    confirmationId: preview.confirmationId,
    expiresAt:
      preview.expiresAt instanceof Date
        ? preview.expiresAt.toISOString()
        : String(preview.expiresAt),
    restaurantId: preview.restaurant.id,
    restaurantName: preview.restaurant.name,
    itemCount,
    totalAmountPaise: preview.pricing.totalAmountPaise,
    totalAmountInr: preview.pricing.totalAmountInr,
    requiresHighValueAck: preview.requiresHighValueAck,
  };
}

function checkDietConflict(
  profile: AgentUserProfileSummary | null,
  args: Record<string, unknown>,
): string | null {
  if (!profile) return null;
  const vegType = typeof args.vegType === 'string' ? args.vegType : undefined;
  const jainFriendly = typeof args.jainFriendly === 'boolean' ? args.jainFriendly : undefined;

  if (profile.dietPreference === 'VEG' && (vegType === 'nonveg' || vegType === 'egg')) {
    return `Blocked: requested vegType=${vegType} conflicts with your VEG diet preference.`;
  }
  if (profile.dietPreference === 'JAIN' && (vegType === 'nonveg' || vegType === 'egg')) {
    return `Blocked: requested vegType=${vegType} conflicts with your JAIN diet preference.`;
  }
  if (profile.dietPreference === 'JAIN' && jainFriendly === false) {
    return 'Blocked: jainFriendly=false conflicts with your JAIN diet preference.';
  }
  if (profile.dietPreference === 'EGG' && vegType === 'nonveg') {
    return 'Blocked: requested vegType=nonveg conflicts with your EGG diet preference.';
  }
  return null;
}

function checkRecentInjectionInMessages(messages: BaseMessage[]): boolean {
  for (const msg of messages) {
    if (msg instanceof ToolMessage && typeof msg.content === 'string') {
      if (detectPromptInjectionPattern(msg.content)) {
        return true;
      }
    }
  }
  return false;
}

function safeErrorMessage(err: unknown): string {
  if (err instanceof UnauthorizedException) {
    return 'Authorization failed: explicit human approval is required.';
  }
  if (err instanceof ConflictException) {
    const resp = err.getResponse();
    if (resp && typeof resp === 'object' && 'code' in resp) {
      const code = String((resp as { code: unknown }).code);
      if (code === 'HIGH_VALUE_RECONFIRMATION_REQUIRED') {
        return 'Orders exceeding ₹2,000 require explicit high-value reconfirmation before placement.';
      }
      if (code === 'CONFIRMATION_EXPIRED') {
        return 'Order confirmation has expired. Please run a fresh order preview.';
      }
      if (code === 'PREVIEW_SNAPSHOT_MISMATCH') {
        return 'Cart, prices, or address changed after preview. Please run a fresh preview and approve again.';
      }
    }
    return 'Order could not be completed due to a conflict. Please refresh and try again.';
  }
  if (err instanceof NotFoundException) {
    return 'The requested record was not found for your account.';
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'An unexpected error occurred while executing the tool.';
}

/**
 * Compiles the Twiggy Genie LangGraph StateGraph with all 6 nodes:
 *   load_context -> plan_or_respond -> validate_safety_guard -> execute_tools
 *     -> approval_interrupt -> finalize_order -> END
 */
export function buildGenieStateGraph(deps: GenieGraphDependencies) {
  const defaultMaxSteps = deps.defaultMaxSteps ?? 8;

  const loadContextNode = async (state: GenieAgentState): Promise<GenieAgentStateUpdate> => {
    const runCtx = getTrustedRunContext();
    if (!runCtx?.user?.id) {
      throw new UnauthorizedException('Trusted authenticated user context is required');
    }

    if (deps.conversationStore && state.threadId) {
      await deps.conversationStore.assertAndGetConversation(runCtx.user.id, state.threadId);
    }

    const profile = await deps.usersService.getProfile(runCtx.user.id);
    const userProfileSummary: AgentUserProfileSummary = {
      dietPreference: profile.dietPreference,
      maxSpiceLevel: profile.maxSpiceLevel,
      defaultBudgetPaise: profile.defaultBudgetPaise,
      excludedAllergens: [...profile.excludedAllergens],
      preferredCity: profile.preferredCity,
    };

    return {
      userProfileSummary,
      maxSteps: state.maxSteps > 0 ? state.maxSteps : defaultMaxSteps,
      error: null,
    };
  };

  const planOrRespondNode = async (state: GenieAgentState): Promise<GenieAgentStateUpdate> => {
    const effectiveMaxSteps = state.maxSteps > 0 ? state.maxSteps : defaultMaxSteps;
    if (state.stepCount >= effectiveMaxSteps) {
      return {
        pendingToolCalls: [],
        messages: [
          new AIMessage(
            'I reached the maximum number of reasoning steps for this request. Please refine your request and try again.',
          ),
        ],
      };
    }

    const model = deps.resolveChatModel();
    if (!model) {
      throw new ServiceUnavailableException(
        'OpenAI chat model is not configured (OPENAI_API_KEY is missing)',
      );
    }

    const systemMessage = new SystemMessage(buildGenieSystemPrompt(state.userProfileSummary));
    const response = await model.invoke([systemMessage, ...state.messages]);

    const nextCalls: PlannedToolCall[] = Array.isArray(response.toolCalls)
      ? response.toolCalls
      : [];

    const aiMessage = new AIMessage({
      content: response.content ?? '',
      tool_calls: nextCalls.map((tc) => ({
        id: tc.id,
        name: tc.name,
        args: tc.args,
      })),
    });

    return {
      stepCount: state.stepCount + 1,
      pendingToolCalls: nextCalls,
      messages: [aiMessage],
    };
  };

  const validateSafetyGuardNode = async (
    state: GenieAgentState,
  ): Promise<GenieAgentStateUpdate> => {
    const suspiciousContentFlagged = checkRecentInjectionInMessages(state.messages);
    const blockedCalls: Array<{ id: string; name: string; reason: string }> = [];
    const allowedCalls: PlannedToolCall[] = [];
    const refusalMessages: ToolMessage[] = [];

    for (const call of state.pendingToolCalls) {
      if (!isAllowedToolName(call.name)) {
        const reason = `Tool "${call.name}" is not in the permitted 8-tool allow-list.`;
        blockedCalls.push({ id: call.id, name: call.name, reason });
        refusalMessages.push(new ToolMessage({ tool_call_id: call.id, content: reason }));
        continue;
      }

      const forbiddenKeys = findForbiddenKeys(call.args);
      if (forbiddenKeys.length > 0) {
        const reason = `Blocked forbidden argument(s): ${forbiddenKeys.join(', ')}.`;
        blockedCalls.push({ id: call.id, name: call.name, reason });
        refusalMessages.push(new ToolMessage({ tool_call_id: call.id, content: reason }));
        continue;
      }

      // The LLM can NEVER directly execute place_order without a verified human approval interrupt.
      if (call.name === 'place_order') {
        const reason =
          'Orders cannot be placed directly by the assistant. Run preview_order and complete explicit human approval first.';
        blockedCalls.push({ id: call.id, name: call.name, reason });
        refusalMessages.push(new ToolMessage({ tool_call_id: call.id, content: reason }));
        continue;
      }

      if (call.name === 'search_restaurants' || call.name === 'get_menu') {
        const dietError = checkDietConflict(state.userProfileSummary, call.args);
        if (dietError) {
          blockedCalls.push({ id: call.id, name: call.name, reason: dietError });
          refusalMessages.push(new ToolMessage({ tool_call_id: call.id, content: dietError }));
          continue;
        }
      }

      allowedCalls.push(call);
    }

    return {
      pendingToolCalls: allowedCalls,
      safetyDecision: {
        allowed: allowedCalls.length > 0,
        blockedCalls,
        suspiciousContentFlagged,
      },
      messages: refusalMessages,
    };
  };

  const executeToolsNode = async (state: GenieAgentState): Promise<GenieAgentStateUpdate> => {
    const runCtx = getTrustedRunContext();
    if (!runCtx?.user?.id) {
      throw new UnauthorizedException('Trusted authenticated user context is required');
    }

    const toolMessages: ToolMessage[] = [];
    let pendingPreview: PendingOrderApprovalSummary | null = state.pendingPreview;

    for (const call of state.pendingToolCalls) {
      if (!isAllowedToolName(call.name)) {
        continue;
      }

      try {
        const trustedToolCtx = {
          user: runCtx.user,
          accessToken: runCtx.accessToken,
          idempotencyKey: runCtx.idempotencyKey,
          onPreviewTokenIssued: runCtx.onPreviewTokenIssued,
        };

        let result: unknown;
        switch (call.name) {
          case 'search_restaurants':
            result = await deps.toolPort.search_restaurants(call.args as never, trustedToolCtx);
            break;
          case 'get_menu':
            result = await deps.toolPort.get_menu(call.args as never, trustedToolCtx);
            break;
          case 'add_to_cart':
            result = await deps.toolPort.add_to_cart(call.args as never, trustedToolCtx);
            break;
          case 'view_cart':
            result = await deps.toolPort.view_cart(call.args as never, trustedToolCtx);
            break;
          case 'preview_order': {
            const preview = await deps.toolPort.preview_order(
              call.args as never,
              trustedToolCtx,
            );
            pendingPreview = toPendingPreviewSummary(preview);
            result = preview;
            break;
          }
          case 'track_order':
            result = await deps.toolPort.track_order(call.args as never, trustedToolCtx);
            break;
          case 'cancel_order':
            result = await deps.toolPort.cancel_order(call.args as never, trustedToolCtx);
            break;
          case 'place_order':
            throw new UnauthorizedException(
              'Direct place_order tool execution is forbidden outside finalize_order',
            );
        }

        toolMessages.push(
          new ToolMessage({
            tool_call_id: call.id,
            content: serializeSafeToolOutput(result),
          }),
        );
      } catch (err: unknown) {
        toolMessages.push(
          new ToolMessage({
            tool_call_id: call.id,
            content: JSON.stringify({ error: safeErrorMessage(err) }),
          }),
        );
      }
    }

    return {
      pendingToolCalls: [],
      pendingPreview,
      messages: toolMessages,
    };
  };

  const approvalInterruptNode = async (
    state: GenieAgentState,
  ): Promise<GenieAgentStateUpdate> => {
    const preview = state.pendingPreview;
    if (!preview) {
      return {
        approvalOutcome: { decision: 'rejected', reason: 'Missing pending order preview' },
        messages: [new AIMessage('No pending order preview is available for approval.')],
      };
    }

    // Pause graph execution with a token-free approval request.
    const rawResume = interrupt({
      type: 'ORDER_APPROVAL_REQUIRED',
      confirmationId: preview.confirmationId,
      expiresAt: preview.expiresAt,
      restaurantId: preview.restaurantId,
      restaurantName: preview.restaurantName,
      itemCount: preview.itemCount,
      totalAmountPaise: preview.totalAmountPaise,
      totalAmountInr: preview.totalAmountInr,
      requiresHighValueAck: preview.requiresHighValueAck,
      message: preview.requiresHighValueAck
        ? 'Order exceeds ₹2,000. Explicit approval and high-value reconfirmation are required.'
        : 'Explicit user approval is required before placing this order.',
    }) as Partial<ApprovalResumePayload> | undefined;

    if (new Date(preview.expiresAt).getTime() <= Date.now()) {
      return {
        pendingPreview: null,
        approvalOutcome: {
          decision: 'expired',
          confirmationId: preview.confirmationId,
          reason: 'Order confirmation expired before approval completed.',
        },
        messages: [
          new AIMessage('Your order confirmation expired. Please request a fresh order preview.'),
        ],
      };
    }

    if (!rawResume || rawResume.decision !== 'approved') {
      return {
        pendingPreview: null,
        approvalOutcome: {
          decision: 'rejected',
          confirmationId: preview.confirmationId,
          reason: rawResume?.reason ?? 'Order cancelled by user.',
        },
        messages: [new AIMessage('Okay, I have not placed your order.')],
      };
    }

    if (preview.requiresHighValueAck && rawResume.highValueAcknowledged !== true) {
      return {
        pendingPreview: null,
        approvalOutcome: {
          decision: 'rejected',
          confirmationId: preview.confirmationId,
          highValueAcknowledged: false,
          reason: 'High-value reconfirmation above ₹2,000 was not completed.',
        },
        messages: [
          new AIMessage(
            'Orders exceeding ₹2,000 require explicit second confirmation. Your order was not placed.',
          ),
        ],
      };
    }

    return {
      approvalOutcome: {
        decision: 'approved',
        confirmationId: preview.confirmationId,
        highValueAcknowledged: rawResume.highValueAcknowledged === true,
      },
    };
  };

  const finalizeOrderNode = async (state: GenieAgentState): Promise<GenieAgentStateUpdate> => {
    const runCtx = getTrustedRunContext();
    if (!runCtx?.user?.id) {
      throw new UnauthorizedException('Trusted authenticated user context is required');
    }

    const preview = state.pendingPreview;
    const outcome = state.approvalOutcome;
    if (!preview || !outcome || outcome.decision !== 'approved') {
      return {
        pendingPreview: null,
        messages: [new AIMessage('Order cannot be finalized without verified approval.')],
      };
    }

    // approvalToken MUST arrive exclusively from trusted AsyncLocalStorage runtime context.
    const approvalToken =
      typeof runCtx.approvalToken === 'string' ? runCtx.approvalToken.trim() : '';
    if (
      approvalToken.length < MIN_APPROVAL_TOKEN_LENGTH ||
      approvalToken.length > MAX_APPROVAL_TOKEN_LENGTH
    ) {
      return {
        pendingPreview: null,
        error: 'MISSING_APPROVAL_TOKEN',
        messages: [
          new AIMessage(
            'Verified human approval credentials are missing. Please approve the order through the confirmation screen before retrying.',
          ),
        ],
      };
    }

    try {
      const placed = await deps.toolPort.place_order(
        {
          confirmationId: preview.confirmationId,
          idempotencyKey: runCtx.idempotencyKey,
        },
        {
          user: runCtx.user,
          accessToken: runCtx.accessToken,
          approvalToken,
          idempotencyKey: runCtx.idempotencyKey,
        },
      );

      return {
        pendingPreview: null,
        finalOrderSummary: {
          orderId: placed.order.id,
          orderNumber: placed.order.orderNumber,
          status: placed.order.status,
          totalAmountPaise: placed.order.totalAmountPaise,
          totalAmountInr: placed.order.totalAmountInr,
        },
        error: null,
        messages: [
          new AIMessage(
            `Order ${placed.order.orderNumber} has been placed (status: ${placed.order.status}, total: ₹${placed.order.totalAmountInr.toFixed(2)}).`,
          ),
        ],
      };
    } catch (err: unknown) {
      const msg = safeErrorMessage(err);
      return {
        pendingPreview: null,
        error: msg,
        messages: [new AIMessage(msg)],
      };
    }
  };

  const graph = new StateGraph(GenieAgentStateAnnotation)
    .addNode('load_context', loadContextNode)
    .addNode('plan_or_respond', planOrRespondNode)
    .addNode('validate_safety_guard', validateSafetyGuardNode)
    .addNode('execute_tools', executeToolsNode)
    .addNode('approval_interrupt', approvalInterruptNode)
    .addNode('finalize_order', finalizeOrderNode)
    .addEdge(START, 'load_context')
    .addEdge('load_context', 'plan_or_respond')
    .addConditionalEdges('plan_or_respond', (state) => {
      return state.pendingToolCalls.length > 0 ? 'validate_safety_guard' : END;
    })
    .addConditionalEdges('validate_safety_guard', (state) => {
      if (state.pendingToolCalls.length > 0) {
        return 'execute_tools';
      }
      const effectiveMaxSteps = state.maxSteps > 0 ? state.maxSteps : defaultMaxSteps;
      return state.stepCount >= effectiveMaxSteps ? END : 'plan_or_respond';
    })
    .addConditionalEdges('execute_tools', (state) => {
      if (state.pendingPreview) {
        return 'approval_interrupt';
      }
      const effectiveMaxSteps = state.maxSteps > 0 ? state.maxSteps : defaultMaxSteps;
      return state.stepCount >= effectiveMaxSteps ? END : 'plan_or_respond';
    })
    .addConditionalEdges('approval_interrupt', (state) => {
      return state.approvalOutcome?.decision === 'approved' ? 'finalize_order' : END;
    })
    .addEdge('finalize_order', END);

  return graph.compile({ checkpointer: deps.checkpointer });
}
