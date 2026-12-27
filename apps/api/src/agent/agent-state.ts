import { AsyncLocalStorage } from 'node:async_hooks';
import type { BaseMessage } from '@langchain/core/messages';
import { Annotation, messagesStateReducer } from '@langchain/langgraph';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import type { PreviewTokenSideChannelPayload } from './tools/tool-context.type';

export interface AgentUserProfileSummary {
  dietPreference: string;
  maxSpiceLevel: number | null;
  defaultBudgetPaise: number | null;
  excludedAllergens: string[];
  preferredCity: string | null;
}

export interface PlannedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface SafetyGuardDecision {
  allowed: boolean;
  blockedCalls: Array<{ id: string; name: string; reason: string }>;
  suspiciousContentFlagged: boolean;
}

/**
 * Token-free summary safe to store inside LangGraph checkpoints and interrupt payloads.
 * `previewToken` and `approvalToken` are NEVER present here.
 */
export interface PendingOrderApprovalSummary {
  confirmationId: string;
  expiresAt: string;
  restaurantId: string;
  restaurantName: string;
  itemCount: number;
  totalAmountPaise: number;
  totalAmountInr: number;
  requiresHighValueAck: boolean;
}

export interface ApprovalResumePayload {
  decision: 'approved' | 'rejected' | 'expired';
  confirmationId?: string;
  highValueAcknowledged?: boolean;
  reason?: string;
}

export interface PlacedOrderSummary {
  orderId: string;
  orderNumber: string;
  status: string;
  totalAmountPaise: number;
  totalAmountInr: number;
}

/**
 * Trusted out-of-band runtime context carried via AsyncLocalStorage.
 * Physically impossible to serialize into LangGraph checkpoints, LLM messages,
 * or ordinary Conversation/Message database rows.
 */
export interface GenieTrustedRunContext {
  readonly user: AuthenticatedUser;
  readonly accessToken?: string;
  readonly approvalToken?: string;
  readonly idempotencyKey?: string;
  readonly onPreviewTokenIssued?: (payload: PreviewTokenSideChannelPayload) => void;
}

export const genieRunContextStorage = new AsyncLocalStorage<GenieTrustedRunContext>();

export function getTrustedRunContext(): GenieTrustedRunContext | undefined {
  return genieRunContextStorage.getStore();
}

/**
 * Typed LangGraph state annotation.
 * Security invariant: NEVER store userId, sessionId, email, previewToken, or approvalToken here.
 */
export const GenieAgentStateAnnotation = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  threadId: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => '',
  }),
  stepCount: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  maxSteps: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 8,
  }),
  userProfileSummary: Annotation<AgentUserProfileSummary | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  pendingToolCalls: Annotation<PlannedToolCall[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  safetyDecision: Annotation<SafetyGuardDecision | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  pendingPreview: Annotation<PendingOrderApprovalSummary | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  approvalOutcome: Annotation<ApprovalResumePayload | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  finalOrderSummary: Annotation<PlacedOrderSummary | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  error: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
});

export type GenieAgentState = typeof GenieAgentStateAnnotation.State;
export type GenieAgentStateUpdate = typeof GenieAgentStateAnnotation.Update;
