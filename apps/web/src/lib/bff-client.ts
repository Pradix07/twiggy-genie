'use client';

export interface BffErrorPayload {
  message?: string | string[];
  code?: string;
  error?: string;
  violations?: Array<{ code: string; message: string; dishId?: string }>;
}

export class BffApiError extends Error {
  readonly status: number;
  readonly payload: BffErrorPayload | null;

  constructor(status: number, message: string, payload: BffErrorPayload | null = null) {
    super(message);
    this.name = 'BffApiError';
    this.status = status;
    this.payload = payload;
  }
}

function extractMessage(payload: BffErrorPayload | null, fallback: string): string {
  if (!payload) return fallback;
  if (Array.isArray(payload.message) && payload.message.length > 0) {
    return payload.message.join(' · ');
  }
  if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
    return payload.message;
  }
  return fallback;
}

export async function bffFetch<T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
  },
): Promise<T> {
  const res = await fetch(path, {
    method: options?.method ?? 'GET',
    headers: {
      ...(options?.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(options?.headers ?? {}),
    },
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    credentials: 'same-origin',
    cache: 'no-store',
  });

  const data = (await res.json().catch(() => null)) as T & BffErrorPayload | null;
  if (!res.ok) {
    throw new BffApiError(
      res.status,
      extractMessage(data, `Request failed (${res.status})`),
      data,
    );
  }
  return data as T;
}

export function generateIdempotencyKey(prefix = 'tg'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}
