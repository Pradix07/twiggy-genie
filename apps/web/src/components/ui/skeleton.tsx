import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/format';

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded-md bg-[#25201B]', className)}
      {...props}
    />
  );
}
