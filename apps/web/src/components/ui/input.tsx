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
        <label htmlFor={id} className="text-xs font-medium tracking-wide text-[#8E8277]">
          {label}
        </label>
      ) : null}
      <input
        id={id}
        className={cn(
          'h-11 w-full rounded-lg border border-[rgba(242,238,232,0.14)] bg-[#1D1915] px-3.5 text-sm text-[#F2EEE8] placeholder:text-[#8E8277]/70 transition-colors focus:border-[#C07A58] focus:outline-none',
          error ? 'border-red-500/70' : '',
          className,
        )}
        {...props}
      />
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
