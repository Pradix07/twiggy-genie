'use client';

import { MapPin, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { BffApiError, bffFetch } from '@/lib/bff-client';
import type { AllergenSummary } from '@/lib/types';

interface ProfileData {
  displayName: string;
  preferredCity: string | null;
  dietPreference: 'ANY' | 'VEG' | 'NONVEG' | 'EGG' | 'JAIN';
  maxSpiceLevel: number | null;
  defaultBudgetPaise: number | null;
  excludedAllergens: string[];
}

interface AddressData {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string;
  postalCode: string;
  isDefault: boolean;
}

const DIETS = ['ANY', 'VEG', 'NONVEG', 'EGG', 'JAIN'] as const;

export default function ProfilePage() {
  const [unauth, setUnauth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [allergens, setAllergens] = useState<AllergenSummary[]>([]);
  const [addresses, setAddresses] = useState<AddressData[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [preferredCity, setPreferredCity] = useState('');
  const [diet, setDiet] = useState<ProfileData['dietPreference']>('ANY');
  const [maxSpice, setMaxSpice] = useState<string>('');
  const [budgetInr, setBudgetInr] = useState<string>('');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [newLabel, setNewLabel] = useState('Home');
  const [newLine1, setNewLine1] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newPostal, setNewPostal] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, allRes, addrRes] = await Promise.all([
        bffFetch<{ profile: ProfileData }>('/api/auth/me'),
        bffFetch<AllergenSummary[]>('/api/proxy/restaurants/allergens').catch(() => []),
        bffFetch<AddressData[]>('/api/proxy/addresses').catch(() => []),
      ]);
      const p = meRes.profile;
      if (p) {
        setDisplayName(p.displayName);
        setPreferredCity(p.preferredCity ?? '');
        setDiet(p.dietPreference);
        setMaxSpice(p.maxSpiceLevel !== null ? String(p.maxSpiceLevel) : '');
        setBudgetInr(
          p.defaultBudgetPaise !== null ? String(Math.round(p.defaultBudgetPaise / 100)) : '',
        );
        setExcluded(p.excludedAllergens ?? []);
      }
      setAllergens(allRes);
      setAddresses(addrRes);
    } catch {
      setUnauth(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleAllergen = (id: string) => {
    setExcluded((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await bffFetch('/api/proxy/users/me/profile', {
        method: 'PATCH',
        body: {
          displayName: displayName.trim(),
          preferredCity: preferredCity.trim() || null,
          dietPreference: diet,
          maxSpiceLevel: maxSpice === '' ? null : Number(maxSpice),
          defaultBudgetPaise: budgetInr === '' ? null : Math.round(Number(budgetInr) * 100),
          excludedAllergens: excluded,
        },
      });
      setStatusMsg('Dietary preferences saved.');
    } catch (err) {
      setErrMsg(err instanceof BffApiError ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const addAddress = async (e: FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await bffFetch('/api/proxy/addresses', {
        method: 'POST',
        body: {
          label: newLabel.trim(),
          line1: newLine1.trim(),
          city: newCity.trim(),
          postalCode: newPostal.trim(),
        },
      });
      setNewLine1('');
      setNewCity('');
      setNewPostal('');
      setStatusMsg('Delivery address added.');
      await loadAll();
    } catch (err) {
      setErrMsg(err instanceof BffApiError ? err.message : 'Failed to add address.');
    }
  };

  const setDefault = async (id: string) => {
    setErrMsg(null);
    try {
      await bffFetch(`/api/proxy/addresses/${id}/default`, { method: 'PATCH' });
      await loadAll();
    } catch (err) {
      setErrMsg(err instanceof BffApiError ? err.message : 'Failed to set default address.');
    }
  };

  const deleteAddress = async (id: string) => {
    setErrMsg(null);
    try {
      await bffFetch(`/api/proxy/addresses/${id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setErrMsg(err instanceof BffApiError ? err.message : 'Unable to delete address.');
    }
  };

  if (loading) {
    return <div className="mx-auto max-w-4xl px-6 pt-28 text-sm text-[#8E8277]">Loading…</div>;
  }

  if (unauth) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-md flex-col items-center justify-center px-6 pt-28 text-center">
        <h1 className="text-2xl font-medium text-[#F2EEE8]">Sign in required</h1>
        <p className="mt-2 text-sm text-[#8E8277]">
          Manage your dietary safety rules and delivery addresses after signing in.
        </p>
        <LinkButton href="/login" className="mt-5">
          Sign In
        </LinkButton>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 pt-28 pb-20">
      <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-[#C07A58]">
        Profile &amp; Safety
      </p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#F2EEE8]">
        Dietary Preferences &amp; Addresses
      </h1>

      {statusMsg ? (
        <div className="mt-4 rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
          {statusMsg}
        </div>
      ) : null}
      {errMsg ? (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-2.5 text-xs text-red-200"
        >
          {errMsg}
        </div>
      ) : null}

      <Card className="mt-6 p-6">
        <form onSubmit={saveProfile} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="prof-name"
              label="Display name"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            <Input
              id="prof-city"
              label="Preferred city"
              placeholder="e.g. Mumbai"
              value={preferredCity}
              onChange={(e) => setPreferredCity(e.target.value)}
            />
            <Input
              id="prof-budget"
              label="Default budget limit (INR)"
              type="number"
              min={50}
              max={100000}
              placeholder="e.g. 500"
              value={budgetInr}
              onChange={(e) => setBudgetInr(e.target.value)}
            />
            <Input
              id="prof-spice"
              label="Max spice level (0–5)"
              type="number"
              min={0}
              max={5}
              placeholder="Leave empty for any"
              value={maxSpice}
              onChange={(e) => setMaxSpice(e.target.value)}
            />
          </div>

          <div>
            <p className="text-xs font-medium tracking-wide text-[#8E8277]">Diet preference</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {DIETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDiet(d)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    diet === d
                      ? 'border-[#C07A58] bg-[#C07A58] text-[#15120F]'
                      : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#F2EEE8] hover:border-[#C07A58]/60'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium tracking-wide text-[#8E8277]">
              Excluded allergens (hard-blocked across solo &amp; group orders)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {allergens.map((a) => {
                const active = excluded.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => toggleAllergen(a.id)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                      active
                        ? 'border-red-500/70 bg-red-950/60 text-red-200'
                        : 'border-[rgba(242,238,232,0.14)] bg-[#15120F] text-[#8E8277] hover:text-[#F2EEE8]'
                    }`}
                  >
                    {active ? `Exclude ${a.displayName}` : a.displayName}
                  </button>
                );
              })}
            </div>
          </div>

          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save Preferences'}
          </Button>
        </form>
      </Card>

      <section className="mt-10">
        <h2 className="flex items-center gap-2 text-lg font-medium text-[#F2EEE8]">
          <MapPin className="h-5 w-5 text-[#C07A58]" aria-hidden="true" />
          Delivery Addresses
        </h2>

        <div className="mt-4 space-y-3">
          {addresses.map((addr) => (
            <Card key={addr.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-[#F2EEE8]">{addr.label}</p>
                  {addr.isDefault ? <Badge variant="accent">Default</Badge> : null}
                </div>
                <p className="mt-1 text-xs text-[#8E8277]">
                  {addr.line1}
                  {addr.line2 ? `, ${addr.line2}` : ''}, {addr.city} — {addr.postalCode}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!addr.isDefault ? (
                  <Button variant="outline" size="sm" onClick={() => setDefault(addr.id)}>
                    Set Default
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => deleteAddress(addr.id)}
                  aria-label={`Delete ${addr.label}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </Card>
          ))}
        </div>

        <Card className="mt-4 p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium text-[#F2EEE8]">
            <Plus className="h-4 w-4 text-[#C07A58]" aria-hidden="true" />
            Add new address
          </h3>
          <form onSubmit={addAddress} className="mt-4 grid gap-3 sm:grid-cols-2">
            <Input
              id="addr-label"
              label="Label"
              required
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
            />
            <Input
              id="addr-line1"
              label="Street address"
              required
              placeholder="12 Marine Drive"
              value={newLine1}
              onChange={(e) => setNewLine1(e.target.value)}
            />
            <Input
              id="addr-city"
              label="City"
              required
              placeholder="Mumbai"
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
            />
            <Input
              id="addr-postal"
              label="Postal code"
              required
              placeholder="400001"
              value={newPostal}
              onChange={(e) => setNewPostal(e.target.value)}
            />
            <div className="sm:col-span-2">
              <Button type="submit" size="sm">
                Add Address
              </Button>
            </div>
          </form>
        </Card>
      </section>
    </div>
  );
}
