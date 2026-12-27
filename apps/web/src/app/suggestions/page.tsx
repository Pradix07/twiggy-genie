'use client';

import { Cloud, Flame, Plus, Sparkles } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BffApiError, bffFetch } from '@/lib/bff-client';
import { formatPaiseToInr } from '@/lib/format';
import { resolveDishImagePath } from '@/lib/image-manifest';

interface SuggestionItem {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  cuisine: { slug: string; name: string };
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  pricePaise: number;
  prepMinutes: number;
  rating: number;
  reasons: string[];
}

interface SuggestionsResponse {
  context: {
    mealPeriod: string;
    appliedDiet: string;
    excludedAllergens: string[];
    maxBudgetPaise: number | null;
    weather: {
      status: 'live' | 'disabled' | 'unavailable';
      temperatureC: number | null;
      condition: string | null;
    };
  };
  items: SuggestionItem[];
  filteredCandidateCount: number;
}

export default function SuggestionsPage() {
  const [diet, setDiet] = useState('ANY');
  const [budgetInr, setBudgetInr] = useState('');
  const [maxSpice, setMaxSpice] = useState('');
  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    const params = new URLSearchParams({ limit: '12' });
    if (diet !== 'ANY') params.set('diet', diet);
    if (budgetInr.trim()) params.set('maxBudgetInr', budgetInr.trim());
    if (maxSpice.trim()) params.set('maxSpiceLevel', maxSpice.trim());

    try {
      const res = await bffFetch<SuggestionsResponse>(`/api/proxy/suggestions?${params.toString()}`);
      setData(res);
    } catch (error) {
      setErr(error instanceof BffApiError ? error.message : 'Unable to load suggestions.');
    } finally {
      setLoading(false);
    }
  }, [diet, budgetInr, maxSpice]);

  useEffect(() => {
    void load();
  }, [load]);

  const addToCart = async (item: SuggestionItem) => {
    setErr(null);
    setMsg(null);
    try {
      await bffFetch('/api/proxy/cart/items', {
        method: 'POST',
        body: { dishId: item.dishId, quantity: 1 },
      });
      setMsg(`Added "${item.dishName}" from ${item.restaurantName} to your cart.`);
    } catch (error) {
      setErr(
        error instanceof BffApiError
          ? error.status === 401
            ? 'Please sign in first to add items to your cart.'
            : error.message
          : 'Unable to add item.',
      );
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 pt-28 pb-20">
      <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        Deterministic Filtering + Context Ranking
      </p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8] sm:text-4xl">
        Smart Food Suggestions
      </h1>

      <Card className="mt-6 flex flex-wrap items-end gap-4 p-5">
        <div>
          <label htmlFor="sug-diet" className="block text-xs text-[#8E8277]">
            Diet
          </label>
          <select
            id="sug-diet"
            value={diet}
            onChange={(e) => setDiet(e.target.value)}
            className="mt-1.5 h-10 rounded-lg border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-3 text-xs text-[#F2EEE8]"
          >
            <option value="ANY">Profile / Any</option>
            <option value="VEG">Vegetarian</option>
            <option value="JAIN">Jain</option>
            <option value="EGG">Egg / Veg</option>
            <option value="NONVEG">Non-Veg</option>
          </select>
        </div>

        <div>
          <label htmlFor="sug-budget" className="block text-xs text-[#8E8277]">
            Max Budget (₹)
          </label>
          <input
            id="sug-budget"
            type="number"
            min={50}
            placeholder="e.g. 300"
            value={budgetInr}
            onChange={(e) => setBudgetInr(e.target.value)}
            className="mt-1.5 h-10 w-32 rounded-lg border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-3 text-xs text-[#F2EEE8]"
          />
        </div>

        <div>
          <label htmlFor="sug-spice" className="block text-xs text-[#8E8277]">
            Max Spice (0–5)
          </label>
          <input
            id="sug-spice"
            type="number"
            min={0}
            max={5}
            placeholder="Any"
            value={maxSpice}
            onChange={(e) => setMaxSpice(e.target.value)}
            className="mt-1.5 h-10 w-24 rounded-lg border border-[rgba(242,238,232,0.14)] bg-[#15120F] px-3 text-xs text-[#F2EEE8]"
          />
        </div>

        <Button size="sm" onClick={() => void load()} disabled={loading}>
          {loading ? 'Filtering…' : 'Apply Filters'}
        </Button>

        {data ? (
          <div className="ml-auto flex items-center gap-2 text-xs text-[#8E8277]">
            <Cloud className="h-4 w-4 text-[#C07A58]" aria-hidden="true" />
            <span>
              {data.context.weather.status === 'live'
                ? `${data.context.weather.temperatureC}°C · ${data.context.weather.condition}`
                : data.context.weather.status === 'disabled'
                  ? 'Weather disabled'
                  : 'Weather unavailable'}
            </span>
            <span>·</span>
            <span className="capitalize">{data.context.mealPeriod.replace('_', ' ')}</span>
          </div>
        ) : null}
      </Card>

      {msg ? (
        <div className="mt-4 rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
          {msg}
        </div>
      ) : null}
      {err ? (
        <div className="mt-4 rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
          {err}
        </div>
      ) : null}

      {data && data.items.length === 0 ? (
        <Card className="mt-6 p-10 text-center text-sm text-[#8E8277]">
          No open dishes currently match these strict safety &amp; budget filters.
        </Card>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(data?.items ?? []).map((item) => {
            const imgSrc = resolveDishImagePath(item.dishId, item.dishName);
            return (
              <Card key={item.dishId} className="group flex flex-col justify-between overflow-hidden">
                {imgSrc ? (
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#14110E]">
                    <Image
                      src={imgSrc}
                      alt={item.dishName}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
                    />
                  </div>
                ) : null}
                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-base font-medium text-[#F2EEE8]">{item.dishName}</h2>
                        <Link
                          href={`/restaurants/${item.restaurantId}`}
                          className="text-xs text-[#C07A58] hover:underline"
                        >
                          {item.restaurantName} · {item.city}
                        </Link>
                      </div>
                      <span className="text-sm font-medium tabular-nums text-[#F2EEE8]">
                        {formatPaiseToInr(item.pricePaise)}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Badge variant="accent">{item.vegType.toUpperCase()}</Badge>
                      {item.jainFriendly ? <Badge>Jain</Badge> : null}
                      <Badge>
                        <Flame className="h-3 w-3" aria-hidden="true" /> {item.spiceLevel}/5
                      </Badge>
                    </div>

                    <ul className="mt-3 space-y-1 text-xs text-[#8E8277]">
                      {item.reasons.map((r) => (
                        <li key={r}>· {r}</li>
                      ))}
                    </ul>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-4 w-full"
                    onClick={() => void addToCart(item)}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add to Cart
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
