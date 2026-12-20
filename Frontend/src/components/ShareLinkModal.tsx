'use client';

import React, { useState } from 'react';
import { Check, Copy, Link2, Lock, Trash2, X } from 'lucide-react';
import api from '../lib/api';

interface ShareLinkModalProps {
  resourceType: 'note' | 'draw';
  resourceId: string;
  resourceTitle: string;
  initialShareToken?: string | null;
  initialShareRole?: string | null;
  onUpdated: (shareToken: string | null, shareRole: string) => void;
  onClose: () => void;
}

export default function ShareLinkModal({
  resourceType,
  resourceId,
  resourceTitle,
  initialShareToken,
  initialShareRole,
  onUpdated,
  onClose,
}: ShareLinkModalProps) {
  const [shareToken, setShareToken] = useState<string | null>(initialShareToken || null);
  const [shareRole, setShareRole] = useState<'VIEW' | 'EDIT'>(
    initialShareRole === 'EDIT' ? 'EDIT' : 'VIEW'
  );
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const apiBase = resourceType === 'note' ? `/notes/${resourceId}/share` : `/drawings/${resourceId}/share`;

  const shareUrl =
    shareToken && typeof window !== 'undefined'
      ? `${window.location.origin}/share/${resourceType}/${shareToken}`
      : '';

  const handleEnableOrUpdate = async (role: 'VIEW' | 'EDIT') => {
    setLoading(true);
    setError('');
    try {
      const res = await api.post(apiBase, { shareRole: role });
      setShareToken(res.data.shareToken);
      setShareRole(res.data.shareRole);
      onUpdated(res.data.shareToken, res.data.shareRole);
    } catch {
      setError('Failed to update collaboration link.');
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async () => {
    setLoading(true);
    setError('');
    try {
      await api.delete(apiBase);
      setShareToken(null);
      onUpdated(null, 'VIEW');
    } catch {
      setError('Failed to revoke collaboration link.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#111326] border border-indigo-500/25 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-indigo-500/15 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Link2 className="h-4 w-4 text-indigo-400" />
              Share &amp; Collaborate
            </h2>
            <p className="text-xs text-slate-400 truncate mt-0.5">{resourceTitle}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* Permission Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              Anyone with the collaboration link can:
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleEnableOrUpdate('VIEW')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                  shareToken && shareRole === 'VIEW'
                    ? 'bg-indigo-500/20 border-indigo-400 text-indigo-200'
                    : 'bg-[#0d1022] border-indigo-500/15 text-slate-400 hover:text-white'
                }`}
              >
                Can View (Read-only)
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleEnableOrUpdate('EDIT')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                  shareToken && shareRole === 'EDIT'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-[#0d1022] border-indigo-500/15 text-slate-400 hover:text-white'
                }`}
              >
                Can Edit (Collaborate)
              </button>
            </div>
          </div>

          {shareToken ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#0d1022] border border-indigo-500/20 px-3 py-2">
                <span className="text-xs text-indigo-200 truncate">{shareUrl}</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-400 shrink-0"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleRevoke}
                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Revoke Collaboration Link
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-[#0d1022] border border-indigo-500/15 p-4 text-center space-y-2">
              <Lock className="h-5 w-5 text-slate-500 mx-auto" />
              <p className="text-xs text-slate-400">
                Private right now. Choose <strong className="text-white">Can View</strong> or{' '}
                <strong className="text-white">Can Edit</strong> above to generate a collaboration link.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
