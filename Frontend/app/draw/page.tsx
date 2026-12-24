'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  Link2,
  Loader2,
  PenTool,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../src/context/AuthContext';
import api from '../../src/lib/api';
import ExcalidrawCanvas from '../../src/components/ExcalidrawCanvas';
import ShareLinkModal from '../../src/components/ShareLinkModal';
import { Badge, Button, EmptyState } from '../../src/components/ui';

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

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  const { data: drawings = [], isLoading: drawingsLoading } = useQuery<DrawingItem[]>({
    queryKey: ['drawings', activeWorkspace?.id],
    queryFn: async () => {
      if (!activeWorkspace?.id) return [];
      const res = await api.get(`/workspaces/${activeWorkspace.id}/drawings`);
      return res.data.drawings || [];
    },
    enabled: !!activeWorkspace?.id && !!user,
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
      <div className="flex min-h-full items-center justify-center p-8 text-sm text-slate-400">
        Loading drawings...
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex flex-col md:flex-row h-full bg-slate-950 overflow-hidden">
      {/* Drawings Sidebar */}
      <aside
        aria-label="Drawings list"
        className="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-900/50 flex flex-col shrink-0 max-h-48 md:max-h-full"
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <h1 className="text-sm font-semibold text-white">Drawings</h1>
          <Button
            size="sm"
            onClick={() => createDrawingMutation.mutate()}
            isLoading={createDrawingMutation.isPending}
            disabled={!activeWorkspace}
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {drawingsLoading ? (
            <div className="p-3 text-xs text-slate-400">Loading drawings...</div>
          ) : drawings.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400">
              No drawings yet. Create one to start sketching.
            </div>
          ) : (
            drawings.map((drawing) => {
              const isSelected = activeDrawing?.id === drawing.id;
              return (
                <div
                  key={drawing.id}
                  className={`group flex items-center justify-between rounded-xl px-2.5 py-2 transition ${
                    isSelected
                      ? 'bg-indigo-500/15 text-indigo-200 border border-indigo-500/25'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDrawingId(drawing.id);
                      setTitle(drawing.title);
                      setSaveStatus('idle');
                    }}
                    className="flex flex-1 items-center gap-2 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
                  >
                    <PenTool className="h-4 w-4 shrink-0 text-indigo-400" />
                    <span className="text-sm font-medium truncate">
                      {drawing.title || 'Untitled Drawing'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDrawingMutation.mutate(drawing.id)}
                    aria-label={`Delete ${drawing.title || 'Untitled Drawing'}`}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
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
      <main className="flex-1 flex flex-col min-w-0 min-h-0">
        {activeDrawing ? (
          <>
            <header className="border-b border-slate-800 bg-slate-900/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <label htmlFor="drawing-title-input" className="sr-only">
                  Drawing title
                </label>
                <input
                  id="drawing-title-input"
                  type="text"
                  value={title}
                  placeholder="Untitled Drawing"
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setTitle(nextTitle);
                    scheduleAutoSave(activeDrawing.id, { title: nextTitle });
                  }}
                  className="bg-transparent text-sm font-semibold text-white placeholder-slate-500 focus:outline-none w-full max-w-xs"
                />
              </div>

              <div className="flex items-center gap-2.5 text-xs">
                {saveStatus === 'saving' && (
                  <Badge variant="neutral">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Saving...
                  </Badge>
                )}
                {saveStatus === 'saved' && (
                  <Badge variant="success">
                    <Check className="h-3 w-3" />
                    Saved
                  </Badge>
                )}
                {saveStatus === 'error' && (
                  <Badge variant="danger">
                    <AlertCircle className="h-3 w-3" />
                    Save failed
                  </Badge>
                )}

                <Button
                  variant={activeDrawing.shareToken ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => setShowShareModal(true)}
                >
                  <Link2 className="h-3.5 w-3.5 text-indigo-400" />
                  {activeDrawing.shareToken ? 'Link active' : 'Share'}
                </Button>
              </div>
            </header>

            <div className="flex-1 relative min-h-[400px]">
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
          <div className="p-8 max-w-lg mx-auto mt-12">
            <EmptyState
              icon={<PenTool className="h-6 w-6" />}
              title="Workspace whiteboards"
              description="Sketch diagrams, wireframes, and system flows that auto-save and can be shared via link."
              action={
                <Button
                  onClick={() => createDrawingMutation.mutate()}
                  isLoading={createDrawingMutation.isPending}
                >
                  <Plus className="h-4 w-4" />
                  Create first drawing
                </Button>
              }
            />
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
