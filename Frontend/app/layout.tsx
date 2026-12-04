import type { Metadata } from 'next';
import './globals.css';
import Providers from '../src/components/Providers';

export const metadata: Metadata = {
  title: 'Synq — Real-Time Collaborative Project Management',
  description: 'Instant collaborative workspace for high-performing engineering teams.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="antialiased bg-slate-950 text-slate-100 min-h-screen">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
