'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../src/context/AuthContext';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { ChevronRight, FolderKanban, Plus } from 'lucide-react';
import api from '../../src/lib/api';
import type { Project } from '../../src/types';
import { AlertBanner, Badge, Button, EmptyState } from '../../src/components/ui';

export default function DashboardPage() {
  const router = useRouter();
  const { user, activeWorkspace, isLoading } = useAuth();
  const queryClient = useQueryClient();

  const [showNewProject, setShowNewProject] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [projectError, setProjectError] = useState('');
  const [boardError, setBoardError] = useState('');
  const [openingProjectId, setOpeningProjectId] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  const {
    data: projects = [],
    isLoading: projectsLoading,
    isError: projectsError,
    refetch: refetchProjects,
  } = useQuery<Project[]>({
    queryKey: ['projects', activeWorkspace?.id],
    queryFn: async () => {
      if (!activeWorkspace?.id) return [];
      const res = await api.get(
        `/workspaces/${activeWorkspace.id}/projects?teamspace=false`
      );
      return res.data?.projects ?? [];
    },
    enabled: !!activeWorkspace?.id && !!user,
  });

  const createProjectMutation = useMutation({
    mutationFn: async (payload: { name: string; key: string }) => {
      if (!activeWorkspace?.id) {
        throw new Error('No active workspace selected.');
      }
      const res = await api.post(`/workspaces/${activeWorkspace.id}/projects`, payload);
      return res.data.project;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects', activeWorkspace?.id] });
      setProjectName('');
      setProjectKey('');
      setProjectError('');
      setShowNewProject(false);
    },
    onError: (error: unknown) => {
      if (axios.isAxiosError(error)) {
        setProjectError(
          error.response?.data?.error ||
            error.response?.data?.message ||
            error.message ||
            'Failed to create project.'
        );
      } else if (error instanceof Error) {
        setProjectError(error.message);
      } else {
        setProjectError('Failed to create project.');
      }
    },
  });

  const handleProjectNameChange = (value: string) => {
    setProjectName(value);
    const generatedKey = value
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase();
    setProjectKey(generatedKey);
  };

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    setProjectError('');

    const name = projectName.trim();
    const key = projectKey.trim().toUpperCase();

    if (!name || !key) {
      setProjectError('Project name and key are required.');
      return;
    }

    if (!/^[A-Z0-9]{2,10}$/.test(key)) {
      setProjectError('Project key must be 2–10 uppercase letters or numbers.');
      return;
    }

    createProjectMutation.mutate({ name, key });
  };

  const handleOpenProject = async (projectId: string) => {
    try {
      setBoardError('');
      setOpeningProjectId(projectId);

      const res = await api.get(`/projects/${projectId}/boards`);
      const boards = res.data?.boards ?? [];

      if (boards.length > 0) {
        router.push(`/boards/${boards[0].id}`);
        return;
      }

      const newBoardRes = await api.post(`/projects/${projectId}/boards`, {
        name: 'Sprint Board',
      });
      const createdBoard = newBoardRes.data?.board;
      if (!createdBoard?.id) {
        throw new Error('Board creation failed.');
      }

      router.push(`/boards/${createdBoard.id}`);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        setBoardError(
          error.response?.data?.error ||
            error.response?.data?.message ||
            error.message ||
            'Failed to open project board.'
        );
      } else {
        setBoardError('Failed to open project board.');
      }
    } finally {
      setOpeningProjectId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-full items-center justify-center p-8 text-sm text-slate-400">
        Loading workspace...
      </div>
    );
  }

  if (!user) return null;

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Projects</h1>
          <p className="mt-1 text-sm text-slate-400">
            Organize your work and open Kanban boards in{' '}
            <span className="text-slate-200 font-medium">
              {activeWorkspace?.name || 'your workspace'}
            </span>
            .
          </p>
        </div>

        <Button
          onClick={() => {
            setProjectError('');
            setShowNewProject((v) => !v);
          }}
        >
          <Plus className="h-4 w-4" />
          New Project
        </Button>
      </div>

      {boardError && (
        <AlertBanner variant="error" message={boardError} onDismiss={() => setBoardError('')} />
      )}

      {/* Create Project Panel */}
      {showNewProject && (
        <section
          aria-label="Create new project"
          className="rounded-2xl border border-slate-800 bg-slate-900 p-5"
        >
          <h2 className="text-base font-semibold text-white mb-4">Create new project</h2>

          {projectError && (
            <div className="mb-4">
              <AlertBanner
                variant="error"
                message={projectError}
                onDismiss={() => setProjectError('')}
              />
            </div>
          )}

          <form onSubmit={handleCreateProject} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-7">
              <label
                htmlFor="project-name"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Project name
              </label>
              <input
                id="project-name"
                type="text"
                required
                placeholder="e.g. Website Redesign"
                value={projectName}
                onChange={(e) => handleProjectNameChange(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="project-key"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Key
              </label>
              <input
                id="project-key"
                type="text"
                required
                maxLength={10}
                placeholder="WEB"
                value={projectKey}
                onChange={(e) => setProjectKey(e.target.value.toUpperCase())}
                className="w-full min-h-[40px] rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm font-mono uppercase text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="sm:col-span-3 flex gap-2">
              <Button
                type="submit"
                isLoading={createProjectMutation.isPending}
                className="flex-1"
              >
                {createProjectMutation.isPending ? 'Creating...' : 'Create'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setShowNewProject(false);
                  setProjectError('');
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* Projects Grid */}
      {projectsLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-40 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 animate-pulse"
            />
          ))}
        </div>
      ) : projectsError ? (
        <AlertBanner
          variant="error"
          message="Failed to load projects for this workspace."
          onDismiss={() => refetchProjects()}
        />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" />}
          title="No projects yet"
          description="Create your first project to organize tasks and collaborate on Kanban boards."
          action={
            <Button onClick={() => setShowNewProject(true)}>
              <Plus className="h-4 w-4" />
              Create project
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((proj) => {
            const isOpening = openingProjectId === proj.id;
            return (
              <button
                key={proj.id}
                type="button"
                disabled={openingProjectId !== null}
                onClick={() => handleOpenProject(proj.id)}
                className="group text-left rounded-2xl border border-slate-800 bg-slate-900 p-5 hover:border-indigo-500/50 hover:bg-slate-900/80 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60 disabled:cursor-wait"
              >
                <div className="flex items-center justify-between">
                  <Badge variant="indigo" className="font-mono">
                    {proj.key}
                  </Badge>
                  <ChevronRight className="h-4 w-4 text-slate-500 group-hover:text-indigo-400 group-hover:translate-x-0.5 transition" />
                </div>

                <h2 className="mt-3 text-base font-semibold text-white group-hover:text-indigo-300 transition">
                  {isOpening ? 'Opening board...' : proj.name}
                </h2>

                <p className="mt-1 text-sm text-slate-400 line-clamp-2 min-h-[40px]">
                  {proj.description || 'Open project to view boards and tasks.'}
                </p>

                <div className="mt-4 pt-3.5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                  <span>{proj.taskCount ?? 0} tasks</span>
                  <span>{proj.boardCount ?? 0} boards</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
