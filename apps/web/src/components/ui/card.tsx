import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/format';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  children: ReactNode;
}

export function Card({ elevated = false, className, children, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[rgba(242,238,232,0.12)] transition-colors duration-200',
        elevated ? 'bg-[#25201B]' : 'bg-[#1D1915]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
