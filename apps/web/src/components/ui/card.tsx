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
        'rounded-lg border border-[#292524] transition-colors duration-200',
        elevated ? 'bg-[#1F1F1F]' : 'bg-[#171717]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
