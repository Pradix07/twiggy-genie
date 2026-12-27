import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/format';

export type BadgeVariant = 'neutral' | 'accent' | 'open' | 'closed';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-[#25201B] text-[#8E8277] border-[rgba(242,238,232,0.14)]',
  accent: 'bg-[#C07A58]/15 text-[#C07A58] border-[#C07A58]/35',
  open: 'bg-emerald-950/70 text-emerald-300 border-emerald-800/50',
  closed: 'bg-[#25201B] text-[#8E8277] border-[rgba(242,238,232,0.14)]',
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
