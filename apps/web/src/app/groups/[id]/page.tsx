'use client';

import { Lock, RefreshCw, ShieldAlert, Trash2, Unlock } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BffApiError, bffFetch, generateIdempotencyKey } from '@/lib/bff-client';
import { formatPaiseToInr } from '@/lib/format';

interface GroupDetail {
  id: string;
  status: string;
  isHost: boolean;
  joinCode: string | null;
  restaurant: { id: string; name: string; city: string };
  participants: Array<{
    id: string;
    displayName: string;
    role: string;
    dietPreference: string;
    excludedAllergens: string[];
  }>;
  combinedSafety: {
    excludedAllergens: string[];
    combinedDiet: string;
    strictestSpice: number | null;
  };
  cart: {
    items: Array<{
      id: string;
      dishId: string;
      dishName: string;
      quantity: number;
      lineTotalPaise: number;
      addedByDisplayName: string;
      isMine: boolean;
    }>;
    subtotalPaise: number;
  };
  order: { id: string; orderNumber: string; status: string } | null;
}

interface MenuItemLite {
  id: string;
  name: string;
  vegType: string;
  pricePaise: number;
  allergens: string[];
  isAvailable: boolean;
}

export default function GroupDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const groupId = params?.id;
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [menu, setMenu] = useState<MenuItemLite[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!groupId) return;
    try {
      const g = await bffFetch<GroupDetail>(`/api/proxy/groups/${groupId}`);
      setGroup(g);
      const m = await bffFetch<{ items: MenuItemLite[] }>(
        `/api/proxy/restaurants/${g.restaurant.id}/menu?limit=25`,
      ).catch(() => ({ items: [] }));
      setMenu(m.items ?? []);
    } catch (error) {
      setErr(error instanceof BffApiError ? error.message : 'Unable to load group.');
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (path: string, method: 'POST' | 'DELETE' = 'POST', body?: unknown) => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await bffFetch(path, { method, body });
      await load();
    } catch (error) {
      setErr(error instanceof BffApiError ? error.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleHostCheckout = async () => {
    if (!group) return;
    setBusy(true);
    setErr(null);
    try {
      const addresses = await bffFetch<Array<{ id: string; isDefault: boolean }>>(
        '/api/proxy/addresses',
      );
      if (addresses.length === 0) {
        setErr('Add a delivery address in Profile before placing the group order.');
        return;
      }
      const addr = addresses.find((a) => a.isDefault) ?? addresses[0];
      const preview = await bffFetch<{
        confirmationId: string;
        previewToken: string;
        requiresHighValueAck: boolean;
        totalAmountPaise: number;
      }>(`/api/proxy/groups/${group.id}/preview`, {
        method: 'POST',
        body: { addressId: addr.id },
      });

      const ok = window.confirm(
        `Approve consolidated group order total of ${formatPaiseToInr(preview.totalAmountPaise)}?`,
      );
      if (!ok) return;

      const approved = await bffFetch<{ approvalToken: string }>(
        `/api/proxy/orders/confirmations/${preview.confirmationId}/approve`,
        {
          method: 'POST',
          body: {
            previewToken: preview.previewToken,
            expectedTotalPaise: preview.totalAmountPaise,
          },
        },
      );

      if (preview.requiresHighValueAck) {
        const hvOk = window.confirm(
          `HIGH-VALUE ORDER (> ₹2,000): Confirm again to place ${formatPaiseToInr(preview.totalAmountPaise)}?`,
        );
        if (!hvOk) return;
        await bffFetch(
          `/api/proxy/orders/confirmations/${preview.confirmationId}/approve-high-value`,
          {
            method: 'POST',
            body: {
              approvalToken: approved.approvalToken,
              expectedTotalPaise: preview.totalAmountPaise,
            },
          },
        );
      }

      const order = await bffFetch<{ id: string }>(`/api/proxy/groups/${group.id}/orders`, {
        method: 'POST',
        headers: { 'idempotency-key': generateIdempotencyKey('grp-order') },
        body: {
          confirmationId: preview.confirmationId,
          previewToken: preview.previewToken,
          approvalToken: approved.approvalToken,
        },
      });
      router.push(`/orders/${order.id}`);
    } catch (error) {
      setErr(error instanceof BffApiError ? error.message : 'Group checkout failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!group) {
    return (
      <div className="mx-auto max-w-5xl px-6 pt-28 text-sm text-[#8E8277]">
        {err ?? 'Loading group room…'}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 pt-28 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
            Group Room · {group.status}
          </p>
          <h1 className="mt-1.5 text-3xl font-medium tracking-tight text-[#F2EEE8]">
            {group.restaurant.name}
          </h1>
          <p className="text-xs text-[#8E8277]">{group.restaurant.city}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {group.isHost && group.status === 'OPEN' ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void act(`/api/proxy/groups/${group.id}/rotate-code`)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Rotate Code
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void act(`/api/proxy/groups/${group.id}/lock`)}
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Lock Cart
              </Button>
            </>
          ) : null}
          {group.isHost && group.status === 'LOCKED' ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void act(`/api/proxy/groups/${group.id}/unlock`)}
              >
                <Unlock className="h-3.5 w-3.5" aria-hidden="true" /> Unlock
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void handleHostCheckout()}>
                Approve &amp; Place Group Order
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {group.joinCode ? (
        <Card className="mt-5 flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="text-xs text-[#8E8277]">
            Shareable invite code:{' '}
            <code className="rounded bg-[#15120F] px-2 py-1 text-[#C07A58]">{group.joinCode}</code>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(group.joinCode ?? '');
              setMsg('Invite code copied.');
            }}
          >
            Copy
          </Button>
        </Card>
      ) : null}

      {/* Combined Allergen Safety Banner */}
      <Card className="mt-4 flex flex-wrap items-center gap-2 border-amber-700/40 p-4 text-xs">
        <ShieldAlert className="h-4 w-4 text-[#C07A58]" aria-hidden="true" />
        <span className="text-[#F2EEE8]">Combined group safety:</span>
        <Badge variant="accent">Diet: {group.combinedSafety.combinedDiet}</Badge>
        {group.combinedSafety.excludedAllergens.length > 0 ? (
          group.combinedSafety.excludedAllergens.map((a) => (
            <Badge key={a}>Blocked: {a}</Badge>
          ))
        ) : (
          <span className="text-[#8E8277]">No excluded allergens</span>
        )}
      </Card>

      {msg ? (
        <div className="mt-4 rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200">
          {msg}
        </div>
      ) : null}
      {err ? (
        <div className="mt-4 rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-2 text-xs text-red-200">
          {err}
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="text-sm font-medium text-[#F2EEE8]">Menu ({group.status})</h2>
          <div className="mt-3 space-y-2.5">
            {menu.map((dish) => (
              <div
                key={dish.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[rgba(242,238,232,0.1)] bg-[#15120F] p-3"
              >
                <div>
                  <p className="text-sm text-[#F2EEE8]">{dish.name}</p>
                  <p className="text-[11px] text-[#8E8277]">
                    {formatPaiseToInr(dish.pricePaise)} · {dish.vegType}
                    {dish.allergens.length > 0 ? ` · Allergens: ${dish.allergens.join(', ')}` : ''}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || group.status !== 'OPEN' || !dish.isAvailable}
                  onClick={() =>
                    void act(`/api/proxy/groups/${group.id}/items`, 'POST', {
                      dishId: dish.id,
                      quantity: 1,
                    })
                  }
                >
                  Add
                </Button>
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="text-sm font-medium text-[#F2EEE8]">
              Participants ({group.participants.length})
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-[#8E8277]">
              {group.participants.map((p) => (
                <li key={p.id} className="flex items-center justify-between">
                  <span>
                    {p.displayName}{' '}
                    <span className="text-[#C07A58]">({p.role})</span>
                  </span>
                  <span>{p.dietPreference}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-medium text-[#F2EEE8]">Shared Cart</h2>
            <div className="mt-3 space-y-2 text-xs text-[#8E8277]">
              {group.cart.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[#F2EEE8]">
                      {item.quantity} × {item.dishName}
                    </p>
                    <p className="text-[10px]">by {item.addedByDisplayName}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-[#F2EEE8]">
                      {formatPaiseToInr(item.lineTotalPaise)}
                    </span>
                    {item.isMine && group.status === 'OPEN' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void act(`/api/proxy/groups/${group.id}/items/${item.id}`, 'DELETE')
                        }
                        aria-label={`Remove ${item.dishName}`}
                        className="text-red-300 hover:text-red-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              <div className="flex justify-between border-t border-[rgba(242,238,232,0.14)] pt-2 text-sm font-medium text-[#F2EEE8]">
                <span>Total</span>
                <span className="tabular-nums">{formatPaiseToInr(group.cart.subtotalPaise)}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
