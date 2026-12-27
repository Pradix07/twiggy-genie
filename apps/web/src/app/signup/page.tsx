'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { BffApiError, bffFetch } from '@/lib/bff-client';

export default function SignupPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (displayName.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    if (password.length < 12) {
      setError('Password must be at least 12 characters long.');
      return;
    }

    setLoading(true);
    try {
      await bffFetch('/api/auth/register', {
        method: 'POST',
        body: {
          displayName: displayName.trim(),
          email: email.trim(),
          password,
        },
      });
      router.push('/profile');
      router.refresh();
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Unable to create account right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-120px)] max-w-md flex-col justify-center px-6 pt-28 pb-20">
      <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
        Join Twiggy Genie
      </p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8]">Create account</h1>
      <p className="mt-2 text-sm text-[#8E8277]">
        Configure your diet, allergens, spice level, and delivery addresses safely.
      </p>

      <Card className="mt-6 p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            id="signup-name"
            label="Display name"
            required
            maxLength={80}
            placeholder="e.g. Aarav"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <Input
            id="signup-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            id="signup-password"
            label="Password (12+ characters)"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={256}
            placeholder="At least 12 characters"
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
            {loading ? 'Creating account…' : 'Create Account'}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-[#8E8277]">
          Already registered?{' '}
          <Link href="/login" className="text-[#C07A58] hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
