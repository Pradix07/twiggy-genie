import {
  ArrowRight,
  MapPin,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { RestaurantCard } from '@/components/restaurants/restaurant-card';
import { Button, LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { fetchRestaurants } from '@/lib/api-client';
import { pickUniqueCuisineImages } from '@/lib/format';
import type { RestaurantSummary } from '@/lib/types';

export const dynamic = 'force-dynamic';

const PLATFORM_HIGHLIGHTS = [
  {
    icon: Sparkles,
    title: 'AI Food Assistant',
    subtitle: 'Order, track & refine preferences',
  },
  {
    icon: MapPin,
    title: '120+ Restaurants',
    subtitle: 'Verified schedules & menus',
  },
  {
    icon: UtensilsCrossed,
    title: '3,000+ Dishes',
    subtitle: 'Allergen & spice aware',
  },
  {
    icon: ShieldCheck,
    title: 'Safe & Secure',
    subtitle: 'Human-approved checkout',
  },
] as const;

async function loadFeaturedRestaurants(): Promise<{
  items: RestaurantSummary[];
  apiAvailable: boolean;
}> {
  try {
    const res = await fetchRestaurants({
      openOnly: true,
      sortBy: 'rating',
      sortOrder: 'desc',
      page: 1,
      limit: 4,
    });
    return { items: res.items, apiAvailable: true };
  } catch {
    return { items: [], apiAvailable: false };
  }
}

export default async function HomePage() {
  const { items: featuredRestaurants, apiAvailable } = await loadFeaturedRestaurants();
  const cardImages = pickUniqueCuisineImages(
    featuredRestaurants.map((r) => r.cuisine?.slug),
  );

  return (
    <div className="bg-[#0D0D0D]">
      {/* Cinematic Hero */}
      <section className="relative overflow-hidden border-b border-[#292524]">
        <div className="pointer-events-none absolute inset-0">
          <Image
            src="/images/hero-biryani.jpg"
            alt="Steaming aromatic Hyderabadi biryani in a matte black ceramic bowl"
            fill
            priority
            sizes="100vw"
            className="object-cover object-right opacity-85 sm:opacity-95"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0D0D0D] via-[#0D0D0D]/85 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0D] via-transparent to-[#0D0D0D]/40" />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28 lg:px-8 lg:py-32">
          <div className="max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#A8A29E]">
              AI-Powered Food Experience
            </p>
            <h1 className="mt-4 font-serif text-4xl font-semibold leading-[1.08] tracking-tight text-[#F5F0E8] sm:text-5xl lg:text-6xl">
              Discover <span className="text-[#EA580C]">Great Food</span> Around You
            </h1>
            <p className="mt-5 max-w-md text-base leading-relaxed text-[#A8A29E]">
              Find the best restaurants, explore curated menus, and let Genie handle your cravings
              with allergen-safe recommendations.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <LinkButton href="#meet-genie" variant="primary" size="lg">
                <span>Try Genie Now</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </LinkButton>
              <LinkButton href="/restaurants" variant="outline" size="lg">
                Explore Restaurants
              </LinkButton>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Trust Strip */}
      <section aria-label="Platform highlights" className="border-b border-[#292524] bg-[#0D0D0D]">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-7 sm:px-6 lg:grid-cols-4 lg:gap-8 lg:px-8">
          {PLATFORM_HIGHLIGHTS.map(({ icon: Icon, title, subtitle }) => (
            <div key={title} className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#292524] bg-[#171717]">
                <Icon className="h-4 w-4 text-[#EA580C]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F5F0E8]">{title}</p>
                <p className="mt-0.5 text-xs text-[#A8A29E]">{subtitle}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Popular Restaurants (live API data — never invented) */}
      <section
        id="popular-restaurants"
        className="mx-auto max-w-7xl scroll-mt-20 px-4 py-16 sm:px-6 lg:px-8"
      >
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-serif text-2xl font-semibold tracking-tight text-[#F5F0E8] sm:text-3xl">
            Popular <span className="text-[#EA580C]">Restaurants</span>
          </h2>
          <Link
            href="/restaurants"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#EA580C] transition-colors hover:text-[#F97316]"
          >
            <span>View All</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {featuredRestaurants.length > 0 ? (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {featuredRestaurants.map((restaurant, idx) => (
              <RestaurantCard
                key={restaurant.id}
                restaurant={restaurant}
                index={idx}
                imageSrcOverride={cardImages[idx]}
              />
            ))}
          </div>
        ) : (
          <Card className="mt-8 p-8 text-center">
            <p className="font-serif text-lg font-medium text-[#F5F0E8]">
              {apiAvailable
                ? 'No restaurants are open right now'
                : 'Live restaurant catalog is currently unreachable'}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#A8A29E]">
              {apiAvailable
                ? 'Full restaurant schedules and menus will be available in the upcoming discovery view.'
                : 'Start the Twiggy Genie API service on port 4000 to display live restaurants, availability, and menus.'}
            </p>
          </Card>
        )}
      </section>

      {/* Meet Twiggy Genie Editorial Banner */}
      <section
        id="meet-genie"
        className="mx-auto max-w-7xl scroll-mt-20 px-4 pb-20 sm:px-6 lg:px-8"
      >
        <div className="relative overflow-hidden rounded-xl border border-[#292524] bg-[#171717]">
          <div className="pointer-events-none absolute inset-0">
            <Image
              src="/images/genie-noodles.jpg"
              alt="Glossy artisan wok noodles in a matte black ceramic bowl with chopsticks"
              fill
              sizes="(max-width: 1280px) 100vw, 1280px"
              className="object-cover object-right opacity-90"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#171717] via-[#171717]/90 to-transparent" />
          </div>

          <div className="relative px-6 py-12 sm:px-10 sm:py-16 lg:px-14">
            <div className="max-w-md">
              <h2 className="font-serif text-3xl font-semibold leading-tight text-[#F5F0E8] sm:text-4xl">
                Meet
                <br />
                Twiggy <span className="text-[#EA580C]">Genie</span>
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#A8A29E] sm:text-base">
                Your personal AI food assistant. Tell me what you&apos;re craving, set your diet
                or spice limits, and approve every order before it&apos;s placed.
              </p>
              <div className="mt-7">
                <Button variant="primary" size="md" disabled aria-disabled="true">
                  <span>Chat with Genie · Coming Soon</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
