import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { MessageRole, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

const SECRET_TOKEN_KEY_PATTERN =
  /("(?:previewToken|approvalToken|tokenHash|approvalTokenHash|passwordHash|DATABASE_URL|OPENAI_API_KEY)"\s*:\s*")([^"]*)(")/gi;
const BEARER_PATTERN = /\bBearer\s+[^\s"']+/gi;
const API_KEY_PATTERN = /\bsk-[A-Za-z0-9_-]{12,}\b/g;

/**
 * Redacts accidental token/secret fields before persisting ordinary Conversation/Message text.
 */
export function redactMessageContent(content: string): string {
  return content
    .replace(SECRET_TOKEN_KEY_PATTERN, '$1[REDACTED]$3')
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(API_KEY_PATTERN, '[REDACTED_API_KEY]');
}

function redactMetadata(metadata?: Record<string, unknown>): Prisma.InputJsonValue | undefined {
  if (!metadata) {
    return undefined;
  }
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (/token|password|secret|authorization|apikey|api_key/i.test(key)) {
      safe[key] = '[REDACTED]';
    } else {
      safe[key] = value;
    }
  }
  return safe as Prisma.InputJsonValue;
}

export interface ThreadSummary {
  id: string;
  threadId: string;
  title: string | null;
  status: string;
  activeCartId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PersistedMessageSummary {
  id: string;
  role: MessageRole;
  content: string;
  toolName: string | null;
  toolCallId: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

/**
 * Thin persistence helper over existing Conversation and Message Prisma models.
 * Zero schema changes required. Strictly enforces thread ownership per user,
 * returning 404 NotFoundException on cross-user access to prevent enumeration.
 */
@Injectable()
export class ConversationStoreService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async createThread(userId: string, title?: string): Promise<ThreadSummary> {
    const threadId = randomUUID();
    const cleanedTitle = title?.trim();
    return this.prisma.conversation.create({
      data: {
        userId,
        threadId,
        title: cleanedTitle ? cleanedTitle.slice(0, 120) : null,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        threadId: true,
        title: true,
        status: true,
        activeCartId: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listThreads(
    userId: string,
    page = 1,
    limit = 20,
  ): Promise<{ items: ThreadSummary[]; page: number; limit: number; total: number }> {
    const safePage = Math.max(1, Math.trunc(page));
    const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit)));

    const [items, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where: { userId },
        select: {
          id: true,
          threadId: true,
          title: true,
          status: true,
          activeCartId: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
      this.prisma.conversation.count({ where: { userId } }),
    ]);

    return { items, page: safePage, limit: safeLimit, total };
  }

  async getOwnedThread(userId: string, threadId: string): Promise<ThreadSummary> {
    const thread = await this.prisma.conversation.findFirst({
      where: { threadId, userId },
      select: {
        id: true,
        threadId: true,
        title: true,
        status: true,
        activeCartId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    // Always return 404 (not 403) when thread does not exist OR belongs to another user.
    if (!thread) {
      throw new NotFoundException('Conversation thread not found');
    }

    return thread;
  }

  async listMessages(
    userId: string,
    threadId: string,
    page = 1,
    limit = 50,
  ): Promise<{
    threadId: string;
    items: PersistedMessageSummary[];
    page: number;
    limit: number;
    total: number;
  }> {
    const thread = await this.getOwnedThread(userId, threadId);
    const safePage = Math.max(1, Math.trunc(page));
    const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit)));

    const [items, total] = await Promise.all([
      this.prisma.message.findMany({
        where: { conversationId: thread.id },
        select: {
          id: true,
          role: true,
          content: true,
          toolName: true,
          toolCallId: true,
          metadata: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
      this.prisma.message.count({ where: { conversationId: thread.id } }),
    ]);

    return {
      threadId: thread.threadId,
      items,
      page: safePage,
      limit: safeLimit,
      total,
    };
  }

  async assertAndGetConversation(
    userId: string,
    threadId: string,
    title?: string,
  ): Promise<{ id: string; threadId: string; userId: string }> {
    const existing = await this.prisma.conversation.findUnique({
      where: { threadId },
      select: { id: true, threadId: true, userId: true },
    });

    if (existing) {
      if (existing.userId !== userId) {
        // Return 404 to avoid leaking existence of other users' threads.
        throw new NotFoundException('Conversation thread not found');
      }
      return existing;
    }

    return this.prisma.conversation.create({
      data: {
        userId,
        threadId,
        title: title?.slice(0, 120) ?? null,
        status: 'ACTIVE',
      },
      select: { id: true, threadId: true, userId: true },
    });
  }

  async appendMessage(
    conversationId: string,
    userId: string,
    payload: {
      role: MessageRole;
      content: string;
      toolName?: string;
      toolCallId?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    const owned = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    if (!owned) {
      throw new NotFoundException('Conversation thread not found');
    }

    await this.prisma.message.create({
      data: {
        conversationId,
        role: payload.role,
        content: redactMessageContent(payload.content),
        toolName: payload.toolName ?? null,
        toolCallId: payload.toolCallId ?? null,
        metadata: redactMetadata(payload.metadata),
      },
    });
  }
}
