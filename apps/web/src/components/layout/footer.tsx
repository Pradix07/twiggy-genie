import Link from 'next/link';

export function Footer() {
  return (
    <footer className="border-t border-[rgba(242,238,232,0.12)] bg-[#15120F] text-[#F2EEE8]">
      <div className="mx-auto max-w-7xl px-6 py-14 sm:px-10 lg:px-16">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <Link href="/" className="inline-flex items-center gap-3">
              <svg
                width="26"
                height="14"
                viewBox="0 0 26 14"
                fill="none"
                aria-hidden="true"
                className="text-[#C07A58]"
              >
                <path
                  d="M1 9c3-5 5-5 8 0s5 5 8 0 5-5 8 0"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
              <span className="text-base font-medium tracking-tight text-[#F2EEE8]">
                Twiggy Genie
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-[#8E8277]">
              Curated restaurant discovery and conversational ordering with verified allergen
              safety, authoritative INR pricing, and explicit human approval before every order.
            </p>
          </div>

          <div>
            <h2 className="text-[11px] font-medium uppercase tracking-[0.26em] text-[#F2EEE8]/60">
              Platform
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#8E8277]">
              <li>
                <Link href="/restaurants" className="transition-colors hover:text-[#F2EEE8]">
                  Restaurants
                </Link>
              </li>
              <li>
                <Link href="/suggestions" className="transition-colors hover:text-[#F2EEE8]">
                  Smart Suggestions
                </Link>
              </li>
              <li>
                <Link href="/voice" className="transition-colors hover:text-[#F2EEE8]">
                  Voice Genie
                </Link>
              </li>
              <li>
                <Link href="/groups" className="transition-colors hover:text-[#F2EEE8]">
                  Group Ordering
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-[11px] font-medium uppercase tracking-[0.26em] text-[#F2EEE8]/60">
              Account
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#8E8277]">
              <li>
                <Link href="/dashboard" className="transition-colors hover:text-[#F2EEE8]">
                  Dashboard
                </Link>
              </li>
              <li>
                <Link href="/cart" className="transition-colors hover:text-[#F2EEE8]">
                  Cart &amp; Checkout
                </Link>
              </li>
              <li>
                <Link href="/orders" className="transition-colors hover:text-[#F2EEE8]">
                  Orders &amp; Tracking
                </Link>
              </li>
              <li>
                <Link href="/profile" className="transition-colors hover:text-[#F2EEE8]">
                  Profile &amp; Preferences
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-[rgba(242,238,232,0.1)] pt-6 text-xs tracking-wide text-[#8E8277] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} Twiggy Genie. All rights reserved.</p>
          <p>Simulated commerce · Server-verified INR pricing · Explicit human approval</p>
        </div>
      </div>
    </footer>
  );
}
