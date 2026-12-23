import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/format';

export type BadgeVariant = 'neutral' | 'accent' | 'open' | 'closed';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-[#1F1F1F] text-[#A8A29E] border-[#292524]',
  accent: 'bg-[#EA580C]/15 text-[#F97316] border-[#EA580C]/30',
  open: 'bg-emerald-950/70 text-emerald-300 border-emerald-800/50',
  closed: 'bg-[#1F1F1F] text-[#A8A29E] border-[#292524]',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: ReactNode;
}

export function Badge({ variant = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium tracking-wide',
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
