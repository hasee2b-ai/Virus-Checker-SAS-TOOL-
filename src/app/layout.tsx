import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

/** Placeholder root layout; the real page structure arrives in Phase 3. */
export const metadata: Metadata = {
  title: 'Clearscan',
  description: 'Check a file or URL for malware.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
