'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../src/context/AuthContext';
import api from '../../src/lib/api';
import ExcalidrawCanvas from '../../src/components/ExcalidrawCanvas';
import ShareLinkModal from '../../src/components/ShareLinkModal';
import {
  ArrowLeft,
  Plus,
  PenTool,
  Trash2,
  Check,
  Loader2,
  AlertCircle,
  Link2,
} from 'lucide-react';

interface DrawingItem {
  id: string;
  title: string;
  elements: unknown;
  appState: unknown;
  shareToken?: string | null;
  shareRole?: string | null;
  updatedAt: string;
}

export default function DrawPage() {
  const router = useRouter();
  const { user, activeWorkspace, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [showShareModal, setShowShareModal] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: drawings = [], isLoading: drawingsLoading } = useQuery<DrawingItem[]>({
    queryKey: ['drawings', activeWorkspace?.id],
    queryFn: async () => {
      if (!activeWorkspace?.id) return [];
      const res = await api.get(`/workspaces/${activeWorkspace.id}/drawings`);
      return res.data.drawings || [];
    },
    enabled: !!activeWorkspace?.id,
  });

  const activeDrawing =
    drawings.find((d) => d.id === selectedDrawingId) || drawings[0] || null;

  useEffect(() => {
    if (activeDrawing && activeDrawing.id !== selectedDrawingId) {
      setSelectedDrawingId(activeDrawing.id);
      setTitle(activeDrawing.title);
    } else if (activeDrawing) {
      setTitle(activeDrawing.title);
    }
  }, [activeDrawing?.id]);

  const createDrawingMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/workspaces/${activeWorkspace!.id}/drawings`, {
        title: 'Untitled Drawing',
      });
      return res.data.drawing as DrawingItem;
    },
    onSuccess: (newDrawing) => {
      queryClient.invalidateQueries({ queryKey: ['drawings', activeWorkspace?.id] });
      setSelectedDrawingId(newDrawing.id);
      setTitle(newDrawing.title);
      setSaveStatus('saved');
    },
  });

  const deleteDrawingMutation = useMutation({
    mutationFn: async (drawingId: string) => {
      await api.delete(`/drawings/${drawingId}`);
    },
    onSuccess: (_, deletedId) => {
      if (selectedDrawingId === deletedId) {
        setSelectedDrawingId(null);
      }
      queryClient.invalidateQueries({ queryKey: ['drawings', activeWorkspace?.id] });
    },
  });

  const scheduleAutoSave = (
    drawingId: string,
    payload: { title?: string; elements?: readonly unknown[]; appState?: Record<string, unknown> }
  ) => {
    setSaveStatus('saving');
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(async () => {
      try {
        await api.patch(`/drawings/${drawingId}`, payload);
        setSaveStatus('saved');
        queryClient.invalidateQueries({ queryKey: ['drawings', activeWorkspace?.id] });
      } catch {
        setSaveStatus('error');
      }
    }, 800);
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400 text-sm">
        Loading Draw...
      </div>
    );
  }

  if (!user) {
    router.push('/login');
    return null;
  }

  return (
    <div className="flex h-screen bg-slate-950 overflow-hidden">
      {/* Left Sidebar: Drawings List */}
      <aside className="w-64 border-r border-slate-800/80 bg-slate-900/50 flex flex-col shrink-0">
        <div className="p-4 border-b border-slate-800/60 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
          <button
            onClick={() => createDrawingMutation.mutate()}
            disabled={!activeWorkspace || createDrawingMutation.isPending}
            className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {drawingsLoading ? (
            <div className="text-xs text-slate-500 p-3">Loading drawings...</div>
          ) : drawings.length === 0 ? (
            <div className="text-xs text-slate-500 p-4 text-center">
              No drawings yet. Click &quot;New&quot; to start sketching.
            </div>
          ) : (
            drawings.map((drawing) => {
              const isSelected = activeDrawing?.id === drawing.id;
              return (
                <div
                  key={drawing.id}
                  onClick={() => {
                    setSelectedDrawingId(drawing.id);
                    setTitle(drawing.title);
                    setSaveStatus('idle');
                  }}
                  className={`group flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition ${
                    isSelected
                      ? 'bg-indigo-600/15 text-indigo-300 border border-indigo-500/20'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <PenTool className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-xs font-medium truncate">
                      {drawing.title || 'Untitled Drawing'}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteDrawingMutation.mutate(drawing.id);
                    }}
                    title="Delete drawing"
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-500 hover:text-rose-400 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Excalidraw Canvas */}
      <main className="flex-1 flex flex-col min-w-0">
        {activeDrawing ? (
          <>
            <header className="h-12 border-b border-slate-800/80 bg-slate-900/60 px-4 flex items-center justify-between shrink-0">
              <input
                type="text"
                value={title}
                placeholder="Untitled Drawing"
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  setTitle(nextTitle);
                  scheduleAutoSave(activeDrawing.id, { title: nextTitle });
                }}
                className="bg-transparent text-sm font-semibold text-white placeholder-slate-500 focus:outline-none w-72"
              />

              <div className="flex items-center gap-3 text-xs">
                {saveStatus === 'saving' && (
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving...
                  </span>
                )}
                {saveStatus === 'saved' && (
                  <span className="flex items-center gap-1.5 text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                    Saved
                  </span>
                )}
                {saveStatus === 'error' && (
                  <span className="flex items-center gap-1.5 text-rose-400">
                    <AlertCircle className="h-3.5 w-3.5" />
                    Failed to save
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setShowShareModal(true)}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600/20 border border-indigo-500/30 px-3 py-1.5 text-xs font-semibold text-indigo-300 hover:bg-indigo-600/30 transition"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {activeDrawing.shareToken ? 'Link Active' : 'Share / Collaborate'}
                </button>
              </div>
            </header>

            <div className="flex-1 relative">
              <ExcalidrawCanvas
                drawingId={activeDrawing.id}
                initialElements={activeDrawing.elements}
                initialAppState={activeDrawing.appState}
                onChange={(elements, appState) =>
                  scheduleAutoSave(activeDrawing.id, { elements, appState })
                }
              />
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center text-center p-8">
            <PenTool className="h-12 w-12 text-slate-700 mb-3" />
            <h2 className="text-lg font-semibold text-white">Workspace Whiteboard</h2>
            <p className="text-sm text-slate-400 mt-1 mb-5 max-w-sm">
              Sketch system diagrams, wireframes, and flows with Excalidraw.
            </p>
            <button
              onClick={() => createDrawingMutation.mutate()}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition"
            >
              <Plus className="h-4 w-4" />
              Create First Drawing
            </button>
          </div>
        )}
      </main>

      {showShareModal && activeDrawing && (
        <ShareLinkModal
          resourceType="draw"
          resourceId={activeDrawing.id}
          resourceTitle={activeDrawing.title || 'Untitled Drawing'}
          initialShareToken={activeDrawing.shareToken}
          initialShareRole={activeDrawing.shareRole}
          onUpdated={() => {
            queryClient.invalidateQueries({ queryKey: ['drawings', activeWorkspace?.id] });
          }}
          onClose={() => setShowShareModal(false)}
        />
      )}
    </div>
  );
}
