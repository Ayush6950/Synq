'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../src/context/AuthContext';
import api from '../../src/lib/api';
import TiptapEditor from '../../src/components/TiptapEditor';
import ShareLinkModal from '../../src/components/ShareLinkModal';
import {
  ArrowLeft,
  Plus,
  FileText,
  Trash2,
  Check,
  Loader2,
  AlertCircle,
  Link2,
} from 'lucide-react';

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

  const { data: notes = [], isLoading: notesLoading } = useQuery<NoteItem[]>({
    queryKey: ['notes', activeWorkspace?.id],
    queryFn: async () => {
      if (!activeWorkspace?.id) return [];
      const res = await api.get(`/workspaces/${activeWorkspace.id}/notes`);
      return res.data.notes || [];
    },
    enabled: !!activeWorkspace?.id,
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
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400 text-sm">
        Loading Notes...
      </div>
    );
  }

  if (!user) {
    router.push('/login');
    return null;
  }

  return (
    <div className="flex h-screen bg-slate-950 overflow-hidden">
      {/* Left Sidebar: Notes List */}
      <aside className="w-72 border-r border-slate-800/80 bg-slate-900/50 flex flex-col">
        <div className="p-4 border-b border-slate-800/60 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
          <button
            onClick={() => createNoteMutation.mutate()}
            disabled={!activeWorkspace || createNoteMutation.isPending}
            className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            New Note
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {notesLoading ? (
            <div className="text-xs text-slate-500 p-3">Loading notes...</div>
          ) : notes.length === 0 ? (
            <div className="text-xs text-slate-500 p-4 text-center">
              No notes yet. Click &quot;New Note&quot; to start writing.
            </div>
          ) : (
            notes.map((note) => {
              const isSelected = activeNote?.id === note.id;
              return (
                <div
                  key={note.id}
                  onClick={() => {
                    setSelectedNoteId(note.id);
                    setTitle(note.title);
                    setSaveStatus('idle');
                  }}
                  className={`group flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition ${
                    isSelected
                      ? 'bg-indigo-600/15 text-indigo-300 border border-indigo-500/20'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-xs font-medium truncate">
                      {note.title || 'Untitled'}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteNoteMutation.mutate(note.id);
                    }}
                    title="Delete note"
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

      {/* Right Pane: Notion-style Editor */}
      <main className="flex-1 overflow-y-auto">
        {activeNote ? (
          <div className="max-w-3xl mx-auto px-8 py-10">
            {/* Auto-save indicator & Share button */}
            <div className="flex items-center justify-between h-8 mb-4 text-xs">
              <button
                type="button"
                onClick={() => setShowShareModal(true)}
                className="flex items-center gap-1.5 rounded-lg bg-indigo-600/20 border border-indigo-500/30 px-3 py-1.5 text-xs font-semibold text-indigo-300 hover:bg-indigo-600/30 transition"
              >
                <Link2 className="h-3.5 w-3.5" />
                {activeNote.shareToken ? 'Collaboration Link Active' : 'Share / Collaborate'}
              </button>

              <div className="flex items-center">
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
              </div>
            </div>

            {/* Editable Title */}
            <input
              type="text"
              value={title}
              placeholder="Untitled"
              onChange={(e) => {
                const nextTitle = e.target.value;
                setTitle(nextTitle);
                scheduleAutoSave(activeNote.id, { title: nextTitle });
              }}
              className="w-full bg-transparent text-4xl font-bold text-white placeholder-slate-600 focus:outline-none mb-6"
            />

            {/* Tiptap Rich-Text Editor */}
            <TiptapEditor
              noteId={activeNote.id}
              initialContent={activeNote.content}
              onChange={(content) => scheduleAutoSave(activeNote.id, { content })}
            />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center text-center p-8">
            <FileText className="h-12 w-12 text-slate-700 mb-3" />
            <h2 className="text-lg font-semibold text-white">Your Workspace Notes</h2>
            <p className="text-sm text-slate-400 mt-1 mb-5 max-w-sm">
              Create Notion-style rich-text docs that auto-save to your workspace.
            </p>
            <button
              onClick={() => createNoteMutation.mutate()}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition"
            >
              <Plus className="h-4 w-4" />
              Create First Note
            </button>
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
