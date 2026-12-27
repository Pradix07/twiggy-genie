import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/bff/session-cookie';
import { WEB_CONFIG } from '@/lib/env';

export async function GET() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return NextResponse.json({ authenticated: false, user: null, profile: null }, { status: 401 });
  }

  try {
    const res = await fetch(`${WEB_CONFIG.apiBaseUrl}/auth/me`, {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
    });

    if (!res.ok) {
      return NextResponse.json({ authenticated: false, user: null, profile: null }, { status: 401 });
    }

    const data = await res.json();
    return NextResponse.json({ authenticated: true, user: data.user, profile: data.profile });
  } catch {
    return NextResponse.json({ message: 'Unable to reach auth service' }, { status: 502 });
  }
}
