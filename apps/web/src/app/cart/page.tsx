'use client';

import { ShieldCheck, Trash2, AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BffApiError, bffFetch, generateIdempotencyKey } from '@/lib/bff-client';
import { formatPaiseToInr } from '@/lib/format';

interface CartItem {
  id: string;
  dishId: string;
  name: string;
  vegType: string;
  quantity: number;
  unitPriceSnapshotPaise: number;
  currentPricePaise: number;
  priceChanged: boolean;
  lineTotalPaise: number;
  isAvailable: boolean;
}

interface CartData {
  id: string | null;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    availability: { isOrderable: boolean };
  } | null;
  items: CartItem[];
  itemCount: number;
  subtotalPaise: number;
  priceChangedAny: boolean;
}

interface AddressData {
  id: string;
  label: string;
  line1: string;
  city: string;
  postalCode: string;
  isDefault: boolean;
}

interface PreviewResponse {
  confirmationId: string;
  previewToken: string;
  expiresAt: string;
  requiresHighValueAck: boolean;
  pricing: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxAmountPaise: number;
    totalAmountPaise: number;
    totalAmountInr: number;
  };
}

export default function CartPage() {
  const router = useRouter();
  const [unauth, setUnauth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<CartData | null>(null);
  const [addresses, setAddresses] = useState<AddressData[]>([]);
  const [addressId, setAddressId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Order Preview & Explicit Human Approval Flow (previewToken/approvalToken stay in React state ONLY)
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [approvalToken, setApprovalToken] = useState<string | null>(null);
  const [showHighValueModal, setShowHighValueModal] = useState(false);
  const [highValueReady, setHighValueReady] = useState(false);

  const loadCart = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, a] = await Promise.all([
        bffFetch<CartData>('/api/proxy/cart'),
        bffFetch<AddressData[]>('/api/proxy/addresses').catch(() => []),
      ]);
      setCart(c);
      setAddresses(a);
      if (!addressId && a.length > 0) {
        const def = a.find((x) => x.isDefault) ?? a[0];
        setAddressId(def.id);
      }
    } catch (err) {
      if (err instanceof BffApiError && err.status === 401) {
        setUnauth(true);
      } else {
        setError(err instanceof BffApiError ? err.message : 'Unable to load cart.');
      }
    } finally {
      setLoading(false);
    }
  }, [addressId]);

  useEffect(() => {
    void loadCart();
  }, [loadCart]);

  const invalidateApproval = () => {
    setPreview(null);
    setApprovalToken(null);
    setShowApproveModal(false);
    setShowHighValueModal(false);
    setHighValueReady(false);
  };

  const updateQty = async (itemId: string, quantity: number) => {
    setError(null);
    invalidateApproval();
    try {
      if (quantity <= 0) {
        await bffFetch(`/api/proxy/cart/items/${itemId}`, { method: 'DELETE' });
      } else {
        await bffFetch(`/api/proxy/cart/items/${itemId}`, {
          method: 'PATCH',
          body: { quantity },
        });
      }
      await loadCart();
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Unable to update item.');
    }
  };

  const clearCart = async () => {
    setError(null);
    invalidateApproval();
    try {
      await bffFetch('/api/proxy/cart', { method: 'DELETE' });
      await loadCart();
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Unable to clear cart.');
    }
  };

  const handlePreview = async () => {
    if (!addressId) {
      setError('Select or create a delivery address before previewing.');
      return;
    }
    setBusy(true);
    setError(null);
    invalidateApproval();
    try {
      const res = await bffFetch<PreviewResponse>('/api/proxy/orders/preview', {
        method: 'POST',
        body: { addressId },
      });
      setPreview(res);
      setShowApproveModal(true);
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Order preview blocked.');
    } finally {
      setBusy(false);
    }
  };

  const handleHumanApprove = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const res = await bffFetch<{ approvalToken: string }>(
        `/api/proxy/orders/confirmations/${preview.confirmationId}/approve`,
        {
          method: 'POST',
          body: {
            previewToken: preview.previewToken,
            expectedTotalPaise: preview.pricing.totalAmountPaise,
          },
        },
      );
      setApprovalToken(res.approvalToken);
      setShowApproveModal(false);
      if (preview.requiresHighValueAck) {
        setShowHighValueModal(true);
      } else {
        await placeOrderWithToken(preview, res.approvalToken);
      }
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleHighValueConfirm = async () => {
    if (!preview || !approvalToken) return;
    setBusy(true);
    setError(null);
    try {
      await bffFetch(`/api/proxy/orders/confirmations/${preview.confirmationId}/approve-high-value`, {
        method: 'POST',
        body: {
          approvalToken,
          expectedTotalPaise: preview.pricing.totalAmountPaise,
        },
      });
      setHighValueReady(true);
      setShowHighValueModal(false);
      await placeOrderWithToken(preview, approvalToken);
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'High-value confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const placeOrderWithToken = async (prev: PreviewResponse, aToken: string) => {
    const order = await bffFetch<{ id: string }>('/api/proxy/orders', {
      method: 'POST',
      headers: { 'idempotency-key': generateIdempotencyKey('web-order') },
      body: {
        confirmationId: prev.confirmationId,
        approvalToken: aToken,
      },
    });
    invalidateApproval();
    router.push(`/orders/${order.id}`);
  };

  if (loading) {
    return <div className="mx-auto max-w-4xl px-6 pt-28 text-sm text-[#8E8277]">Loading cart…</div>;
  }

  if (unauth) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-md flex-col items-center justify-center px-6 pt-28 text-center">
        <h1 className="text-2xl font-medium text-[#F2EEE8]">Sign in to view your cart</h1>
        <LinkButton href="/login" className="mt-5">
          Sign In
        </LinkButton>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 pt-28 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
            Order Checkout
          </p>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8]">Your Cart</h1>
        </div>
        {cart && cart.items.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={clearCart}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear Cart
          </Button>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      ) : null}

      {!cart || cart.items.length === 0 ? (
        <Card className="mt-6 p-10 text-center">
          <p className="text-base font-medium text-[#F2EEE8]">Your cart is empty</p>
          <p className="mt-2 text-sm text-[#8E8277]">
            Explore menus or ask Voice Genie to recommend a dish matching your preferences.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <LinkButton href="/restaurants">Explore Restaurants</LinkButton>
            <LinkButton href="/suggestions" variant="outline">
              Smart Suggestions
            </LinkButton>
          </div>
        </Card>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {cart.restaurant ? (
              <Card className="flex items-center justify-between p-4">
                <div>
                  <p className="text-sm font-medium text-[#F2EEE8]">{cart.restaurant.name}</p>
                  <p className="text-xs text-[#8E8277]">
                    {cart.restaurant.city} · Cart v{cart.version}
                  </p>
                </div>
                <Badge variant={cart.restaurant.availability.isOrderable ? 'open' : 'closed'}>
                  {cart.restaurant.availability.isOrderable ? 'Open' : 'Closed'}
                </Badge>
              </Card>
            ) : null}

            {cart.priceChangedAny ? (
              <div className="flex items-center gap-2 rounded-lg border border-amber-700/60 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                Live prices changed since you added an item. Preview will show the authoritative
                total before you approve.
              </div>
            ) : null}

            {cart.items.map((item) => (
              <Card key={item.id} className="flex items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#F2EEE8]">{item.name}</p>
                  <p className="mt-0.5 text-xs text-[#8E8277]">
                    {formatPaiseToInr(item.unitPriceSnapshotPaise)} each
                    {item.priceChanged
                      ? ` · Live: ${formatPaiseToInr(item.currentPricePaise)}`
                      : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateQty(item.id, item.quantity - 1)}
                    className="h-8 w-8 rounded-full border border-[rgba(242,238,232,0.14)] text-sm text-[#F2EEE8] hover:border-[#C07A58]"
                    aria-label={`Decrease ${item.name}`}
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-sm tabular-nums text-[#F2EEE8]">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateQty(item.id, item.quantity + 1)}
                    className="h-8 w-8 rounded-full border border-[rgba(242,238,232,0.14)] text-sm text-[#F2EEE8] hover:border-[#C07A58]"
                    aria-label={`Increase ${item.name}`}
                  >
                    +
                  </button>
                  <span className="ml-2 w-16 text-right text-sm font-medium tabular-nums text-[#F2EEE8]">
                    {formatPaiseToInr(item.lineTotalPaise)}
                  </span>
                </div>
              </Card>
            ))}
          </div>

          <Card className="h-fit space-y-4 p-5">
            <h2 className="text-base font-medium text-[#F2EEE8]">Summary</h2>
            <div>
              <label htmlFor="cart-address" className="text-xs text-[#8E8277]">
                Delivery Address
              </label>
              {addresses.length === 0 ? (
                <p className="mt-2 text-xs text-[#C07A58]">
                  <Link href="/profile" className="underline">
                    Add a delivery address
                  </Link>{' '}
                  to continue.
                </p>
              ) : (
                <select
                  id="cart-address"
                  value={addressId}
                  onChange={(e) => {
                    setAddressId(e.target.value);
                    invalidateApproval();
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-3 text-xs text-[#F2EEE8]"
                >
                  {addresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} — {a.line1}, {a.city}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="space-y-1.5 border-t border-[rgba(242,238,232,0.14)] pt-3 text-xs text-[#8E8277]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="tabular-nums text-[#F2EEE8]">
                  {formatPaiseToInr(cart.subtotalPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Delivery fee</span>
                <span>₹0</span>
              </div>
              <div className="flex justify-between">
                <span>Taxes</span>
                <span>₹0</span>
              </div>
              <div className="flex justify-between border-t border-[rgba(242,238,232,0.14)] pt-2 text-sm font-medium text-[#F2EEE8]">
                <span>Total</span>
                <span className="tabular-nums">{formatPaiseToInr(cart.subtotalPaise)}</span>
              </div>
            </div>

            <Button
              className="w-full"
              disabled={busy || addresses.length === 0}
              onClick={handlePreview}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {busy ? 'Checking safety…' : 'Preview & Approve Order'}
            </Button>
            <p className="text-[11px] leading-relaxed text-[#8E8277]">
              Orders above ₹2,000 require a second explicit high-value confirmation step.
            </p>
            {highValueReady ? (
              <p className="text-[11px] text-emerald-300">High-value approval verified.</p>
            ) : null}
          </Card>
        </div>
      )}

      {/* Explicit Human Approval Modal */}
      {showApproveModal && preview ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="approve-modal-title"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <Card className="w-full max-w-md space-y-4 p-6">
            <p className="text-[11px] font-medium uppercase tracking-[0.26em] text-[#C07A58]">
              Step 1 · Explicit Human Approval
            </p>
            <h2 id="approve-modal-title" className="text-xl font-medium text-[#F2EEE8]">
              Confirm Order Preview
            </h2>
            <p className="text-xs leading-relaxed text-[#8E8277]">
              Authoritative server total:{' '}
              <strong className="text-[#F2EEE8]">
                {formatPaiseToInr(preview.pricing.totalAmountPaise)}
              </strong>
              . Valid until {new Date(preview.expiresAt).toLocaleTimeString()}.
            </p>
            {preview.requiresHighValueAck ? (
              <div className="rounded-lg border border-amber-700/60 bg-amber-950/35 px-3 py-2 text-xs text-amber-200">
                Total exceeds ₹2,000. A separate high-value confirmation modal will follow.
              </div>
            ) : null}
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="ghost" size="sm" onClick={invalidateApproval}>
                Cancel
              </Button>
              <Button size="sm" disabled={busy} onClick={handleHumanApprove}>
                {busy ? 'Approving…' : 'Approve Preview'}
              </Button>
            </div>
          </Card>
        </div>
      ) : null}

      {/* Separate High-Value (> ₹2,000) Confirmation Modal */}
      {showHighValueModal && preview ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hv-modal-title"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <Card className="w-full max-w-md space-y-4 border-amber-600/50 p-6">
            <p className="text-[11px] font-medium uppercase tracking-[0.26em] text-amber-400">
              Step 2 · High-Value Order Guard (&gt; ₹2,000)
            </p>
            <h2 id="hv-modal-title" className="text-xl font-medium text-[#F2EEE8]">
              Reconfirm {formatPaiseToInr(preview.pricing.totalAmountPaise)}
            </h2>
            <p className="text-xs leading-relaxed text-[#8E8277]">
              This order exceeds the ₹2,000 safety threshold. Confirm explicitly to authorize
              atomic order placement.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="ghost" size="sm" onClick={invalidateApproval}>
                Cancel Order
              </Button>
              <Button size="sm" disabled={busy} onClick={handleHighValueConfirm}>
                {busy ? 'Placing…' : 'Confirm & Place Order'}
              </Button>
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
