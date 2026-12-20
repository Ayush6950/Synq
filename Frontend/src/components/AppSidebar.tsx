'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarDays,
  FileText,
  LayoutGrid,
  LogOut,
  PenTool,
  Settings,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function AppSidebar() {
  const pathname = usePathname();
  const { user, activeWorkspace, logout } = useAuth();

  if (!user) return null;

  const navItems = [
    { href: '/dashboard', label: 'Projects', icon: LayoutGrid },
    { href: '/planner', label: 'Planner', icon: CalendarDays },
    { href: '/notes', label: 'Notes', icon: FileText },
    { href: '/draw', label: 'Draw', icon: PenTool },
    { href: '/teamspace', label: 'Teamspace', icon: Users },
  ];

  return (
    <aside className="w-60 shrink-0 border-r border-slate-800/80 bg-[#0b0d1c] flex flex-col justify-between p-4 h-screen sticky top-0">
      <div>
        {/* Workspace Header */}
        <div className="flex items-center gap-3 px-2 py-3 mb-6">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold text-lg shadow-md shadow-indigo-600/30 shrink-0">
            {(activeWorkspace?.name || 'S').slice(0, 1).toUpperCase()}
          </div>

          <div className="min-w-0">
            <div className="font-semibold text-sm text-white leading-tight truncate">
              {activeWorkspace?.name || 'Workspace'}
            </div>
            <div className="text-[11px] text-slate-400 capitalize">
              {activeWorkspace?.role?.toLowerCase() || 'member'}
            </div>
          </div>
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
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition ${
                  isActive
                    ? 'bg-indigo-600/15 text-indigo-400 border border-indigo-500/20'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => alert('Settings modal coming next!')}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/50 text-sm font-medium transition"
          >
            <Settings className="h-4 w-4 shrink-0" />
            Settings
          </button>
        </nav>
      </div>

      {/* User Profile & Logout */}
      <div className="pt-4 border-t border-slate-800/60 flex items-center justify-between px-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-full bg-indigo-900/50 border border-indigo-500/30 flex items-center justify-center text-xs font-semibold text-indigo-200 shrink-0">
            {user.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="text-xs min-w-0">
            <div className="font-medium text-slate-200 truncate">{user.name}</div>
            <div className="text-slate-500 truncate">{user.email}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          title="Sign out"
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800/50 transition shrink-0"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
