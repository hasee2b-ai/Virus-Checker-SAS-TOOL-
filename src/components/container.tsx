import type { ReactNode } from 'react';

export function Container({ children }: { readonly children: ReactNode }): React.JSX.Element {
  return (
    <div className="mx-auto w-full max-w-[var(--layout-max)] px-gutter md:px-gutter-lg">
      {children}
    </div>
  );
}
