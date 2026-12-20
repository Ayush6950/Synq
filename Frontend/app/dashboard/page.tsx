
'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../src/context/AuthContext';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../src/lib/api';
import axios from 'axios';
import type { Project } from '../../src/types';
import {
  FolderKanban,
  Plus,
  ChevronRight,
} from 'lucide-react';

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

  // Redirect unauthenticated users
  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  // Fetch projects for active workspace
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

  // Create project mutation
  const createProjectMutation = useMutation({
    mutationFn: async (payload: { name: string; key: string }) => {
      if (!activeWorkspace?.id) {
        throw new Error('No active workspace selected.');
      }

      const res = await api.post(
        `/workspaces/${activeWorkspace.id}/projects`,
        payload
      );

      return res.data.project;
    },

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['projects', activeWorkspace?.id],
      });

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

  // Automatically generate project key
  const handleProjectNameChange = (value: string) => {
    setProjectName(value);

    const generatedKey = value
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase();

    setProjectKey(generatedKey);
  };

  // Create project handler
  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    setProjectError('');

    const name = projectName.trim();
    const key = projectKey.trim().toUpperCase();

    if (!name || !key) {
      setProjectError('Project name and key are required.');
      return;
    }

    if (!/^[A-Z0-9]{1,6}$/.test(key)) {
      setProjectError('Project key must be 1-6 letters or numbers.');
      return;
    }

    createProjectMutation.mutate({ name, key });
  };

  // Open project and navigate to its board
  const handleOpenProject = async (projectId: string) => {
    try {
      setOpeningProjectId(projectId);
      setBoardError('');

      const res = await api.get(`/projects/${projectId}/boards`);
      const boards = res.data?.boards ?? [];

      if (boards.length > 0) {
        router.push(`/boards/${boards[0].id}`);
        return;
      }

      // Create default board if project has no boards
      const newBoard = await api.post(`/projects/${projectId}/boards`, {
        name: 'Sprint Board',
      });

      const boardId = newBoard.data?.board?.id;

      if (!boardId) {
        throw new Error('Board created, but board ID was not returned.');
      }

      router.push(`/boards/${boardId}`);
    } catch (error: any) {
      console.error('Failed to open project:', error);

      setBoardError(
        error?.response?.data?.message ||
        error?.message ||
        'Unable to open project. Please try again.'
      );
    } finally {
      setOpeningProjectId(null);
    }
  };

  // Loading state
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <div className="text-slate-400 text-sm">
          Loading Synq workspace...
        </div>
      </div>
    );
  }

  // Prevent dashboard flash before redirect
  if (!user) {
    return null;
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white p-8">
      <div className="max-w-5xl mx-auto">

          {/* Header */}
          <div className="flex items-center justify-between mb-8">
            <div>
              <h1 className="text-2xl font-bold text-white tracking-tight">
                Projects
              </h1>

              <p className="text-sm text-slate-400 mt-0.5">
                Manage your team's software bodies of work and Kanban boards.
              </p>
            </div>

            <button
              onClick={() => {
                setProjectError('');
                setShowNewProject(true);
              }}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-500 transition active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              New Project
            </button>
          </div>

          {/* Board Error */}
          {boardError && (
            <div className="mb-5 rounded-xl border border-red-500/30 bg-red-950/30 px-4 py-3 text-sm text-red-400">
              {boardError}
              <button
                onClick={() => setBoardError('')}
                className="ml-3 underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* New Project Form */}
          {showNewProject && (
            <div className="mb-8 rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-5 backdrop-blur-sm">
              <h3 className="text-base font-semibold text-white mb-3">
                Create New Project
              </h3>

              <form
                onSubmit={handleCreateProject}
                className="flex flex-col sm:flex-row gap-3"
              >
                <input
                  type="text"
                  placeholder="Project Name (e.g. Website Redesign)"
                  required
                  value={projectName}
                  onChange={(e) => handleProjectNameChange(e.target.value)}
                  className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />

                <input
                  type="text"
                  placeholder="Key (e.g. WEB)"
                  required
                  maxLength={6}
                  value={projectKey}
                  onChange={(e) => setProjectKey(e.target.value.toUpperCase())}
                  className="w-28 rounded-xl bg-slate-900 border border-slate-700 px-3.5 py-2 text-sm text-white font-mono uppercase placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={createProjectMutation.isPending}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {createProjectMutation.isPending ? 'Creating...' : 'Create'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowNewProject(false);
                      setProjectName('');
                      setProjectKey('');
                      setProjectError('');
                    }}
                    className="rounded-xl bg-slate-800 px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </form>

              {/* Project Creation Error */}
              {projectError && (
                <p className="mt-3 text-sm text-red-400">
                  {projectError}
                </p>
              )}
            </div>
          )}

          {/* Projects Grid */}
          {projectsLoading ? (
            <div className="text-sm text-slate-500">
              Loading projects...
            </div>
          ) : projectsError ? (
            <div className="rounded-2xl border border-red-500/30 bg-red-950/20 p-6 text-sm text-red-400">
              Failed to load projects.
              <button
                onClick={() => refetchProjects()}
                className="ml-3 underline"
              >
                Retry
              </button>
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 p-12 text-center">
              <FolderKanban className="h-10 w-10 text-slate-600 mx-auto mb-3" />

              <h3 className="text-base font-semibold text-white">
                No projects yet
              </h3>

              <p className="text-sm text-slate-400 mt-1 mb-4">
                Create your first project to start tracking tasks with Kanban boards.
              </p>

              <button
                onClick={() => setShowNewProject(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
              >
                <Plus className="h-4 w-4" />
                Create Project
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((proj) => (
                <button
                  key={proj.id}
                  type="button"
                  disabled={openingProjectId !== null}
                  onClick={() => handleOpenProject(proj.id)}
                  className="group text-left cursor-pointer rounded-2xl bg-slate-900 border border-slate-800 p-5 hover:border-indigo-500/50 hover:shadow-xl hover:shadow-indigo-950/20 transition relative disabled:opacity-60 disabled:cursor-wait"
                >
                  <div className="flex items-start justify-between">
                    <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-400 text-xs font-mono font-semibold border border-indigo-500/20">
                      {proj.key}
                    </span>

                    <ChevronRight className="h-4 w-4 text-slate-600 group-hover:text-indigo-400 group-hover:translate-x-0.5 transition" />
                  </div>

                  <h3 className="text-base font-semibold text-white mt-3 group-hover:text-indigo-300 transition">
                    {openingProjectId === proj.id
                      ? 'Opening project...'
                      : proj.name}
                  </h3>

                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                    {proj.description || 'No description provided.'}
                  </p>

                  <div className="mt-4 pt-4 border-t border-slate-800/60 flex items-center justify-between text-xs text-slate-500">
                    <span>{proj.taskCount || 0} tasks</span>
                    <span>{proj.boardCount ?? 0} boards</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </main>
  );
}
