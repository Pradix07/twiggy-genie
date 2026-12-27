'use client';

import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BffApiError, bffFetch } from '@/lib/bff-client';
import { formatPaiseToInr } from '@/lib/format';

const LIFECYCLE_STEPS = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

interface OrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  restaurantId: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxAmountPaise: number;
  totalAmountPaise: number;
  restaurant?: { name: string; city: string };
  deliveryAddressSnapshot: {
    label?: string;
    line1?: string;
    city?: string;
    postalCode?: string;
  };
  items: Array<{
    id: string;
    dishNameSnapshot: string;
    quantity: number;
    unitPriceSnapshotPaise: number;
    lineTotalPaise: number;
  }>;
  statusHistory: Array<{
    id: string;
    toStatus: string;
    reason: string | null;
    createdAt: string;
  }>;
  placedAt: string;
  cancelReason: string | null;
}

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id;
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    try {
      const data = await bffFetch<OrderDetail>(`/api/proxy/orders/${orderId}`);
      setOrder(data);
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Unable to load order.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const handleCancel = async () => {
    if (!orderId) return;
    setCancelling(true);
    setError(null);
    try {
      await bffFetch(`/api/proxy/orders/${orderId}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled by customer before dispatch' },
      });
      await loadOrder();
    } catch (err) {
      setError(err instanceof BffApiError ? err.message : 'Cancellation not permitted.');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return <div className="mx-auto max-w-4xl px-6 pt-28 text-sm text-[#8E8277]">Loading…</div>;
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-4xl px-6 pt-28">
        <p className="text-sm text-red-300">{error ?? 'Order not found.'}</p>
        <Link href="/orders" className="mt-3 inline-block text-xs text-[#C07A58] hover:underline">
          ← Back to orders
        </Link>
      </div>
    );
  }

  const currentIdx = LIFECYCLE_STEPS.indexOf(order.status as (typeof LIFECYCLE_STEPS)[number]);
  const canCancel =
    order.status === 'PLACED' || order.status === 'ACCEPTED' || order.status === 'PREPARING';

  return (
    <div className="mx-auto max-w-4xl px-6 pt-28 pb-20">
      <Link
        href="/orders"
        className="inline-flex items-center gap-1.5 text-xs text-[#8E8277] hover:text-[#F2EEE8]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to orders
      </Link>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
            Order Tracking
          </p>
          <h1 className="mt-1.5 text-3xl font-medium tracking-tight text-[#F2EEE8]">
            {order.orderNumber}
          </h1>
          <p className="mt-1 text-sm text-[#8E8277]">
            {order.restaurant
              ? `${order.restaurant.name} · ${order.restaurant.city}`
              : `Restaurant ${order.restaurantId}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant={order.status === 'CANCELLED' ? 'closed' : 'accent'}>
            {order.status.replace(/_/g, ' ')}
          </Badge>
          {canCancel ? (
            <Button variant="outline" size="sm" disabled={cancelling} onClick={handleCancel}>
              {cancelling ? 'Cancelling…' : 'Cancel Order'}
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="mt-4 rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
          {error}
        </div>
      ) : null}

      {/* Lifecycle Timeline */}
      <Card className="mt-6 p-6">
        {order.status === 'CANCELLED' ? (
          <div className="flex items-center gap-3 text-red-300">
            <XCircle className="h-5 w-5" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">Order Cancelled</p>
              <p className="text-xs text-[#8E8277]">{order.cancelReason ?? 'No reason recorded.'}</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            {LIFECYCLE_STEPS.map((step, idx) => {
              const reached = idx <= currentIdx;
              return (
                <div key={step} className="flex flex-col gap-1.5">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs ${
                      reached
                        ? 'border-[#C07A58] bg-[#C07A58] text-[#15120F]'
                        : 'border-[rgba(242,238,232,0.18)] text-[#8E8277]'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <p
                    className={`text-[10px] font-medium uppercase tracking-wider ${
                      reached ? 'text-[#F2EEE8]' : 'text-[#8E8277]'
                    }`}
                  >
                    {step.replace(/_/g, ' ')}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-sm font-medium text-[#F2EEE8]">Items</h2>
          <div className="mt-3 space-y-2 text-xs text-[#8E8277]">
            {order.items.map((item) => (
              <div key={item.id} className="flex justify-between">
                <span>
                  {item.quantity} × {item.dishNameSnapshot}
                </span>
                <span className="tabular-nums text-[#F2EEE8]">
                  {formatPaiseToInr(item.lineTotalPaise)}
                </span>
              </div>
            ))}
            <div className="flex justify-between border-t border-[rgba(242,238,232,0.14)] pt-2 text-sm font-medium text-[#F2EEE8]">
              <span>Total</span>
              <span className="tabular-nums">{formatPaiseToInr(order.totalAmountPaise)}</span>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-medium text-[#F2EEE8]">Delivery Address</h2>
          <p className="mt-2 text-xs text-[#8E8277]">
            {order.deliveryAddressSnapshot.label ?? 'Address'}:{' '}
            {order.deliveryAddressSnapshot.line1 ?? ''}, {order.deliveryAddressSnapshot.city ?? ''}{' '}
            {order.deliveryAddressSnapshot.postalCode ?? ''}
          </p>
          <p className="mt-4 text-[11px] text-[#8E8277]/80">
            Simulated food commerce fulfillment — no real payment card is charged.
          </p>
        </Card>
      </div>
    </div>
  );
}
