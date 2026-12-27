'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_LINKS = [
  { href: '/restaurants', label: 'Restaurants', matchPrefix: '/restaurants' },
  { href: '/suggestions', label: 'Picks', matchPrefix: '/suggestions' },
  { href: '/voice', label: 'Voice', matchPrefix: '/voice' },
  { href: '/groups', label: 'Groups', matchPrefix: '/groups' },
  { href: '/cart', label: 'Cart', matchPrefix: '/cart' },
] as const;

export function Navbar() {
  const pathname = usePathname();

  return (
    <nav className="tg-nav" aria-label="Main navigation">
      <Link href="/" className="tg-nav-mark" aria-label="Twiggy Genie Home">
        <svg
          width="26"
          height="14"
          viewBox="0 0 26 14"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M1 9c3-5 5-5 8 0s5 5 8 0 5-5 8 0"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </Link>

      {NAV_LINKS.map((item) => {
        const active =
          pathname &&
          (pathname === item.matchPrefix || pathname.startsWith(`${item.matchPrefix}/`));

        return (
          <Link
            key={item.label}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className="tg-nav-link"
          >
            {item.label}
          </Link>
        );
      })}

      <Link href="/dashboard" className="tg-nav-cta">
        Account
      </Link>
    </nav>
  );
}
