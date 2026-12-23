import { ChefHat } from 'lucide-react';
import Link from 'next/link';

export function Footer() {
  return (
    <footer className="border-t border-[#292524] bg-[#0D0D0D]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <Link href="/" className="inline-flex items-center gap-2">
              <ChefHat className="h-5 w-5 text-[#EA580C]" aria-hidden="true" />
              <span className="font-serif text-lg font-semibold text-[#F5F0E8]">
                Twiggy <span className="text-[#EA580C]">Genie</span>
              </span>
            </Link>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#A8A29E]">
              Curated restaurant discovery and conversational food ordering with verified allergen
              safety, transparent pricing in INR, and explicit human approval before every order.
            </p>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F5F0E8]">
              Explore
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#A8A29E]">
              <li>
                <Link href="/restaurants" className="transition-colors hover:text-[#F5F0E8]">
                  Restaurants
                </Link>
              </li>
              <li>
                <Link href="/#meet-genie" className="transition-colors hover:text-[#F5F0E8]">
                  Genie Assistant
                </Link>
              </li>
              <li className="flex items-center gap-2 text-[#78716C]">
                <span>Track Orders</span>
                <span className="text-[10px] uppercase tracking-wider text-[#A8A29E]">Soon</span>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F5F0E8]">
              Account
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#78716C]">
              <li className="flex items-center gap-2">
                <span>Sign In</span>
                <span className="text-[10px] uppercase tracking-wider text-[#A8A29E]">Soon</span>
              </li>
              <li className="flex items-center gap-2">
                <span>Create Account</span>
                <span className="text-[10px] uppercase tracking-wider text-[#A8A29E]">Soon</span>
              </li>
              <li className="flex items-center gap-2">
                <span>Preferences</span>
                <span className="text-[10px] uppercase tracking-wider text-[#A8A29E]">Soon</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-[#292524] pt-6 text-xs text-[#78716C] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} Twiggy Genie. All rights reserved.</p>
          <p>Server-verified pricing · Human-approved checkout</p>
        </div>
      </div>
    </footer>
  );
}
