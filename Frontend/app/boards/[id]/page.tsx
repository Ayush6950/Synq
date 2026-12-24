'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, MoveRight, Plus, RefreshCw } from 'lucide-react';
import api from '../../../src/lib/api';
import type { Board, Column, Task } from '../../../src/types';
import { AlertBanner, Badge, Button, EmptyState } from '../../../src/components/ui';

function BoardContent() {
  const params = useParams();
  const boardId = params.id as string;
  const queryClient = useQueryClient();

  const [newTaskColumnId, setNewTaskColumnId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [newColumnName, setNewColumnName] = useState('');
  const [showAddColumn, setShowAddColumn] = useState(false);
  const [loadingColId, setLoadingColId] = useState<string | null>(null);
  const [boardNotice, setBoardNotice] = useState('');

  // Fetch Board Snapshot (paginated per column)
  const { data: boardData, isLoading, isError, refetch } = useQuery<{ board: Board }>({
    queryKey: ['board', boardId],
    queryFn: async () => {
      const res = await api.get(`/boards/${boardId}?taskLimit=20`);
      return res.data;
    },
    enabled: !!boardId,
  });

  // Create Task Mutation — updates cache directly
  const createTaskMutation = useMutation({
    mutationFn: async ({ columnId, title }: { columnId: string; title: string }) => {
      const res = await api.post(`/columns/${columnId}/tasks`, { title });
      return res.data.task as Task;
    },
    onSuccess: (newTask, { columnId }) => {
      queryClient.setQueryData<{ board: Board }>(['board', boardId], (old) => {
        if (!old?.board) return old;
        return {
          ...old,
          board: {
            ...old.board,
            columns: (old.board.columns || []).map((col) =>
              col.id === columnId
                ? {
                    ...col,
                    totalTasks: (col.totalTasks ?? col.tasks?.length ?? 0) + 1,
                    tasks: [...(col.tasks || []), newTask],
                  }
                : col
            ),
          },
        };
      });
      setTaskTitle('');
      setNewTaskColumnId(null);
    },
    onError: () => {
      setBoardNotice('Could not create task. Refreshing board...');
      queryClient.invalidateQueries({ queryKey: ['board', boardId] });
    },
  });

  // Move Task Mutation — updates cache directly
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
      return res.data.task as Task;
    },
    onSuccess: (movedTask, { taskId, targetColumnId }) => {
      queryClient.setQueryData<{ board: Board }>(['board', boardId], (old) => {
        if (!old?.board) return old;
        let existingTask: Task | undefined;
        let sourceColId: string | undefined;

        for (const col of old.board.columns || []) {
          const found = col.tasks?.find((t) => t.id === taskId);
          if (found) {
            existingTask = found;
            sourceColId = col.id;
            break;
          }
        }

        if (!existingTask) return old;
        const mergedTask: Task = {
          ...existingTask,
          ...movedTask,
          columnId: targetColumnId,
        };

        return {
          ...old,
          board: {
            ...old.board,
            columns: (old.board.columns || []).map((col) => {
              if (col.id === sourceColId && col.id === targetColumnId) {
                return {
                  ...col,
                  tasks: (col.tasks || []).map((t) => (t.id === taskId ? mergedTask : t)),
                };
              }
              if (col.id === sourceColId) {
                return {
                  ...col,
                  totalTasks: Math.max(0, (col.totalTasks ?? col.tasks?.length ?? 1) - 1),
                  tasks: (col.tasks || []).filter((t) => t.id !== taskId),
                };
              }
              if (col.id === targetColumnId) {
                return {
                  ...col,
                  totalTasks: (col.totalTasks ?? col.tasks?.length ?? 0) + 1,
                  tasks: [...(col.tasks || []), mergedTask],
                };
              }
              return col;
            }),
          },
        };
      });
    },
    onError: (err: any) => {
      if (err.response?.status === 409) {
        setBoardNotice('This task was updated by a teammate. Board refreshed.');
      } else {
        setBoardNotice('Could not move task. Board refreshed.');
      }
      queryClient.invalidateQueries({ queryKey: ['board', boardId] });
    },
  });

  // Add Column Mutation — appends new column to cache directly
  const createColumnMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post(`/boards/${boardId}/columns`, { name });
      return res.data.column as Column;
    },
    onSuccess: (newColumn) => {
      queryClient.setQueryData<{ board: Board }>(['board', boardId], (old) => {
        if (!old?.board) return old;
        return {
          ...old,
          board: {
            ...old.board,
            columns: [
              ...(old.board.columns || []),
              { ...newColumn, totalTasks: 0, hasMore: false, nextCursor: null, tasks: [] },
            ],
          },
        };
      });
      setNewColumnName('');
      setShowAddColumn(false);
    },
    onError: () => {
      setBoardNotice('Could not create column.');
      queryClient.invalidateQueries({ queryKey: ['board', boardId] });
    },
  });

  const loadMoreTasks = async (col: Column) => {
    if (!col.hasMore || !col.nextCursor || loadingColId === col.id) return;
    setLoadingColId(col.id);
    try {
      const res = await api.get(
        `/columns/${col.id}/tasks?cursor=${encodeURIComponent(col.nextCursor)}&limit=20`
      );
      const { tasks: nextTasks, hasMore, nextCursor } = res.data as {
        tasks: Task[];
        hasMore: boolean;
        nextCursor: string | null;
      };
      queryClient.setQueryData<{ board: Board }>(['board', boardId], (old) => {
        if (!old?.board) return old;
        return {
          ...old,
          board: {
            ...old.board,
            columns: (old.board.columns || []).map((c) => {
              if (c.id !== col.id) return c;
              const existingIds = new Set((c.tasks || []).map((t) => t.id));
              const merged = [
                ...(c.tasks || []),
                ...nextTasks.filter((t) => !existingIds.has(t.id)),
              ];
              return { ...c, tasks: merged, hasMore, nextCursor };
            }),
          },
        };
      });
    } finally {
      setLoadingColId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-full items-center justify-center p-8 text-sm text-slate-400">
        Loading Kanban board...
      </div>
    );
  }

  if (isError || !boardData?.board) {
    return (
      <div className="mx-auto max-w-md p-8">
        <EmptyState
          icon={<RefreshCw className="h-6 w-6" />}
          title="Could not load board"
          description="You may not have access to this board, or the server is unreachable."
          action={
            <div className="flex gap-2">
              <Button onClick={() => refetch()}>Retry</Button>
              <Link
                href="/dashboard"
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
              >
                Back to Projects
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  const board = boardData.board;
  const columns: Column[] = board.columns || [];

  const getPriorityVariant = (priority: Task['priority']) => {
    if (priority === 'URGENT') return 'danger' as const;
    if (priority === 'HIGH') return 'warning' as const;
    return 'neutral' as const;
  };

  return (
    <div className="flex flex-col h-full bg-slate-950 overflow-hidden">
      {/* Board Header */}
      <header className="border-b border-slate-800 bg-slate-900/70 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <ArrowLeft className="h-4 w-4" />
            Projects
          </Link>
          <span className="text-slate-700">/</span>
          <h1 className="text-base font-semibold text-white truncate">{board.name}</h1>
          <Badge variant="indigo" className="font-mono">
            {board.visibility}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => refetch()} aria-label="Refresh board">
            <RefreshCw className="h-3.5 w-3.5" />
            Sync
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setShowAddColumn(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add column
          </Button>
        </div>
      </header>

      {boardNotice && (
        <div className="px-4 sm:px-6 pt-3 shrink-0">
          <AlertBanner
            variant="error"
            message={boardNotice}
            onDismiss={() => setBoardNotice('')}
          />
        </div>
      )}

      {/* Kanban Columns */}
      <main className="flex-1 p-4 sm:p-6 overflow-x-auto overflow-y-hidden snap-x snap-mandatory sm:snap-none">
        <div className="flex gap-4 h-full items-start">
          {columns.map((col, colIndex) => {
            const nextCol = columns[colIndex + 1];
            const totalCount = col.totalTasks ?? col.tasks?.length ?? 0;

            return (
              <section
                key={col.id}
                aria-label={`${col.name} column`}
                className="w-[85vw] sm:w-80 flex-shrink-0 snap-center flex flex-col max-h-full rounded-2xl border border-slate-800 bg-slate-900/70"
              >
                {/* Column Header */}
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        col.isDone ? 'bg-emerald-500' : 'bg-indigo-500'
                      }`}
                    />
                    <h2 className="text-sm font-semibold text-white truncate">{col.name}</h2>
                    <Badge variant="neutral">{totalCount}</Badge>
                  </div>

                  <button
                    type="button"
                    onClick={() => setNewTaskColumnId(col.id)}
                    aria-label={`Add task to ${col.name}`}
                    className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                {/* Tasks */}
                <div className="flex-1 p-2.5 space-y-2.5 overflow-y-auto">
                  {(col.tasks || []).length === 0 && newTaskColumnId !== col.id && (
                    <div className="rounded-xl border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
                      No tasks in {col.name}
                    </div>
                  )}

                  {col.tasks?.map((task) => (
                    <article
                      key={task.id}
                      className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 hover:border-slate-700 transition"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-mono font-medium text-indigo-400">
                          {task.taskKey || `#${task.number}`}
                        </span>
                        {task.completedAt ? (
                          <Badge variant="success">
                            <CheckCircle2 className="h-3 w-3" />
                            Done
                          </Badge>
                        ) : (
                          task.priority !== 'NONE' && (
                            <Badge variant={getPriorityVariant(task.priority)}>
                              {task.priority}
                            </Badge>
                          )
                        )}
                      </div>

                      <h3 className="text-sm font-medium text-slate-100 leading-snug">
                        {task.title}
                      </h3>

                      {nextCol && (
                        <div className="mt-3 pt-2.5 border-t border-slate-900 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              moveTaskMutation.mutate({
                                taskId: task.id,
                                targetColumnId: nextCol.id,
                                version: task.version,
                              })
                            }
                            className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-400 hover:bg-slate-900 hover:text-indigo-300 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          >
                            Move to {nextCol.name}
                            <MoveRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </article>
                  ))}

                  {col.hasMore && (
                    <button
                      type="button"
                      onClick={() => loadMoreTasks(col)}
                      disabled={loadingColId === col.id}
                      className="w-full min-h-[36px] rounded-xl border border-slate-800 bg-slate-950 hover:bg-slate-800 text-xs font-medium text-indigo-300 transition disabled:opacity-50"
                    >
                      {loadingColId === col.id
                        ? 'Loading...'
                        : `Load more (${(col.totalTasks ?? 0) - (col.tasks?.length ?? 0)} remaining)`}
                    </button>
                  )}

                  {/* Inline Task Composer */}
                  {newTaskColumnId === col.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!taskTitle.trim()) return;
                        createTaskMutation.mutate({
                          columnId: col.id,
                          title: taskTitle.trim(),
                        });
                      }}
                      className="rounded-xl border border-indigo-500/40 bg-slate-950 p-3 space-y-2.5"
                    >
                      <label htmlFor={`new-task-${col.id}`} className="sr-only">
                        Task title
                      </label>
                      <textarea
                        id={`new-task-${col.id}`}
                        autoFocus
                        rows={2}
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="What needs to be done?"
                        className="w-full bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none resize-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setNewTaskColumnId(null);
                            setTaskTitle('');
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          isLoading={createTaskMutation.isPending}
                        >
                          Add card
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setNewTaskColumnId(col.id)}
                      className="w-full min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800/60 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add task
                    </button>
                  )}
                </div>
              </section>
            );
          })}

          {/* New Column */}
          {showAddColumn ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newColumnName.trim()) return;
                createColumnMutation.mutate(newColumnName.trim());
              }}
              className="w-[85vw] sm:w-80 flex-shrink-0 rounded-2xl border border-indigo-500/40 bg-slate-900 p-4 space-y-3"
            >
              <label
                htmlFor="new-column-name"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
              >
                New column
              </label>
              <input
                id="new-column-name"
                type="text"
                autoFocus
                placeholder="e.g. In Review"
                value={newColumnName}
                onChange={(e) => setNewColumnName(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus-visible:ring-indigo-500/30"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowAddColumn(false);
                    setNewColumnName('');
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" isLoading={createColumnMutation.isPending}>
                  Create
                </Button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddColumn(true)}
              className="w-[85vw] sm:w-80 flex-shrink-0 h-14 rounded-2xl border border-dashed border-slate-800 hover:border-slate-700 flex items-center justify-center gap-2 text-sm font-medium text-slate-400 hover:text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Plus className="h-4 w-4" />
              Add column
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
        <div className="flex min-h-full items-center justify-center p-8 text-sm text-slate-400">
          Loading board...
        </div>
      }
    >
      <BoardContent />
    </Suspense>
  );
}
