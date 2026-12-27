import { NextResponse } from 'next/server';
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from '@/lib/bff/session-cookie';
import { WEB_CONFIG } from '@/lib/env';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const res = await fetch(`${WEB_CONFIG.apiBaseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({ message: 'Registration failed' }));
    if (!res.ok) {
      return NextResponse.json(data, { status: res.status });
    }

    const accessToken = data.accessToken as string | undefined;
    const expiresAt = data.expiresAt ? new Date(data.expiresAt as string) : undefined;
    if (!accessToken) {
      return NextResponse.json({ message: 'Invalid register response from API' }, { status: 502 });
    }

    const response = NextResponse.json(
      { user: data.user, profile: data.profile, expiresAt: data.expiresAt },
      { status: 201 },
    );
    response.cookies.set(SESSION_COOKIE_NAME, accessToken, getSessionCookieOptions(expiresAt));
    return response;
  } catch {
    return NextResponse.json(
      { message: 'Unable to reach authentication service' },
      { status: 502 },
    );
  }
}
