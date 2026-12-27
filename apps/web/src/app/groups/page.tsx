'use client';

import { ArrowRight, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { BffApiError, bffFetch } from '@/lib/bff-client';
import { formatPaiseToInr } from '@/lib/format';

interface GroupSummary {
  id: string;
  status: string;
  isHost: boolean;
  restaurant: { id: string; name: string; city: string };
  participantCount: number;
  itemCount: number;
  subtotalPaise: number;
}

export default function GroupsPage() {
  const router = useRouter();
  const [unauth, setUnauth] = useState(false);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [restaurantId, setRestaurantId] = useState('R001');
  const [joinCode, setJoinCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await bffFetch<GroupSummary[]>('/api/proxy/groups');
      setGroups(list);
    } catch (error) {
      if (error instanceof BffApiError && error.status === 401) setUnauth(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const created = await bffFetch<{ id: string }>('/api/proxy/groups', {
        method: 'POST',
        body: { restaurantId: restaurantId.trim() },
      });
      router.push(`/groups/${created.id}`);
    } catch (error) {
      setErr(error instanceof BffApiError ? error.message : 'Unable to create group order.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const joined = await bffFetch<{ id: string }>('/api/proxy/groups/join', {
        method: 'POST',
        body: { joinCode: joinCode.trim() },
      });
      router.push(`/groups/${joined.id}`);
    } catch (error) {
      setErr(error instanceof BffApiError ? error.message : 'Invalid or expired invite code.');
    } finally {
      setBusy(false);
    }
  };

  if (unauth) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-md flex-col items-center justify-center px-6 pt-28 text-center">
        <Users className="h-8 w-8 text-[#C07A58]" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-medium text-[#F2EEE8]">Group Ordering</h1>
        <p className="mt-2 text-sm text-[#8E8277]">
          Sign in to host a shared group cart with automatic allergen safety across all members.
        </p>
        <LinkButton href="/login" className="mt-5">
          Sign In
        </LinkButton>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 pt-28 pb-20">
      <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
        Shared Carts · Combined Allergen Safety
      </p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8]">Group Ordering</h1>

      {err ? (
        <div className="mt-4 rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
          {err}
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card className="p-6">
          <h2 className="text-base font-medium text-[#F2EEE8]">Start a Group Order</h2>
          <p className="mt-1 text-xs text-[#8E8277]">
            Creates a revocable invitation link and applies every participant&apos;s allergen
            exclusions automatically.
          </p>
          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <Input
              id="grp-rest"
              label="Restaurant ID (e.g. R001–R120)"
              required
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
            />
            <Button type="submit" disabled={busy} className="w-full">
              Create Group Order
            </Button>
          </form>
        </Card>

        <Card className="p-6">
          <h2 className="text-base font-medium text-[#F2EEE8]">Join With Invite Code</h2>
          <p className="mt-1 text-xs text-[#8E8277]">
            Your profile allergens and diet restrictions are applied immediately when you join.
          </p>
          <form onSubmit={handleJoin} className="mt-4 space-y-3">
            <Input
              id="grp-code"
              label="Invitation code"
              required
              placeholder="Paste invite code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={busy} className="w-full">
              Join Group
            </Button>
          </form>
        </Card>
      </div>

      <section className="mt-10">
        <h2 className="text-lg font-medium text-[#F2EEE8]">Your Groups</h2>
        {groups.length === 0 ? (
          <Card className="mt-4 p-6 text-sm text-[#8E8277]">No active group orders yet.</Card>
        ) : (
          <div className="mt-4 space-y-3">
            {groups.map((g) => (
              <Link key={g.id} href={`/groups/${g.id}`} className="block">
                <Card className="flex flex-wrap items-center justify-between gap-4 p-4 transition-colors hover:border-[#C07A58]/60">
                  <div>
                    <p className="text-sm font-medium text-[#F2EEE8]">{g.restaurant.name}</p>
                    <p className="text-xs text-[#8E8277]">
                      {g.participantCount} member(s) · {g.itemCount} item(s) ·{' '}
                      {g.isHost ? 'Host' : 'Member'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="accent">{g.status}</Badge>
                    <span className="text-sm tabular-nums text-[#F2EEE8]">
                      {formatPaiseToInr(g.subtotalPaise)}
                    </span>
                    <ArrowRight className="h-4 w-4 text-[#8E8277]" aria-hidden="true" />
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
