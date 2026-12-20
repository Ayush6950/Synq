'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import AppSidebar from './AppSidebar';

const PUBLIC_PREFIXES = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/invites',
  '/share',
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublic =
    pathname === '/' || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  if (isPublic) {
    return <>{children}</>;
  }

  return (
    <div className="flex h-screen bg-[#090b18] overflow-hidden">
      <AppSidebar />
      <div className="flex-1 min-w-0 h-screen overflow-y-auto">{children}</div>
    </div>
  );
}
