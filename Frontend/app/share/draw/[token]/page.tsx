'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, Eye, Loader2, Pencil } from 'lucide-react';
import api from '../../../../src/lib/api';
import ExcalidrawCanvas from '../../../../src/components/ExcalidrawCanvas';

interface SharedDrawingData {
  id: string;
  title: string;
  elements: unknown;
  appState: unknown;
  shareRole: 'VIEW' | 'EDIT';
  updatedAt: string;
  createdBy?: { name: string } | null;
}

export default function SharedDrawingPage() {
  const params = useParams();
  const token = params.token as string;

  const [title, setTitle] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: drawing, isLoading, isError } = useQuery<SharedDrawingData>({
    queryKey: ['shared-drawing', token],
    queryFn: async () => {
      const res = await api.get(`/drawings/shared/${token}`);
      return res.data.drawing;
    },
    enabled: !!token,
  });

  useEffect(() => {
    if (drawing && saveStatus === 'idle') {
      setTitle(drawing.title);
    }
  }, [drawing?.id, drawing?.title, saveStatus]);

  const scheduleAutoSave = (payload: {
    title?: string;
    elements?: readonly unknown[];
    appState?: Record<string, unknown>;
  }) => {
    if (drawing?.shareRole !== 'EDIT') return;
    setSaveStatus('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        await api.patch(`/drawings/shared/${token}`, payload);
        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    }, 800);
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090b18] text-slate-400 text-sm">
        Loading shared drawing...
      </div>
    );
  }

  if (isError || !drawing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090b18] text-slate-300 text-sm">
        This shared drawing link is invalid or has been revoked.
      </div>
    );
  }

  const canEdit = drawing.shareRole === 'EDIT';

  return (
    <div className="flex flex-col h-screen bg-[#090b18] text-slate-100 overflow-hidden">
      <header className="h-14 border-b border-indigo-500/15 bg-[#0d1022] px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-7 w-7 rounded-lg bg-indigo-600 flex items-center justify-center text-xs font-bold text-white">
            S
          </div>
          {canEdit ? (
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                scheduleAutoSave({ title: e.target.value });
              }}
              className="bg-transparent text-sm font-semibold text-white focus:outline-none w-64"
            />
          ) : (
            <span className="text-sm font-semibold text-white">{drawing.title}</span>
          )}
          {drawing.createdBy?.name && (
            <span className="text-xs text-slate-400">by {drawing.createdBy.name}</span>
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

      <div className={`flex-1 relative ${!canEdit ? 'pointer-events-none' : ''}`}>
        <ExcalidrawCanvas
          drawingId={drawing.id}
          initialElements={drawing.elements}
          initialAppState={drawing.appState}
          onChange={(elements, appState) => scheduleAutoSave({ elements, appState })}
        />
      </div>
    </div>
  );
}
