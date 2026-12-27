import { UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user.type';

/**
 * Trusted server-side notification payload emitted when `preview_order` creates
 * a confirmation. Delivered ONLY to the host runtime / human UI side-channel,
 * never returned to the LLM.
 */
export interface PreviewTokenSideChannelPayload {
  confirmationId: string;
  previewToken: string;
  expiresAt: Date;
  requiresHighValueAck: boolean;
  totalAmountPaise: number;
}

/**
 * Trusted runtime context supplied exclusively by the authenticated backend
 * orchestrator — NEVER derived from LLM tool arguments.
 */
export interface TrustedToolContext {
  readonly user?: AuthenticatedUser;
  /**
   * Ephemeral bearer token from the validated incoming HTTP Authorization header,
   * kept strictly in-memory (AsyncLocalStorage) to forward to the remote MCP server.
   * NEVER logged, NEVER persisted in checkpoints/messages, NEVER exposed to the LLM.
   */
  readonly accessToken?: string;
  /**
   * Server-verified approval token issued by the human-only HTTP endpoint
   * (`POST /orders/confirmations/:id/approve`). Never accepted in LLM args.
   */
  readonly approvalToken?: string;
  /**
   * Optional Idempotency-Key provided by the host runtime when invoking `place_order`.
   */
  readonly idempotencyKey?: string;
  /**
   * Optional trusted host callback to capture `previewToken` out-of-band
   * for the human-approval UI / LangGraph interrupt payload without exposing it to the LLM.
   */
  readonly onPreviewTokenIssued?: (payload: PreviewTokenSideChannelPayload) => void;
}

/**
 * Extracts a verified AuthenticatedUser from trusted runtime context.
 * Throws UnauthorizedException if missing or malformed.
 */
export function requireTrustedUser(context?: TrustedToolContext): AuthenticatedUser {
  const user = context?.user;
  if (!user || typeof user.id !== 'string' || user.id.trim().length === 0) {
    throw new UnauthorizedException('Authenticated user context is required');
  }
  return user;
}
