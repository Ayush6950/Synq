'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import api from '../lib/api';
import type { Workspace, WorkspaceMember } from '../types';
import { X, UserPlus, Copy, Check, Trash2, Shield } from 'lucide-react';

interface TeamMembersModalProps {
  workspace: Workspace;
  currentUserId: string;
  onClose: () => void;
}

export default function TeamMembersModal({
  workspace,
  currentUserId,
  onClose,
}: TeamMembersModalProps) {
  const queryClient = useQueryClient();
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'MEMBER' | 'GUEST'>('MEMBER');
  const [inviteLink, setInviteLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const myRole = (workspace.role || workspace.myRole || 'MEMBER').toUpperCase();
  const canManage = myRole === 'OWNER' || myRole === 'ADMIN';

  const { data: members = [], isLoading } = useQuery<WorkspaceMember[]>({
    queryKey: ['workspace-members', workspace.id],
    queryFn: async () => {
      const res = await api.get(`/workspaces/${workspace.id}/members`);
      return res.data.members || [];
    },
  });

  const inviteMutation = useMutation({
    mutationFn: async (payload: { email: string; role: string }) => {
      const res = await api.post(`/workspaces/${workspace.id}/invites`, payload);
      return res.data;
    },
    onSuccess: (data) => {
      setError('');
      setInviteEmail('');
      setInviteLink(data.invite?.inviteLink || '');
    },
    onError: (err: unknown) => {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.error || 'Failed to send invite.');
      } else {
        setError('Failed to send invite.');
      }
    },
  });

  const roleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      await api.patch(`/workspaces/${workspace.id}/members/${userId}`, { role });
    },
    onSuccess: () => {
      setError('');
      queryClient.invalidateQueries({ queryKey: ['workspace-members', workspace.id] });
    },
    onError: (err: unknown) => {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.error || 'Failed to update role.');
      }
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (userId: string) => {
      await api.delete(`/workspaces/${workspace.id}/members/${userId}`);
    },
    onSuccess: () => {
      setError('');
      queryClient.invalidateQueries({ queryKey: ['workspace-members', workspace.id] });
    },
    onError: (err: unknown) => {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.error || 'Failed to remove member.');
      }
    },
  });

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    inviteMutation.mutate({ email: inviteEmail.trim(), role: inviteRole });
  };

  const handleCopy = async () => {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white">Team Members</h2>
            <p className="text-xs text-slate-400">
              {workspace.name} · Your role:{' '}
              <span className="text-indigo-400 font-semibold">{myRole}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-4 py-2.5 text-xs text-rose-400">
              {error}
            </div>
          )}

          {/* Invite Form (ADMIN / OWNER only) */}
          {canManage && (
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase tracking-wider">
                <UserPlus className="h-3.5 w-3.5 text-indigo-400" />
                Invite a Teammate
              </div>

              <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="email"
                  required
                  placeholder="teammate@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="flex-1 rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'ADMIN' | 'MEMBER' | 'GUEST')}
                  className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="MEMBER">Member</option>
                  <option value="ADMIN">Admin</option>
                  <option value="GUEST">Guest</option>
                </select>
                <button
                  type="submit"
                  disabled={inviteMutation.isPending}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition"
                >
                  {inviteMutation.isPending ? 'Sending...' : 'Invite'}
                </button>
              </form>

              {inviteLink && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2">
                  <span className="text-xs text-emerald-300 truncate">{inviteLink}</span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-white shrink-0"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Members List */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Members ({members.length})
            </h3>

            {isLoading ? (
              <div className="text-sm text-slate-500 py-4">Loading members...</div>
            ) : (
              <div className="divide-y divide-slate-800/60 rounded-xl border border-slate-800 bg-slate-950/40">
                {members.map((m) => {
                  const isSelf = m.userId === currentUserId;
                  const isOwner = m.role === 'OWNER';

                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between px-4 py-3 gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-8 w-8 rounded-full bg-indigo-900/50 border border-indigo-500/30 flex items-center justify-center text-xs font-semibold text-indigo-200 shrink-0">
                          {m.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">
                            {m.name} {isSelf && <span className="text-xs text-slate-500">(You)</span>}
                          </div>
                          <div className="text-xs text-slate-400 truncate">{m.email}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isOwner || !canManage ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-xs font-semibold text-slate-300">
                            {isOwner && <Shield className="h-3 w-3 text-amber-400" />}
                            {m.role}
                          </span>
                        ) : (
                          <select
                            value={m.role}
                            disabled={roleMutation.isPending}
                            onChange={(e) =>
                              roleMutation.mutate({ userId: m.userId, role: e.target.value })
                            }
                            className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="MEMBER">MEMBER</option>
                            <option value="GUEST">GUEST</option>
                          </select>
                        )}

                        {!isOwner && (canManage || isSelf) && (
                          <button
                            onClick={() => removeMutation.mutate(m.userId)}
                            disabled={removeMutation.isPending}
                            title={isSelf ? 'Leave workspace' : 'Remove member'}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
