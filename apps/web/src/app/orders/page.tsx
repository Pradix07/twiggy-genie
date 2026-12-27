'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { LinkButton } from '@/components/ui/button';
import { BffApiError, bffFetch } from '@/lib/bff-client';
import { formatPaiseToInr } from '@/lib/format';

interface OrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  restaurantId: string;
  totalAmountPaise: number;
  restaurant?: { name: string; city: string };
  placedAt: string;
  items: Array<{ id: string; quantity: number; dishNameSnapshot: string }>;
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauth, setUnauth] = useState(false);

  useEffect(() => {
    let active = true;
    bffFetch<{ items: OrderSummary[] }>('/api/proxy/orders?page=1&limit=30')
      .then((res) => {
        if (active) setOrders(res.items ?? []);
      })
      .catch((err) => {
        if (active && err instanceof BffApiError && err.status === 401) setUnauth(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <div className="mx-auto max-w-4xl px-6 pt-28 text-sm text-[#8E8277]">Loading orders…</div>;
  }

  if (unauth) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-md flex-col items-center justify-center px-6 pt-28 text-center">
        <h1 className="text-2xl font-medium text-[#F2EEE8]">Sign in to view orders</h1>
        <LinkButton href="/login" className="mt-5">
          Sign In
        </LinkButton>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 pt-28 pb-20">
      <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
        Order History
      </p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8]">Your Orders</h1>

      {orders.length === 0 ? (
        <Card className="mt-6 p-10 text-center">
          <p className="text-sm text-[#8E8277]">You haven&apos;t placed any orders yet.</p>
          <LinkButton href="/restaurants" className="mt-4">
            Browse Restaurants
          </LinkButton>
        </Card>
      ) : (
        <div className="mt-6 space-y-3">
          {orders.map((order) => (
            <Link key={order.id} href={`/orders/${order.id}`} className="block">
              <Card className="flex flex-wrap items-center justify-between gap-4 p-5 transition-colors hover:border-[#C07A58]/50">
                <div>
                  <p className="text-sm font-medium text-[#F2EEE8]">{order.orderNumber}</p>
                  <p className="mt-0.5 text-xs text-[#8E8277]">
                    {order.restaurant?.name ?? order.restaurantId} · {order.items?.length ?? 0}{' '}
                    item(s) · {new Date(order.placedAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant={order.status === 'CANCELLED' ? 'closed' : 'accent'}>
                    {order.status.replace(/_/g, ' ')}
                  </Badge>
                  <span className="text-sm font-medium tabular-nums text-[#F2EEE8]">
                    {formatPaiseToInr(order.totalAmountPaise)}
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
