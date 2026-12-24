'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarDays,
  ChevronDown,
  FileText,
  LayoutGrid,
  LogOut,
  PenTool,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface AppSidebarProps {
  onNavigate?: () => void;
  onCloseMobile?: () => void;
}

export default function AppSidebar({ onNavigate, onCloseMobile }: AppSidebarProps) {
  const pathname = usePathname();
  const { user, workspaces, activeWorkspace, setActiveWorkspace, logout } = useAuth();

  if (!user) return null;

  const navItems = [
    { href: '/dashboard', label: 'Projects', icon: LayoutGrid },
    { href: '/planner', label: 'Planner', icon: CalendarDays },
    { href: '/notes', label: 'Notes', icon: FileText },
    { href: '/draw', label: 'Draw', icon: PenTool },
    { href: '/teamspace', label: 'Teamspace', icon: Users },
  ];

  return (
    <aside
      aria-label="Primary navigation"
      className="w-64 shrink-0 border-r border-slate-800 bg-slate-900/95 flex flex-col justify-between p-4 h-full"
    >
      <div className="space-y-6">
        {/* Brand & Workspace Switcher */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-2">
            <Link
              href="/dashboard"
              onClick={onNavigate}
              className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white font-bold text-sm">
                S
              </div>
              <span className="text-base font-semibold tracking-tight text-white">Synq</span>
            </Link>

            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>

          {/* Consistent Workspace Switcher */}
          {workspaces.length > 0 && (
            <div className="relative">
              <label htmlFor="sidebar-workspace-select" className="sr-only">
                Active workspace
              </label>
              <select
                id="sidebar-workspace-select"
                value={activeWorkspace?.id || ''}
                onChange={(e) => {
                  const ws = workspaces.find((w) => w.id === e.target.value);
                  if (ws) setActiveWorkspace(ws);
                }}
                className="w-full appearance-none rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 pr-8 text-sm font-medium text-slate-100 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id} className="bg-slate-900 text-white">
                    {ws.name} ({(ws.role || ws.myRole || 'member').toLowerCase()})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="space-y-1">
          {navItems.map(({ href, label, icon: Icon }) => {
            const isActive =
              pathname === href ||
              (href === '/dashboard' && pathname.startsWith('/boards'));

            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[40px] items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isActive
                    ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Account Area */}
      <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-full bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-xs font-semibold text-indigo-200 shrink-0">
            {user.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-100 truncate">{user.name}</div>
            <div className="text-xs text-slate-400 truncate">{user.email}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          title="Sign out"
          aria-label="Sign out"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shrink-0"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
