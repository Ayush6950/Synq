'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, Eye, Loader2, Pencil } from 'lucide-react';
import api from '../../../../src/lib/api';
import TiptapEditor from '../../../../src/components/TiptapEditor';

interface SharedNoteData {
  id: string;
  title: string;
  content: unknown;
  shareRole: 'VIEW' | 'EDIT';
  updatedAt: string;
  createdBy?: { name: string } | null;
}

export default function SharedNotePage() {
  const params = useParams();
  const token = params.token as string;

  const [title, setTitle] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: note, isLoading, isError } = useQuery<SharedNoteData>({
    queryKey: ['shared-note', token],
    queryFn: async () => {
      const res = await api.get(`/notes/shared/${token}`);
      return res.data.note;
    },
    enabled: !!token,
    refetchInterval: saveStatus === 'saving' ? false : 4000,
  });

  useEffect(() => {
    if (note && saveStatus === 'idle') {
      setTitle(note.title);
    }
  }, [note?.id, note?.title, saveStatus]);

  const scheduleAutoSave = (payload: { title?: string; content?: unknown }) => {
    if (note?.shareRole !== 'EDIT') return;
    setSaveStatus('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        await api.patch(`/notes/shared/${token}`, payload);
        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    }, 700);
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090b18] text-slate-400 text-sm">
        Loading shared note...
      </div>
    );
  }

  if (isError || !note) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090b18] text-slate-300 text-sm">
        This shared note link is invalid or has been revoked.
      </div>
    );
  }

  const canEdit = note.shareRole === 'EDIT';

  return (
    <div className="min-h-screen bg-[#090b18] text-slate-100">
      <header className="h-14 border-b border-indigo-500/15 bg-[#0d1022] px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-7 w-7 rounded-lg bg-indigo-600 flex items-center justify-center text-xs font-bold text-white">
            S
          </div>
          <span className="text-sm font-semibold text-white">Shared Note</span>
          {note.createdBy?.name && (
            <span className="text-xs text-slate-400">by {note.createdBy.name}</span>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          {saveStatus === 'saving' && (
            <span className="flex items-center gap-1 text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Saving...
            </span>
          )}
          {saveStatus === 'saved' && (
            <span className="flex items-center gap-1 text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              Saved
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold ${
              canEdit
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            {canEdit ? <Pencil className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {canEdit ? 'Can Edit' : 'View Only'}
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-10">
        {canEdit ? (
          <>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                scheduleAutoSave({ title: e.target.value });
              }}
              className="w-full bg-transparent text-4xl font-bold text-white placeholder-slate-600 focus:outline-none mb-6"
            />
            <TiptapEditor
              noteId={note.id}
              initialContent={note.content}
              onChange={(content) => scheduleAutoSave({ content })}
            />
          </>
        ) : (
          <div className="space-y-6 pointer-events-none select-text">
            <h1 className="text-4xl font-bold text-white">{note.title}</h1>
            <TiptapEditor
              noteId={note.id}
              initialContent={note.content}
              onChange={() => {}}
            />
          </div>
        )}
      </main>
    </div>
  );
}
