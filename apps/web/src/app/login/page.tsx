'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { BffApiError, bffFetch } from '@/lib/bff-client';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || password.length < 12) {
      setError('Enter a valid email and your password (at least 12 characters).');
      return;
    }

    setLoading(true);
    try {
      await bffFetch('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-120px)] max-w-md flex-col justify-center px-6 pt-28 pb-20">
      <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
        Account Access
      </p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8]">Sign in</h1>
      <p className="mt-2 text-sm text-[#8E8277]">
        Your session uses an HttpOnly cookie — bearer tokens are never exposed to browser storage.
      </p>

      <Card className="mt-6 p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            id="login-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            id="login-password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            minLength={12}
            maxLength={256}
            placeholder="Minimum 12 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-red-800/60 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200"
            >
              {error}
            </div>
          ) : null}

          <Button type="submit" disabled={loading} className="w-full">
            {loading ? 'Signing in…' : 'Sign In'}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-[#8E8277]">
          New to Twiggy Genie?{' '}
          <Link href="/signup" className="text-[#C07A58] hover:underline">
            Create an account
          </Link>
        </p>
      </Card>
    </div>
  );
}
