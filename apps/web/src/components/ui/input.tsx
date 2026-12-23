import type { InputHTMLAttributes } from 'react';
import { cn } from '@/lib/format';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export function Input({ label, error, id, className, ...props }: InputProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={id} className="text-xs font-medium tracking-wide text-[#A8A29E]">
          {label}
        </label>
      ) : null}
      <input
        id={id}
        className={cn(
          'h-11 w-full rounded-md border border-[#292524] bg-[#171717] px-3.5 text-sm text-[#F5F0E8] placeholder:text-[#78716C] transition-colors focus:border-[#EA580C] focus:outline-none',
          error ? 'border-red-500/70' : '',
          className,
        )}
        {...props}
      />
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
