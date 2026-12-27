import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/bff/session-cookie';
import { WEB_CONFIG } from '@/lib/env';

const ALLOWED_PREFIXES = new Set([
  'users',
  'addresses',
  'cart',
  'orders',
  'agent',
  'groups',
  'suggestions',
  'restaurants',
]);

async function forward(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (!path || path.length === 0) {
    return NextResponse.json({ message: 'Missing target path' }, { status: 400 });
  }
  const root = path[0];
  if (!ALLOWED_PREFIXES.has(root) || path.some((seg) => seg === '..' || seg.includes('\\'))) {
    return NextResponse.json({ message: 'Path not permitted' }, { status: 403 });
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const incomingUrl = new URL(request.url);
  const targetUrl = `${WEB_CONFIG.apiBaseUrl}/${path.map(encodeURIComponent).join('/')}${incomingUrl.search}`;

  const headers: Record<string, string> = {};
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const contentType = request.headers.get('content-type');
  if (contentType) {
    headers['content-type'] = contentType;
  }
  const idempotencyKey = request.headers.get('idempotency-key');
  if (idempotencyKey) {
    headers['idempotency-key'] = idempotencyKey;
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD' && method !== 'DELETE';
  const bodyText = hasBody ? await request.text() : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body: bodyText && bodyText.length > 0 ? bodyText : undefined,
      cache: 'no-store',
    });

    const text = await upstream.text();
    const resContentType = upstream.headers.get('content-type') ?? 'application/json';
    return new NextResponse(text, {
      status: upstream.status,
      headers: { 'content-type': resContentType },
    });
  } catch {
    return NextResponse.json({ message: 'Upstream API unreachable' }, { status: 502 });
  }
}

export { forward as GET, forward as POST, forward as PATCH, forward as PUT, forward as DELETE };
