'use client';

import { ChefHat, Menu, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

const NAV_LINKS = [
  { href: '/', label: 'Home', ready: true },
  { href: '/restaurants', label: 'Restaurants', ready: true },
  { href: '/#meet-genie', label: 'Genie (AI)', ready: true },
  { href: null, label: 'Orders', ready: false },
] as const;

function isNavItemActive(pathname: string | null, href: string): boolean {
  if (!pathname || href.includes('#')) {
    return false;
  }
  if (href === '/') {
    return pathname === '/';
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Navbar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-[#292524] bg-[#0D0D0D]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand */}
        <Link
          href="/"
          className="inline-flex items-center gap-2 focus:outline-none"
          aria-label="Twiggy Genie Home"
        >
          <ChefHat className="h-6 w-6 text-[#EA580C]" aria-hidden="true" />
          <span className="font-serif text-xl font-semibold tracking-tight text-[#F5F0E8]">
            Twiggy <span className="text-[#EA580C]">Genie</span>
          </span>
        </Link>

        {/* Desktop Nav */}
        <nav aria-label="Main navigation" className="hidden items-center gap-8 md:flex">
          {NAV_LINKS.map((item) => {
            if (!item.ready || !item.href) {
              return (
                <span
                  key={item.label}
                  aria-disabled="true"
                  title={`${item.label} — Coming soon`}
                  className="inline-flex cursor-not-allowed items-center gap-1.5 text-sm font-medium text-[#78716C]"
                >
                  <span>{item.label}</span>
                  <span className="rounded border border-[#292524] bg-[#171717] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[#A8A29E]">
                    Soon
                  </span>
                </span>
              );
            }

            const active = isNavItemActive(pathname, item.href);

            return (
              <Link
                key={item.label}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={
                  active
                    ? 'text-sm font-medium text-[#F5F0E8] underline decoration-[#EA580C] decoration-2 underline-offset-8 transition-colors'
                    : 'text-sm font-medium text-[#A8A29E] transition-colors hover:text-[#F5F0E8]'
                }
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Desktop Right Actions */}
        <div className="hidden items-center gap-3 md:flex">
          <Link
            href="/restaurants"
            aria-label="Search restaurants"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#A8A29E] transition-colors hover:bg-[#171717] hover:text-[#F5F0E8]"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </Link>
          <span
            aria-disabled="true"
            title="Sign In — Coming soon"
            className="inline-flex h-9 cursor-not-allowed items-center rounded-md border border-[#292524] bg-[#171717] px-4 text-xs font-medium tracking-wide text-[#A8A29E]"
          >
            Sign In · Soon
          </span>
        </div>

        {/* Mobile Toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#292524] text-[#F5F0E8] md:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#292524] bg-[#0D0D0D] px-4 py-4 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => {
              if (!item.ready || !item.href) {
                return (
                  <span
                    key={item.label}
                    aria-disabled="true"
                    className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium text-[#78716C]"
                  >
                    <span>{item.label}</span>
                    <span className="rounded border border-[#292524] bg-[#171717] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[#A8A29E]">
                      Soon
                    </span>
                  </span>
                );
              }

              const active = isNavItemActive(pathname, item.href);

              return (
                <Link
                  key={item.label}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={
                    active
                      ? 'rounded-md bg-[#171717] px-3 py-2.5 text-sm font-medium text-[#F97316]'
                      : 'rounded-md px-3 py-2.5 text-sm font-medium text-[#A8A29E] transition-colors hover:bg-[#171717] hover:text-[#F5F0E8]'
                  }
                >
                  {item.label}
                </Link>
              );
            })}
            <div className="mt-3 border-t border-[#292524] pt-3">
              <span
                aria-disabled="true"
                className="flex h-10 w-full cursor-not-allowed items-center justify-center rounded-md border border-[#292524] bg-[#171717] text-sm font-medium text-[#A8A29E]"
              >
                Sign In · Coming Soon
              </span>
            </div>
          </div>
        </nav>
      ) : null}
    </header>
  );
}
