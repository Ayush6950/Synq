'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import axios from 'axios';
import api from '../../../src/lib/api';
import { useAuth } from '../../../src/context/AuthContext';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const { user, isLoading, refreshUserData } = useAuth();

  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('Accepting your workspace invitation...');

  useEffect(() => {
    if (isLoading) return;

    if (!token) {
      setStatus('error');
      setMessage('Invitation token is missing from the URL.');
      return;
    }

    if (!user) {
      router.push(`/login`);
      return;
    }

    const accept = async () => {
      try {
        const res = await api.post('/invites/accept', { token });
        await refreshUserData();
        setStatus('success');
        setMessage(res.data.message || 'Successfully joined workspace!');
        setTimeout(() => router.push('/dashboard'), 1500);
      } catch (err: unknown) {
        setStatus('error');
        if (axios.isAxiosError(err)) {
          setMessage(err.response?.data?.error || 'Invalid or expired invitation.');
        } else {
          setMessage('Failed to accept invitation.');
        }
      }
    };

    accept();
  }, [isLoading, user, token, router, refreshUserData]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-8 text-center shadow-2xl">
        {status === 'loading' && (
          <Loader2 className="h-10 w-10 text-indigo-500 animate-spin mx-auto mb-4" />
        )}
        {status === 'success' && (
          <CheckCircle2 className="h-10 w-10 text-emerald-400 mx-auto mb-4" />
        )}
        {status === 'error' && (
          <AlertCircle className="h-10 w-10 text-rose-400 mx-auto mb-4" />
        )}

        <h1 className="text-xl font-bold text-white mb-2">
          {status === 'loading'
            ? 'Joining Workspace...'
            : status === 'success'
            ? 'Welcome Aboard!'
            : 'Invitation Error'}
        </h1>
        <p className="text-sm text-slate-400 mb-6">{message}</p>

        {status === 'error' && (
          <Link
            href="/dashboard"
            className="inline-block rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 transition"
          >
            Go to Dashboard
          </Link>
        )}
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400 text-sm">
          Loading invitation...
        </div>
      }
    >
      <AcceptInviteContent />
    </Suspense>
  );
}
