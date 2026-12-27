import type { Metadata } from 'next';
import { Inter_Tight } from 'next/font/google';
import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/footer';
import { Navbar } from '@/components/layout/navbar';
import './globals.css';

const interTight = Inter_Tight({
  subsets: ['latin'],
  weight: ['100', '200', '300', '400', '500', '600', '700', '800', '900'],
  variable: '--font-inter-tight',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Twiggy Genie — Crafted Dining, Ordered With Clarity',
  description:
    'Editorial restaurant discovery and AI-assisted food ordering with verified schedules, allergen safety, transparent INR pricing, and explicit human approval.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={interTight.variable}>
      <body className="flex min-h-screen flex-col bg-[#15120F] text-[#F2EEE8]">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:rounded-full focus:bg-[#C07A58] focus:px-4 focus:py-2 focus:text-xs focus:font-medium focus:text-[#15120F]"
        >
          Skip to main content
        </a>
        <Navbar />
        <main id="main-content" className="flex-1">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
