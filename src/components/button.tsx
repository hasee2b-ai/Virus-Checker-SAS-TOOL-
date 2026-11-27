import type { ButtonHTMLAttributes } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: 'primary' | 'link';
}

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonProps): React.JSX.Element {
  const styles =
    variant === 'primary'
      ? 'inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-control border border-accent bg-accent px-5 py-2 text-body font-semibold text-on-accent hover:border-text hover:bg-text'
      : 'inline-flex min-h-11 items-center justify-center text-body text-accent underline decoration-1 underline-offset-4 hover:text-text';

  return <button type={type} className={`${styles} ${className}`} {...props} />;
}
