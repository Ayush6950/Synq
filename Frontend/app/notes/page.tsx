'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  FileText,
  Link2,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../src/context/AuthContext';
import api from '../../src/lib/api';
import TiptapEditor from '../../src/components/TiptapEditor';
import ShareLinkModal from '../../src/components/ShareLinkModal';
import { Badge, Button, EmptyState } from '../../src/components/ui';

interface NoteItem {
  id: string;
  title: string;
  content: unknown;
  shareToken?: string | null;
  shareRole?: string | null;
  updatedAt: string;
}

export default function NotesPage() {
  const router = useRouter();
  const { user, activeWorkspace, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [showShareModal, setShowShareModal] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  const { data: notes = [], isLoading: notesLoading } = useQuery<NoteItem[]>({
    queryKey: ['notes', activeWorkspace?.id],
    queryFn: async () => {
      if (!activeWorkspace?.id) return [];
      const res = await api.get(`/workspaces/${activeWorkspace.id}/notes`);
      return res.data.notes || [];
    },
    enabled: !!activeWorkspace?.id && !!user,
  });

  const activeNote = notes.find((n) => n.id === selectedNoteId) || notes[0] || null;

  useEffect(() => {
    if (activeNote && activeNote.id !== selectedNoteId) {
      setSelectedNoteId(activeNote.id);
      setTitle(activeNote.title);
    } else if (activeNote) {
      setTitle(activeNote.title);
    }
  }, [activeNote?.id]);

  const createNoteMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/workspaces/${activeWorkspace!.id}/notes`, {
        title: 'Untitled',
      });
      return res.data.note as NoteItem;
    },
    onSuccess: (newNote) => {
      queryClient.invalidateQueries({ queryKey: ['notes', activeWorkspace?.id] });
      setSelectedNoteId(newNote.id);
      setTitle(newNote.title);
      setSaveStatus('saved');
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: async (noteId: string) => {
      await api.delete(`/notes/${noteId}`);
    },
    onSuccess: (_, deletedId) => {
      if (selectedNoteId === deletedId) {
        setSelectedNoteId(null);
      }
      queryClient.invalidateQueries({ queryKey: ['notes', activeWorkspace?.id] });
    },
  });

  const scheduleAutoSave = (noteId: string, payload: { title?: string; content?: unknown }) => {
    setSaveStatus('saving');
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(async () => {
      try {
        await api.patch(`/notes/${noteId}`, payload);
        setSaveStatus('saved');
        queryClient.invalidateQueries({ queryKey: ['notes', activeWorkspace?.id] });
      } catch {
        setSaveStatus('error');
      }
    }, 700);
  };

  if (authLoading) {
    return (
      <div className="flex min-h-full items-center justify-center p-8 text-sm text-slate-400">
        Loading notes...
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex flex-col md:flex-row h-full bg-slate-950 overflow-hidden">
      {/* Document List Sidebar (Desktop) */}
      <aside
        aria-label="Notes list"
        className="w-full md:w-64 lg:w-72 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-900/50 flex flex-col shrink-0 max-h-48 md:max-h-full"
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <h1 className="text-sm font-semibold text-white">Notes</h1>
          <Button
            size="sm"
            onClick={() => createNoteMutation.mutate()}
            isLoading={createNoteMutation.isPending}
            disabled={!activeWorkspace}
          >
            <Plus className="h-3.5 w-3.5" />
            New note
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {notesLoading ? (
            <div className="p-3 text-xs text-slate-400">Loading notes...</div>
          ) : notes.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400">
              No notes yet. Create one to start writing.
            </div>
          ) : (
            notes.map((note) => {
              const isSelected = activeNote?.id === note.id;
              return (
                <div
                  key={note.id}
                  className={`group flex items-center justify-between rounded-xl px-2.5 py-2 transition ${
                    isSelected
                      ? 'bg-indigo-500/15 text-indigo-200 border border-indigo-500/25'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNoteId(note.id);
                      setTitle(note.title);
                      setSaveStatus('idle');
                    }}
                    className="flex flex-1 items-center gap-2 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-indigo-400" />
                    <span className="text-sm font-medium truncate">
                      {note.title || 'Untitled'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteNoteMutation.mutate(note.id)}
                    aria-label={`Delete ${note.title || 'Untitled'}`}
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

      {/* Main Note Editor */}
      <main className="flex-1 overflow-y-auto">
        {activeNote ? (
          <div className="mx-auto max-w-3xl px-4 sm:px-8 py-6 sm:py-8">
            {/* Editor Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-6 border-b border-slate-800">
              <div className="flex items-center gap-2 text-xs">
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
                {saveStatus === 'idle' && (
                  <span className="text-slate-500">Auto-save enabled</span>
                )}
              </div>

              <Button
                variant={activeNote.shareToken ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setShowShareModal(true)}
              >
                <Link2 className="h-3.5 w-3.5 text-indigo-400" />
                {activeNote.shareToken ? 'Link active' : 'Share'}
              </Button>
            </div>

            <label htmlFor="note-title-input" className="sr-only">
              Note title
            </label>
            <input
              id="note-title-input"
              type="text"
              value={title}
              placeholder="Untitled"
              onChange={(e) => {
                const nextTitle = e.target.value;
                setTitle(nextTitle);
                scheduleAutoSave(activeNote.id, { title: nextTitle });
              }}
              className="w-full bg-transparent text-3xl sm:text-4xl font-bold tracking-tight text-white placeholder-slate-600 focus:outline-none mb-6"
            />

            <TiptapEditor
              noteId={activeNote.id}
              initialContent={activeNote.content}
              onChange={(content) => scheduleAutoSave(activeNote.id, { content })}
            />
          </div>
        ) : (
          <div className="p-8 max-w-lg mx-auto mt-12">
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="Workspace notes"
              description="Create rich-text notes that auto-save and can be shared with a view or edit link."
              action={
                <Button
                  onClick={() => createNoteMutation.mutate()}
                  isLoading={createNoteMutation.isPending}
                >
                  <Plus className="h-4 w-4" />
                  Create first note
                </Button>
              }
            />
          </div>
        )}
      </main>

      {showShareModal && activeNote && (
        <ShareLinkModal
          resourceType="note"
          resourceId={activeNote.id}
          resourceTitle={activeNote.title || 'Untitled'}
          initialShareToken={activeNote.shareToken}
          initialShareRole={activeNote.shareRole}
          onUpdated={() => {
            queryClient.invalidateQueries({ queryKey: ['notes', activeWorkspace?.id] });
          }}
          onClose={() => setShowShareModal(false)}
        />
      )}
    </div>
  );
}
