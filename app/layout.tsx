import type { Metadata, Viewport } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'AI ni Ralph', description: 'Personal AI assistant' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
