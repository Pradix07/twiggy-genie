'use client';

import {
  ArrowRight,
  LogOut,
  Mic,
  PackageCheck,
  ShoppingBag,
  Sparkles,
  User,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { bffFetch } from '@/lib/bff-client';
import { formatPaiseToInr } from '@/lib/format';

interface MeResponse {
  authenticated: boolean;
  user: { id: string; email: string } | null;
  profile: {
    displayName: string;
    dietPreference: string;
    preferredCity: string | null;
    defaultBudgetPaise: number | null;
    excludedAllergens: string[];
  } | null;
}

interface CartSummary {
  itemCount: number;
  subtotalPaise: number;
  restaurant: { name: string } | null;
}

interface OrderRow {
  id: string;
  orderNumber: string;
  status: string;
  restaurantId: string;
  totalAmountPaise: number;
  restaurant?: { name: string };
  placedAt: string;
}

export default function DashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const auth = await bffFetch<MeResponse>('/api/auth/me');
        if (!active) return;
        setMe(auth);
        const [cartRes, ordersRes] = await Promise.allSettled([
          bffFetch<CartSummary>('/api/proxy/cart'),
          bffFetch<{ items: OrderRow[] }>('/api/proxy/orders?page=1&limit=5'),
        ]);
        if (!active) return;
        if (cartRes.status === 'fulfilled') setCart(cartRes.value);
        if (ordersRes.status === 'fulfilled') setOrders(ordersRes.value.items ?? []);
      } catch {
        if (active) setMe({ authenticated: false, user: null, profile: null });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    await bffFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.push('/login');
    router.refresh();
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-6 pt-28 pb-20">
        <Skeleton className="h-10 w-64" />
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      </div>
    );
  }

  if (!me?.authenticated || !me.user) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-6 pt-28 text-center">
        <h1 className="text-3xl font-medium tracking-tight text-[#F2EEE8]">Your Twiggy Genie Hub</h1>
        <p className="mt-3 text-sm text-[#8E8277]">
          Sign in to manage your cart, dietary restrictions, group orders, order tracking, and Voice
          Genie conversations.
        </p>
        <div className="mt-6 flex gap-3">
          <LinkButton href="/login">Sign In</LinkButton>
          <LinkButton href="/signup" variant="outline">
            Create Account
          </LinkButton>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 pt-28 pb-20">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
            Dashboard
          </p>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8] sm:text-4xl">
            Welcome, {me.profile?.displayName ?? me.user.email}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#8E8277]">
            <Badge variant="accent">Diet: {me.profile?.dietPreference ?? 'ANY'}</Badge>
            {me.profile?.preferredCity ? <Badge>{me.profile.preferredCity}</Badge> : null}
            {me.profile?.defaultBudgetPaise ? (
              <Badge>Budget: {formatPaiseToInr(me.profile.defaultBudgetPaise)}</Badge>
            ) : null}
            {(me.profile?.excludedAllergens ?? []).map((a) => (
              <Badge key={a}>No {a}</Badge>
            ))}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={handleLogout}>
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign Out
        </Button>
      </div>

      {/* Quick Actions */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          {
            href: '/voice',
            icon: Mic,
            title: 'Voice Genie',
            desc: 'Order with voice or chat through LangGraph + MCP',
          },
          {
            href: '/restaurants',
            icon: UtensilsCrossed,
            title: 'Restaurants',
            desc: '120 kitchens with live Asia/Kolkata schedules',
          },
          {
            href: '/suggestions',
            icon: Sparkles,
            title: 'Smart Suggestions',
            desc: 'Allergen-safe, budget-aware meal picks',
          },
          {
            href: '/cart',
            icon: ShoppingBag,
            title: `Cart (${cart?.itemCount ?? 0})`,
            desc: cart?.restaurant
              ? `${cart.restaurant.name} · ${formatPaiseToInr(cart.subtotalPaise)}`
              : 'Preview & approve your next order',
          },
          {
            href: '/groups',
            icon: Users,
            title: 'Group Ordering',
            desc: 'Share invite codes with shared allergen safety',
          },
          {
            href: '/profile',
            icon: User,
            title: 'Profile & Addresses',
            desc: 'Diet, allergens, spice limits & delivery addresses',
          },
        ].map(({ href, icon: Icon, title, desc }) => (
          <Link key={href} href={href} className="group block">
            <Card className="flex h-full flex-col justify-between p-5 transition-colors hover:border-[#C07A58]/60">
              <div className="flex items-center justify-between">
                <Icon className="h-5 w-5 text-[#C07A58]" aria-hidden="true" />
                <ArrowRight
                  className="h-4 w-4 text-[#8E8277] transition-transform group-hover:translate-x-1 group-hover:text-[#F2EEE8]"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-5">
                <h2 className="text-base font-medium text-[#F2EEE8]">{title}</h2>
                <p className="mt-1 text-xs text-[#8E8277]">{desc}</p>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      {/* Recent Orders */}
      <section className="mt-12">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-medium text-[#F2EEE8]">
            <PackageCheck className="h-5 w-5 text-[#C07A58]" aria-hidden="true" />
            Recent Orders
          </h2>
          <Link href="/orders" className="text-xs text-[#C07A58] hover:underline">
            View all orders →
          </Link>
        </div>

        {orders.length === 0 ? (
          <Card className="mt-4 p-6 text-sm text-[#8E8277]">
            No orders placed yet. Explore restaurants or try Voice Genie to place your first order.
          </Card>
        ) : (
          <div className="mt-4 space-y-3">
            {orders.map((order) => (
              <Link key={order.id} href={`/orders/${order.id}`} className="block">
                <Card className="flex flex-wrap items-center justify-between gap-4 p-4 transition-colors hover:border-[#C07A58]/50">
                  <div>
                    <p className="text-sm font-medium text-[#F2EEE8]">{order.orderNumber}</p>
                    <p className="text-xs text-[#8E8277]">
                      {order.restaurant?.name ?? `Restaurant ${order.restaurantId}`}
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
      </section>
    </div>
  );
}
