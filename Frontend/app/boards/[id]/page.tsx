'use client';
import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../../src/lib/api';
import type { Board, Column, Task } from '../../../src/types';
import {
  ArrowLeft,
  Plus,
  CheckCircle2,
  MoveRight,
} from 'lucide-react';

function BoardContent() {
  const params = useParams();
  const router = useRouter();
  const boardId = params.id as string;
  const queryClient = useQueryClient();

  const [newTaskColumnId, setNewTaskColumnId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [newColumnName, setNewColumnName] = useState('');
  const [showAddColumn, setShowAddColumn] = useState(false);

  // Fetch Board Snapshot
  const { data: boardData, isLoading } = useQuery<{ board: Board }>({
    queryKey: ['board', boardId],
    queryFn: async () => {
      const res = await api.get(`/boards/${boardId}`);
      return res.data;
    },
    enabled: !!boardId,
  });

  // Create Task Mutation
  const createTaskMutation = useMutation({
    mutationFn: async ({ columnId, title }: { columnId: string; title: string }) => {
      const res = await api.post(`/columns/${columnId}/tasks`, { title });
      return res.data.task;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['board', boardId] });
      setTaskTitle('');
      setNewTaskColumnId(null);
    },
  });

  // Move Task Mutation
  const moveTaskMutation = useMutation({
    mutationFn: async ({
      taskId,
      targetColumnId,
      version,
    }: {
      taskId: string;
      targetColumnId: string;
      version: number;
    }) => {
      const res = await api.patch(`/tasks/${taskId}/move`, {
        targetColumnId,
        version,
      });
      return res.data.task;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['board', boardId] });
    },
    onError: (err: any) => {
      if (err.response?.status === 409) {
        alert('Conflict: This card was modified by a teammate. Board will refresh.');
        queryClient.invalidateQueries({ queryKey: ['board', boardId] });
      }
    },
  });

  // Add Column Mutation
  const createColumnMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post(`/boards/${boardId}/columns`, { name });
      return res.data.column;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['board', boardId] });
      setNewColumnName('');
      setShowAddColumn(false);
    },
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400 text-sm">
        Loading Kanban Board...
      </div>
    );
  }

  const board = boardData?.board;
  if (!board) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Board not found.
      </div>
    );
  }

  const columns: Column[] = board.columns || [];

  return (
    <div className="flex flex-col h-screen bg-slate-950 overflow-hidden">
      {/* Top Navbar */}
      <header className="h-14 border-b border-slate-800/80 bg-slate-900/60 px-6 flex items-center justify-between backdrop-blur-md">
        <div className="flex items-center gap-4">
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Projects
          </Link>
          <span className="text-slate-700">/</span>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold text-white">{board.name}</h1>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              {board.visibility}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowAddColumn(true)}
            className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Column
          </button>
        </div>
      </header>

      {/* Kanban Board Canvas */}
      <main className="flex-1 p-6 overflow-x-auto overflow-y-hidden">
        <div className="flex gap-4 h-full items-start">
          {columns.map((col) => {
            const nextCol = columns[columns.indexOf(col) + 1];

            return (
              <div
                key={col.id}
                className="w-80 flex-shrink-0 flex flex-col max-h-full rounded-2xl bg-slate-900/80 border border-slate-800/80 shadow-lg"
              >
                {/* Column Header */}
                <div className="p-3.5 border-b border-slate-800/60 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        col.isDone ? 'bg-emerald-500' : 'bg-indigo-500'
                      }`}
                    />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      {col.name}
                    </h2>
                    <span className="text-[11px] font-semibold text-slate-500 bg-slate-800/60 px-1.5 py-0.2 rounded-full">
                      {col.tasks?.length || 0}
                    </span>
                  </div>
                  <button
                    onClick={() => setNewTaskColumnId(col.id)}
                    className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Cards List */}
                <div className="flex-1 p-2 space-y-2.5 overflow-y-auto">
                  {col.tasks?.map((task) => (
                    <div
                      key={task.id}
                      className="group rounded-xl bg-slate-950 border border-slate-800/90 p-3.5 hover:border-indigo-500/40 hover:shadow-md transition relative"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-mono text-indigo-400 font-medium">
                          {task.taskKey || `#${task.number}`}
                        </span>
                        {task.completedAt ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded font-semibold uppercase ${
                              task.priority === 'URGENT'
                                ? 'bg-rose-500/20 text-rose-400'
                                : task.priority === 'HIGH'
                                ? 'bg-amber-500/20 text-amber-400'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {task.priority}
                          </span>
                        )}
                      </div>

                      <h4 className="text-xs font-medium text-slate-200 leading-snug">
                        {task.title}
                      </h4>

                      {/* Quick Move Button to Next Column */}
                      {nextCol && (
                        <div className="mt-2.5 pt-2 border-t border-slate-900 flex justify-end">
                          <button
                            onClick={() =>
                              moveTaskMutation.mutate({
                                taskId: task.id,
                                targetColumnId: nextCol.id,
                                version: task.version,
                              })
                            }
                            title={`Move to ${nextCol.name}`}
                            className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-indigo-400 font-medium transition"
                          >
                            Move to {nextCol.name}
                            <MoveRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Inline New Task Composer */}
                  {newTaskColumnId === col.id ? (
                    <div className="rounded-xl bg-slate-950 border border-indigo-500/50 p-2.5">
                      <textarea
                        autoFocus
                        rows={2}
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="What needs to be done?"
                        className="w-full bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none resize-none"
                      />
                      <div className="flex items-center justify-end gap-1.5 mt-2">
                        <button
                          onClick={() => setNewTaskColumnId(null)}
                          className="px-2.5 py-1 text-[11px] text-slate-400 hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => {
                            if (!taskTitle.trim()) return;
                            createTaskMutation.mutate({
                              columnId: col.id,
                              title: taskTitle.trim(),
                            });
                          }}
                          disabled={createTaskMutation.isPending}
                          className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          Add Card
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setNewTaskColumnId(col.id)}
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800/40 transition"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add task
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* New Column Modal/Input */}
          {showAddColumn ? (
            <div className="w-80 flex-shrink-0 rounded-2xl bg-slate-900 border border-indigo-500/40 p-4">
              <h3 className="text-xs font-semibold text-white uppercase tracking-wider mb-2">
                New Column
              </h3>
              <input
                type="text"
                autoFocus
                placeholder="Column title (e.g. In Review)"
                value={newColumnName}
                onChange={(e) => setNewColumnName(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex justify-end gap-2 mt-3">
                <button
                  onClick={() => setShowAddColumn(false)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    if (!newColumnName.trim()) return;
                    createColumnMutation.mutate(newColumnName.trim());
                  }}
                  className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Create
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setShowAddColumn(true)}
              className="w-80 flex-shrink-0 h-14 rounded-2xl border border-dashed border-slate-800 hover:border-slate-700 flex items-center justify-center gap-2 text-xs font-semibold text-slate-400 hover:text-white transition"
            >
              <Plus className="h-4 w-4" />
              Add another column
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

export default function BoardDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400 text-sm">
          Loading Board...
        </div>
      }
    >
      <BoardContent />
    </Suspense>
  );
}

