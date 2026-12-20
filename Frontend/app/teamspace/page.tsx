'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  Columns3,
  Copy,
  Crown,
  ExternalLink,
  FileText,
  Folder,
  FolderKanban,
  Hash,
  LayoutDashboard,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import { useAuth } from '../../src/context/AuthContext';
import api from '../../src/lib/api';
import TiptapEditor from '../../src/components/TiptapEditor';
import TeamspaceChat from '../../src/components/TeamspaceChat';
import type { Board, Project, Workspace, WorkspaceMember } from '../../src/types';

interface NoteItem {
  id: string;
  projectId?: string | null;
  title: string;
  content: unknown;
  updatedAt: string;
  createdBy?: { id: string; name: string; avatarUrl?: string | null } | null;
}

interface PlannerTask {
  id: string;
  number: number;
  title: string;
  priority: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  version: number;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  board: { id: string; name: string };
  column: { id: string; name: string; isDone: boolean };
}

type ProjectTab = 'kanban' | 'notes' | 'planner';
type SidebarSection =
  | 'overview'
  | 'chat-channels'
  | 'chat-voice'
  | 'planner'
  | 'notes';

export default function TeamspacePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    user,
    workspaces,
    activeWorkspace,
    setActiveWorkspace,
    refreshUserData,
    isLoading: authLoading,
  } = useAuth();

  // Search & Ctrl+K
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Workspace creation
  const [showNewSpace, setShowNewSpace] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState('');

  // Member invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'MEMBER' | 'GUEST'>('MEMBER');
  const [inviteLink, setInviteLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [memberError, setMemberError] = useState('');

  // Project creation & selection
  const [showNewProject, setShowNewProject] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [projectError, setProjectError] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProjectTab>('planner');
  const [sidebarSection, setSidebarSection] = useState<SidebarSection>('overview');

  // Board creation inside project
  const [newBoardName, setNewBoardName] = useState('');

  // Project Notes state
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteSaveStatus, setNoteSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const noteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Project Planner quick-schedule state
  const [schedulingTask, setSchedulingTask] = useState<PlannerTask | null>(null);
  const [scheduleStart, setScheduleStart] = useState('');
  const [scheduleDue, setScheduleDue] = useState('');

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const myRole = (activeWorkspace?.role || activeWorkspace?.myRole || 'MEMBER').toUpperCase();
  const canManage = myRole === 'OWNER' || myRole === 'ADMIN';

  // Fetch Teamspace Members
  const { data: members = [], isLoading: membersLoading } = useQuery<WorkspaceMember[]>({
    queryKey: ['workspace-members', activeWorkspace?.id],
    queryFn: async () => {
      const res = await api.get(`/workspaces/${activeWorkspace!.id}/members`);
      return res.data.members || [];
    },
    enabled: !!activeWorkspace?.id,
  });

  // Fetch Teamspace Projects (only projects created in Teamspace)
  const { data: projects = [], isLoading: projectsLoading } = useQuery<Project[]>({
    queryKey: ['teamspace-projects', activeWorkspace?.id],
    queryFn: async () => {
      const res = await api.get(`/workspaces/${activeWorkspace!.id}/projects?teamspace=true`);
      return res.data.projects || [];
    },
    enabled: !!activeWorkspace?.id,
  });

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)
    );
  }, [members, searchQuery]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.name.toLowerCase().includes(q) || p.key.toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  const activeProject =
    filteredProjects.find((p) => p.id === selectedProjectId) ||
    filteredProjects[0] ||
    projects[0] ||
    null;

  useEffect(() => {
    if (activeProject && activeProject.id !== selectedProjectId) {
      setSelectedProjectId(activeProject.id);
    } else if (!activeProject) {
      setSelectedProjectId(null);
    }
  }, [activeProject?.id]);

  // Fetch Boards for selected project
  const { data: boards = [], isLoading: boardsLoading } = useQuery<Board[]>({
    queryKey: ['project-boards', activeProject?.id],
    queryFn: async () => {
      const res = await api.get(`/projects/${activeProject!.id}/boards`);
      return res.data.boards || [];
    },
    enabled: !!activeProject?.id && activeTab === 'kanban',
  });

  // Fetch Notes for selected project
  const { data: notes = [], isLoading: notesLoading } = useQuery<NoteItem[]>({
    queryKey: ['project-notes', activeWorkspace?.id, activeProject?.id],
    queryFn: async () => {
      const res = await api.get(
        `/workspaces/${activeWorkspace!.id}/notes?projectId=${activeProject!.id}`
      );
      return res.data.notes || [];
    },
    enabled: !!activeWorkspace?.id && !!activeProject?.id && (activeTab === 'notes' || sidebarSection === 'notes'),
  });

  const activeNote = notes.find((n) => n.id === selectedNoteId) || notes[0] || null;

  useEffect(() => {
    if (activeNote && activeNote.id !== selectedNoteId) {
      setSelectedNoteId(activeNote.id);
      setNoteTitle(activeNote.title);
    } else if (activeNote) {
      setNoteTitle(activeNote.title);
    }
  }, [activeNote?.id]);

  // Fetch Planner tasks for selected project
  const { data: plannerData, isLoading: plannerLoading } = useQuery<{
    tasks: PlannerTask[];
    unscheduledTasks: PlannerTask[];
  }>({
    queryKey: ['project-planner', activeWorkspace?.id, activeProject?.id],
    queryFn: async () => {
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();
      const to = new Date(now.getFullYear(), now.getMonth() + 2, 0, 23, 59, 59).toISOString();
      const res = await api.get(
        `/planner?workspaceId=${activeWorkspace!.id}&projectId=${activeProject!.id}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      );
      return res.data;
    },
    enabled: !!activeWorkspace?.id && !!activeProject?.id && (activeTab === 'planner' || sidebarSection === 'planner'),
  });

  // Mutations
  const createSpaceMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post('/workspaces', { name });
      return res.data.workspace as Workspace;
    },
    onSuccess: async (ws) => {
      await refreshUserData();
      setActiveWorkspace(ws);
      setNewSpaceName('');
      setShowNewSpace(false);
    },
  });

  const inviteMutation = useMutation({
    mutationFn: async (payload: { email: string; role: string }) => {
      const res = await api.post(`/workspaces/${activeWorkspace!.id}/invites`, payload);
      return res.data;
    },
    onSuccess: (data) => {
      setMemberError('');
      setInviteEmail('');
      setInviteLink(data.invite?.inviteLink || '');
    },
    onError: (err: unknown) => {
      setMemberError(
        axios.isAxiosError(err) ? err.response?.data?.error || 'Failed to send invite.' : 'Failed to send invite.'
      );
    },
  });

  const roleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      await api.patch(`/workspaces/${activeWorkspace!.id}/members/${userId}`, { role });
    },
    onSuccess: () => {
      setMemberError('');
      queryClient.invalidateQueries({ queryKey: ['workspace-members', activeWorkspace?.id] });
    },
    onError: (err: unknown) => {
      setMemberError(
        axios.isAxiosError(err) ? err.response?.data?.error || 'Failed to update role.' : 'Failed to update role.'
      );
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (userId: string) => {
      await api.delete(`/workspaces/${activeWorkspace!.id}/members/${userId}`);
    },
    onSuccess: () => {
      setMemberError('');
      queryClient.invalidateQueries({ queryKey: ['workspace-members', activeWorkspace?.id] });
    },
    onError: (err: unknown) => {
      setMemberError(
        axios.isAxiosError(err) ? err.response?.data?.error || 'Failed to remove member.' : 'Failed to remove member.'
      );
    },
  });

  const createProjectMutation = useMutation({
    mutationFn: async (payload: { name: string; key: string }) => {
      const res = await api.post(`/workspaces/${activeWorkspace!.id}/projects`, {
        ...payload,
        isTeamspace: true,
      });
      return res.data.project as Project;
    },
    onSuccess: (proj) => {
      queryClient.invalidateQueries({ queryKey: ['teamspace-projects', activeWorkspace?.id] });
      setSelectedProjectId(proj.id);
      setProjectName('');
      setProjectKey('');
      setProjectError('');
      setShowNewProject(false);
    },
    onError: (err: unknown) => {
      setProjectError(
        axios.isAxiosError(err) ? err.response?.data?.error || 'Failed to create project.' : 'Failed to create project.'
      );
    },
  });

  const createBoardMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post(`/projects/${activeProject!.id}/boards`, { name });
      return res.data.board as Board;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-boards', activeProject?.id] });
      setNewBoardName('');
    },
  });

  const createNoteMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/workspaces/${activeWorkspace!.id}/notes`, {
        title: `${activeProject!.key} Note`,
        projectId: activeProject!.id,
      });
      return res.data.note as NoteItem;
    },
    onSuccess: (note) => {
      queryClient.invalidateQueries({
        queryKey: ['project-notes', activeWorkspace?.id, activeProject?.id],
      });
      setSelectedNoteId(note.id);
      setNoteTitle(note.title);
      setNoteSaveStatus('saved');
    },
  });

  const scheduleTaskMutation = useMutation({
    mutationFn: async (payload: { task: PlannerTask; startDate: string; dueDate: string }) => {
      await api.patch(`/planner/tasks/${payload.task.id}/schedule`, {
        boardId: payload.task.board.id,
        version: payload.task.version,
        startDate: payload.startDate ? new Date(`${payload.startDate}T00:00:00.000Z`).toISOString() : null,
        dueDate: payload.dueDate ? new Date(`${payload.dueDate}T23:59:59.000Z`).toISOString() : null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['project-planner', activeWorkspace?.id, activeProject?.id],
      });
      setSchedulingTask(null);
    },
  });

  const scheduleNoteAutoSave = (
    noteId: string,
    payload: { title?: string; content?: unknown }
  ) => {
    setNoteSaveStatus('saving');
    if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
    noteTimerRef.current = setTimeout(async () => {
      try {
        await api.patch(`/notes/${noteId}`, payload);
        setNoteSaveStatus('saved');
        queryClient.invalidateQueries({
          queryKey: ['project-notes', activeWorkspace?.id, activeProject?.id],
        });
      } catch {
        setNoteSaveStatus('error');
      }
    }, 700);
  };

  if (authLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090b18] text-slate-400 text-sm">
        Loading Teamspace...
      </div>
    );
  }

  const scheduledTasks = plannerData?.tasks || [];
  const unscheduledTasks = plannerData?.unscheduledTasks || [];

  return (
    <div className="min-h-screen bg-[#090b18] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="h-16 border-b border-indigo-500/10 bg-[#0d1022]/90 px-6 flex items-center justify-between gap-4 backdrop-blur-md sticky top-0 z-30">
        <div className="flex items-center gap-4 flex-1 min-w-0">
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>

          {/* Search Bar with Ctrl + K */}
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search teams, projects..."
              className="w-full rounded-xl bg-[#13162b] border border-indigo-500/15 pl-10 pr-16 py-2 text-xs text-white placeholder-slate-400 focus:border-indigo-500/60 focus:outline-none transition"
            />
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md bg-slate-800/80 border border-slate-700/80 px-1.5 py-0.5 text-[10px] font-mono text-slate-400">
              Ctrl + K
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowNewSpace((v) => !v)}
            className="hidden sm:flex items-center gap-1.5 rounded-xl bg-[#151933] border border-indigo-500/20 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-600/20 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            New Space
          </button>

          <Link
            href="/planner"
            title="Planner & Notifications"
            className="relative p-2 rounded-xl bg-[#13162b] border border-indigo-500/15 text-slate-300 hover:text-white transition"
          >
            <Bell className="h-4 w-4" />
            <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-rose-500" />
          </Link>

          {/* Workspace Switcher Pill */}
          <div className="flex items-center gap-2 rounded-xl bg-[#13162b] border border-indigo-500/20 px-2.5 py-1.5">
            <div className="h-6 w-6 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-[11px] font-bold text-white">
              {(activeWorkspace?.name || user.name).slice(0, 1).toUpperCase()}
            </div>
            <select
              value={activeWorkspace?.id || ''}
              onChange={(e) => {
                const ws = workspaces.find((w) => w.id === e.target.value);
                if (ws) setActiveWorkspace(ws);
              }}
              className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer pr-1"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id} className="bg-slate-900 text-white">
                  {ws.name} ({ws.role || ws.myRole || 'MEMBER'})
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {/* Create Teamspace Inline Bar */}
      {showNewSpace && (
        <div className="border-b border-indigo-500/20 bg-indigo-950/30 px-6 py-3.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newSpaceName.trim()) createSpaceMutation.mutate(newSpaceName.trim());
            }}
            className="max-w-xl mx-auto flex items-center gap-2.5"
          >
            <input
              type="text"
              required
              placeholder="New Teamspace Name (e.g. Engineering Team)"
              value={newSpaceName}
              onChange={(e) => setNewSpaceName(e.target.value)}
              className="flex-1 rounded-xl bg-[#13162b] border border-indigo-500/30 px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={createSpaceMutation.isPending}
              className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {createSpaceMutation.isPending ? 'Creating...' : 'Create'}
            </button>
            <button
              type="button"
              onClick={() => setShowNewSpace(false)}
              className="rounded-xl bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700"
            >
              Cancel
            </button>
          </form>
        </div>
      )}

      {/* Body with Teamspace Sidebar */}
      <div className="flex-1 flex min-h-0">
        {/* Left Teamspace Sidebar */}
        <aside className="w-60 shrink-0 border-r border-indigo-500/10 bg-[#0c0e1e]/90 p-4 hidden md:flex flex-col justify-between">
          <div className="space-y-6">
            <div>
              <div className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-indigo-300/80">
                Teamspace
              </div>

              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => setSidebarSection('overview')}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                    sidebarSection === 'overview'
                      ? 'bg-indigo-500/20 text-white border border-indigo-500/30'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                  }`}
                >
                  <LayoutDashboard className="h-4 w-4 text-indigo-400" />
                  Overview
                </button>

                {/* Chat Tree */}
                <div className="pt-2">
                  <div className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-slate-300">
                    <MessageSquare className="h-4 w-4 text-indigo-400" />
                    Chat
                  </div>
                  <div className="ml-4 pl-3 border-l border-indigo-500/20 space-y-1 mt-1">
                    <button
                      type="button"
                      onClick={() => setSidebarSection('chat-channels')}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        sidebarSection === 'chat-channels'
                          ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/30'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                      }`}
                    >
                      <Hash className="h-3.5 w-3.5 text-indigo-400" />
                      Channels
                    </button>
                    <button
                      type="button"
                      onClick={() => setSidebarSection('chat-voice')}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        sidebarSection === 'chat-voice'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                      Voice
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSidebarSection('planner');
                    setActiveTab('planner');
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                    sidebarSection === 'planner'
                      ? 'bg-indigo-500/20 text-white border border-indigo-500/30'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                  }`}
                >
                  <CalendarDays className="h-4 w-4 text-indigo-400" />
                  Planner
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSidebarSection('notes');
                    setActiveTab('notes');
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                    sidebarSection === 'notes'
                      ? 'bg-indigo-500/20 text-white border border-indigo-500/30'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                  }`}
                >
                  <FileText className="h-4 w-4 text-indigo-400" />
                  Notes
                </button>
              </nav>
            </div>
          </div>

          <div className="rounded-xl bg-[#13162b] border border-indigo-500/15 p-3 text-[11px] text-slate-400">
            <div className="font-semibold text-white truncate">{activeWorkspace?.name}</div>
            <div className="mt-0.5">{members.length} teamspace members</div>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 min-w-0 p-6 overflow-y-auto">
          {/* Mobile Section Switcher */}
          <div className="flex md:hidden flex-wrap gap-1.5 mb-4">
            {(
              [
                ['overview', 'Overview'],
                ['chat-channels', 'Channels'],
                ['chat-voice', 'Voice'],
                ['planner', 'Planner'],
                ['notes', 'Notes'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setSidebarSection(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  sidebarSection === key
                    ? 'bg-indigo-500/20 border-indigo-500/40 text-white'
                    : 'bg-[#13162b] border-indigo-500/15 text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {sidebarSection === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-[1300px] mx-auto items-start">
        {/* Left Column: Invite Members + Teamspace Members */}
        <section className="lg:col-span-4 space-y-5">
          {/* Invite Members Card */}
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#23205a] via-[#171738] to-[#111326] border border-indigo-500/25 p-5 shadow-xl shadow-indigo-950/30 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-indigo-300" />
                  Invite Members
                </h2>
                <p className="text-xs text-indigo-200/70 mt-1">
                  Add your team members to this workspace
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-indigo-500/20 border border-indigo-400/25 flex items-center justify-center shrink-0">
                <Users className="h-5 w-5 text-indigo-300" />
              </div>
            </div>

            {memberError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
                {memberError}
              </div>
            )}

            {canManage ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (inviteEmail.trim()) {
                    inviteMutation.mutate({ email: inviteEmail.trim(), role: inviteRole });
                  }
                }}
                className="space-y-3"
              >
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    placeholder="teammate@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="w-full rounded-xl bg-[#0e1024]/90 border border-indigo-500/20 pl-10 pr-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none"
                  />
                </div>

                <div className="relative">
                  <Shield className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as 'ADMIN' | 'MEMBER' | 'GUEST')}
                    className="w-full rounded-xl bg-[#0e1024]/90 border border-indigo-500/20 pl-10 pr-3.5 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
                  >
                    <option value="MEMBER" className="bg-slate-900">Member (Full Project Access)</option>
                    <option value="ADMIN" className="bg-slate-900">Admin</option>
                    <option value="GUEST" className="bg-slate-900">Guest</option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={inviteMutation.isPending}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/30 hover:opacity-95 disabled:opacity-50 transition"
                >
                  <Send className="h-3.5 w-3.5" />
                  {inviteMutation.isPending ? 'Sending...' : 'Send Invite'}
                </button>
              </form>
            ) : (
              <p className="text-xs text-indigo-200/70">
                Only Teamspace Owners and Admins can invite new members.
              </p>
            )}

            {inviteLink && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3 py-2">
                <span className="text-xs text-emerald-300 truncate">{inviteLink}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(inviteLink);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-white shrink-0"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>

          {/* Teamspace Members Card */}
          <div className="rounded-2xl bg-[#111326]/95 border border-indigo-500/15 p-5 space-y-3 shadow-xl">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-400" />
              Teamspace Members ({filteredMembers.length})
            </h2>

            {membersLoading ? (
              <div className="text-xs text-slate-500 py-2">Loading members...</div>
            ) : (
              <div className="divide-y divide-indigo-500/10">
                {filteredMembers.map((m) => {
                  const isSelf = m.userId === user.id;
                  const isOwner = m.role === 'OWNER';

                  return (
                    <div key={m.id} className="flex items-center justify-between py-3 gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-9 w-9 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-xs font-bold text-white shrink-0 shadow-md shadow-indigo-600/20">
                          {m.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {m.name} {isSelf && <span className="text-slate-400 font-normal">(You)</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{m.email}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isOwner ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold tracking-wider text-emerald-300">
                            <Crown className="h-3 w-3 text-amber-400" />
                            OWNER
                          </span>
                        ) : !canManage ? (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-800/80 text-[10px] font-semibold text-slate-300">
                            {m.role}
                          </span>
                        ) : (
                          <select
                            value={m.role}
                            onChange={(e) =>
                              roleMutation.mutate({ userId: m.userId, role: e.target.value })
                            }
                            className="rounded-lg bg-[#0d1022] border border-indigo-500/20 px-2 py-1 text-[11px] text-slate-200 focus:outline-none"
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="MEMBER">MEMBER</option>
                            <option value="GUEST">GUEST</option>
                          </select>
                        )}

                        {!isOwner && (canManage || isSelf) && (
                          <button
                            onClick={() => removeMutation.mutate(m.userId)}
                            title={isSelf ? 'Leave teamspace' : 'Remove member'}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Teamspace Projects Hero + Tabs Panel */}
        <section className="lg:col-span-8 space-y-5">
          {/* Teamspace Projects Gradient Banner */}
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#171a3e] via-[#26225a] to-[#46318f] border border-indigo-400/25 p-6 shadow-xl shadow-indigo-950/30 space-y-5">
            {/* Decorative floating folder & sparkles */}
            <div className="pointer-events-none absolute -bottom-4 right-6 opacity-25 flex items-end gap-2">
              <Folder className="h-28 w-28 text-indigo-300 fill-indigo-400/40" />
              <Sparkles className="h-8 w-8 text-violet-200 mb-6" />
            </div>

            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2.5">
                  <FolderKanban className="h-5 w-5 text-indigo-300" />
                  Teamspace Projects
                </h2>
                <p className="text-xs text-indigo-100/75 mt-1">
                  Projects, Kanban boards, notes, and planner are shared with all members in{' '}
                  <span className="text-white font-semibold">{activeWorkspace?.name}</span>.
                </p>
              </div>

              <button
                onClick={() => setShowNewProject((v) => !v)}
                className="flex items-center gap-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-900/40 transition"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Project
              </button>
            </div>

            {showNewProject && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (projectName.trim() && projectKey.trim()) {
                    createProjectMutation.mutate({
                      name: projectName.trim(),
                      key: projectKey.trim().toUpperCase(),
                    });
                  }
                }}
                className="relative rounded-xl bg-[#0e1024]/80 border border-indigo-400/30 p-3.5 space-y-2.5 backdrop-blur-sm"
              >
                {projectError && <div className="text-xs text-rose-400">{projectError}</div>}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    required
                    placeholder="Project Name (e.g. Mobile App)"
                    value={projectName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setProjectName(v);
                      setProjectKey(v.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase());
                    }}
                    className="flex-1 rounded-xl bg-slate-900/90 border border-slate-700 px-3 py-2 text-xs text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    maxLength={6}
                    placeholder="KEY"
                    value={projectKey}
                    onChange={(e) => setProjectKey(e.target.value.toUpperCase())}
                    className="w-24 rounded-xl bg-slate-900/90 border border-slate-700 px-3 py-2 text-xs font-mono uppercase text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={createProjectMutation.isPending}
                    className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
                  >
                    {createProjectMutation.isPending ? 'Creating...' : 'Create'}
                  </button>
                </div>
              </form>
            )}

            {/* Project Pills */}
            <div className="relative flex flex-wrap items-center gap-2">
              {projectsLoading ? (
                <span className="text-xs text-indigo-200/70">Loading projects...</span>
              ) : filteredProjects.length === 0 ? (
                <span className="text-xs text-indigo-200/70">
                  No projects yet. Click &quot;+ Add Project&quot; to get started.
                </span>
              ) : (
                filteredProjects.map((proj) => {
                  const isSelected = activeProject?.id === proj.id;
                  return (
                    <button
                      key={proj.id}
                      onClick={() => {
                        setSelectedProjectId(proj.id);
                        setSelectedNoteId(null);
                      }}
                      className={`px-4 py-1.5 rounded-full text-xs font-semibold transition border ${
                        isSelected
                          ? 'bg-indigo-500 border-indigo-300/40 text-white shadow-lg shadow-indigo-900/50'
                          : 'bg-[#12142d]/70 border-white/10 text-indigo-100/80 hover:bg-[#1a1d42] hover:text-white'
                      }`}
                    >
                      {proj.name}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Project Collaboration Card */}
          {activeProject && (
            <div className="rounded-2xl bg-[#111326]/95 border border-indigo-500/15 overflow-hidden shadow-xl">
              {/* Tabs Header */}
              <div className="px-6 pt-3 border-b border-indigo-500/15 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setActiveTab('kanban')}
                    className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition ${
                      activeTab === 'kanban'
                        ? 'border-indigo-400 text-white'
                        : 'border-transparent text-slate-400 hover:text-white'
                    }`}
                  >
                    <Columns3 className="h-4 w-4 text-indigo-300" />
                    Kanban Board
                  </button>
                  <button
                    onClick={() => setActiveTab('notes')}
                    className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition ${
                      activeTab === 'notes'
                        ? 'border-indigo-400 text-white'
                        : 'border-transparent text-slate-400 hover:text-white'
                    }`}
                  >
                    <FileText className="h-4 w-4 text-indigo-300" />
                    Shared Notes
                  </button>
                  <button
                    onClick={() => setActiveTab('planner')}
                    className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition ${
                      activeTab === 'planner'
                        ? 'border-indigo-400 text-white'
                        : 'border-transparent text-slate-400 hover:text-white'
                    }`}
                  >
                    <CalendarDays className="h-4 w-4 text-indigo-300" />
                    Project Planner
                  </button>
                </div>

                <span className="flex items-center gap-1.5 text-[11px] text-slate-400 pb-2">
                  <Users className="h-3.5 w-3.5 text-slate-500" />
                  Shared with {members.length} teamspace {members.length === 1 ? 'member' : 'members'}
                </span>
              </div>

              {/* Tab 1: Kanban Board */}
              {activeTab === 'kanban' && (
                <div className="p-6 space-y-4">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (newBoardName.trim()) createBoardMutation.mutate(newBoardName.trim());
                    }}
                    className="flex gap-2.5"
                  >
                    <input
                      type="text"
                      placeholder="New Kanban board name (e.g. Sprint 1)"
                      value={newBoardName}
                      onChange={(e) => setNewBoardName(e.target.value)}
                      className="flex-1 rounded-xl bg-[#0d1022] border border-indigo-500/20 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={createBoardMutation.isPending}
                      className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                    >
                      {createBoardMutation.isPending ? 'Creating...' : 'Create Board'}
                    </button>
                  </form>

                  {boardsLoading ? (
                    <div className="text-xs text-slate-500">Loading boards...</div>
                  ) : boards.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-indigo-500/20 p-8 text-center text-xs text-slate-400">
                      No Kanban boards yet for <span className="text-white">{activeProject.name}</span>.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {boards.map((board) => (
                        <Link
                          key={board.id}
                          href={`/boards/${board.id}`}
                          className="group rounded-xl bg-[#0d1022] border border-indigo-500/15 p-4 hover:border-indigo-400/50 transition flex items-center justify-between"
                        >
                          <div>
                            <div className="text-sm font-semibold text-white group-hover:text-indigo-300 transition">
                              {board.name}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Visibility: {board.visibility}
                            </div>
                          </div>
                          <ExternalLink className="h-4 w-4 text-slate-500 group-hover:text-indigo-400" />
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Shared Notes (Tiptap) */}
              {activeTab === 'notes' && (
                <div className="p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {notes.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => {
                            setSelectedNoteId(n.id);
                            setNoteTitle(n.title);
                            setNoteSaveStatus('idle');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                            activeNote?.id === n.id
                              ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                              : 'bg-[#0d1022] border-indigo-500/15 text-slate-400 hover:text-white'
                          }`}
                        >
                          {n.title || 'Untitled'}
                        </button>
                      ))}
                      <button
                        onClick={() => createNoteMutation.mutate()}
                        disabled={createNoteMutation.isPending}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 text-xs font-semibold text-white hover:bg-indigo-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        New Note
                      </button>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      {noteSaveStatus === 'saving' && (
                        <span className="flex items-center gap-1 text-slate-400">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Saving...
                        </span>
                      )}
                      {noteSaveStatus === 'saved' && (
                        <span className="flex items-center gap-1 text-emerald-400">
                          <Check className="h-3 w-3" />
                          Saved
                        </span>
                      )}
                      <Link
                        href="/notes"
                        className="text-indigo-400 hover:text-indigo-300 text-xs font-medium"
                      >
                        Full Notes View
                      </Link>
                    </div>
                  </div>

                  {notesLoading ? (
                    <div className="text-xs text-slate-500 py-4">Loading project notes...</div>
                  ) : activeNote ? (
                    <div className="rounded-xl bg-[#0d1022] border border-indigo-500/15 p-5">
                      <input
                        type="text"
                        value={noteTitle}
                        placeholder="Note title..."
                        onChange={(e) => {
                          const v = e.target.value;
                          setNoteTitle(v);
                          scheduleNoteAutoSave(activeNote.id, { title: v });
                        }}
                        className="w-full bg-transparent text-2xl font-bold text-white placeholder-slate-600 focus:outline-none mb-4"
                      />
                      <TiptapEditor
                        noteId={activeNote.id}
                        initialContent={activeNote.content}
                        onChange={(content) => scheduleNoteAutoSave(activeNote.id, { content })}
                      />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-indigo-500/20 p-8 text-center text-xs text-slate-400">
                      No shared notes for <span className="text-white">{activeProject.name}</span> yet. Click &quot;New Note&quot; to start collaborating.
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Project Planner */}
              {activeTab === 'planner' && (
                <div className="p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-slate-300">
                      <CalendarDays className="h-4 w-4 text-slate-400" />
                      Schedule project tasks so every teamspace member sees deadlines in the Planner.
                    </div>
                    <Link
                      href="/planner"
                      className="flex items-center gap-1.5 rounded-xl bg-[#161a36] border border-indigo-500/25 px-3.5 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/20 transition"
                    >
                      Open Full Calendar
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  {schedulingTask && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        scheduleTaskMutation.mutate({
                          task: schedulingTask,
                          startDate: scheduleStart,
                          dueDate: scheduleDue,
                        });
                      }}
                      className="rounded-xl bg-[#0d1022] border border-indigo-500/40 p-4 space-y-3"
                    >
                      <div className="text-xs font-semibold text-white">
                        Schedule {activeProject.key}-{schedulingTask.number}: {schedulingTask.title}
                      </div>
                      <div className="flex flex-wrap gap-3 items-end">
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Start Date</label>
                          <input
                            type="date"
                            value={scheduleStart}
                            onChange={(e) => setScheduleStart(e.target.value)}
                            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Due Date</label>
                          <input
                            type="date"
                            value={scheduleDue}
                            onChange={(e) => setScheduleDue(e.target.value)}
                            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-white"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={scheduleTaskMutation.isPending}
                          className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
                        >
                          Save Dates
                        </button>
                        <button
                          type="button"
                          onClick={() => setSchedulingTask(null)}
                          className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {plannerLoading ? (
                    <div className="text-xs text-slate-500 py-4">Loading project schedule...</div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Scheduled Box */}
                      <div className="relative overflow-hidden rounded-2xl bg-[#161932]/90 border border-indigo-500/15 p-5 min-h-[140px] flex flex-col justify-between">
                        <div className="flex items-center gap-2.5">
                          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                          <h3 className="text-xs font-bold tracking-wider uppercase text-emerald-400">
                            SCHEDULED ({scheduledTasks.length})
                          </h3>
                        </div>

                        {scheduledTasks.length === 0 ? (
                          <div className="flex items-center justify-between mt-3">
                            <p className="text-xs text-slate-400">No scheduled tasks yet.</p>
                            <CalendarDays className="h-14 w-14 text-indigo-400/20" />
                          </div>
                        ) : (
                          <div className="space-y-2 mt-3">
                            {scheduledTasks.map((t) => (
                              <div
                                key={t.id}
                                className="flex items-center justify-between gap-2 rounded-xl bg-[#0d1022] border border-indigo-500/15 px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-white truncate">
                                    <span className="font-mono text-indigo-400 mr-1.5">
                                      {activeProject.key}-{t.number}
                                    </span>
                                    {t.title}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {t.startDate ? t.startDate.slice(0, 10) : '—'} →{' '}
                                    {t.dueDate ? t.dueDate.slice(0, 10) : '—'}
                                  </div>
                                </div>
                                <button
                                  onClick={() => {
                                    setSchedulingTask(t);
                                    setScheduleStart(t.startDate ? t.startDate.slice(0, 10) : '');
                                    setScheduleDue(t.dueDate ? t.dueDate.slice(0, 10) : '');
                                  }}
                                  className="text-[11px] text-indigo-400 hover:text-indigo-300 shrink-0"
                                >
                                  Edit
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Unscheduled Box */}
                      <div className="relative overflow-hidden rounded-2xl bg-[#161932]/90 border border-indigo-500/15 p-5 min-h-[140px] flex flex-col justify-between">
                        <div className="flex items-center gap-2.5">
                          <CheckCircle2 className="h-5 w-5 text-slate-500 shrink-0" />
                          <h3 className="text-xs font-bold tracking-wider uppercase text-slate-300">
                            UNSCHEDULED ({unscheduledTasks.length})
                          </h3>
                        </div>

                        {unscheduledTasks.length === 0 ? (
                          <div className="flex items-center justify-between mt-3">
                            <p className="text-xs text-slate-400">All tasks are scheduled!</p>
                            <Sparkles className="h-14 w-14 text-indigo-400/20" />
                          </div>
                        ) : (
                          <div className="space-y-2 mt-3">
                            {unscheduledTasks.map((t) => (
                              <div
                                key={t.id}
                                className="flex items-center justify-between gap-2 rounded-xl bg-[#0d1022] border border-indigo-500/15 px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-white truncate">
                                    <span className="font-mono text-indigo-400 mr-1.5">
                                      {activeProject.key}-{t.number}
                                    </span>
                                    {t.title}
                                  </div>
                                  <div className="text-[11px] text-slate-400">{t.column.name}</div>
                                </div>
                                <button
                                  onClick={() => {
                                    setSchedulingTask(t);
                                    setScheduleStart('');
                                    setScheduleDue('');
                                  }}
                                  className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300 shrink-0"
                                >
                                  Schedule
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
          )}

          {(sidebarSection === 'chat-channels' || sidebarSection === 'chat-voice') &&
            activeWorkspace && (
              <div className="max-w-[1200px] mx-auto space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-white">
                      {sidebarSection === 'chat-voice'
                        ? 'Teamspace Voice Channels'
                        : 'Teamspace Chat & Channels'}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {sidebarSection === 'chat-voice'
                        ? 'Click Voice Lounge or Standup Room in the sidebar to start a live WebRTC call.'
                        : 'Real-time channels, direct messages, threads, reactions, and file sharing.'}
                    </p>
                  </div>
                </div>
                <TeamspaceChat
                  workspaceId={activeWorkspace.id}
                  currentUser={{ id: user.id, name: user.name }}
                  members={members}
                />
              </div>
            )}

          {(sidebarSection === 'planner' || sidebarSection === 'notes') && (
            <div className="max-w-[1100px] mx-auto space-y-5">
              {/* Project Selector */}
              <div className="rounded-2xl bg-[#111326] border border-indigo-500/15 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400 mr-1">
                    Project:
                  </span>
                  {projects.map((proj) => (
                    <button
                      key={proj.id}
                      onClick={() => {
                        setSelectedProjectId(proj.id);
                        setSelectedNoteId(null);
                      }}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                        activeProject?.id === proj.id
                          ? 'bg-indigo-500 border-indigo-300/40 text-white'
                          : 'bg-[#0d1022] border-indigo-500/15 text-slate-400 hover:text-white'
                      }`}
                    >
                      {proj.name}
                    </button>
                  ))}
                </div>
              </div>

              {!activeProject ? (
                <div className="rounded-2xl border border-dashed border-indigo-500/20 p-10 text-center text-xs text-slate-400">
                  Create a project in Overview first to use Teamspace{' '}
                  {sidebarSection === 'planner' ? 'Planner' : 'Notes'}.
                </div>
              ) : sidebarSection === 'planner' ? (
                <div className="rounded-2xl bg-[#111326] border border-indigo-500/15 p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 text-indigo-400" />
                      {activeProject.name} — Project Planner
                    </h2>
                    <Link
                      href="/planner"
                      className="flex items-center gap-1.5 rounded-xl bg-[#161a36] border border-indigo-500/25 px-3.5 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/20"
                    >
                      Open Full Calendar
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-2xl bg-[#161932]/90 border border-indigo-500/15 p-5 space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                        SCHEDULED ({scheduledTasks.length})
                      </h3>
                      {scheduledTasks.length === 0 ? (
                        <p className="text-xs text-slate-400">No scheduled tasks yet.</p>
                      ) : (
                        scheduledTasks.map((t) => (
                          <div
                            key={t.id}
                            className="rounded-xl bg-[#0d1022] border border-indigo-500/15 px-3 py-2 text-xs text-white"
                          >
                            <span className="font-mono text-indigo-400 mr-1.5">
                              {activeProject.key}-{t.number}
                            </span>
                            {t.title}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="rounded-2xl bg-[#161932]/90 border border-indigo-500/15 p-5 space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                        UNSCHEDULED ({unscheduledTasks.length})
                      </h3>
                      {unscheduledTasks.length === 0 ? (
                        <p className="text-xs text-slate-400">All tasks are scheduled!</p>
                      ) : (
                        unscheduledTasks.map((t) => (
                          <div
                            key={t.id}
                            className="rounded-xl bg-[#0d1022] border border-indigo-500/15 px-3 py-2 text-xs text-white"
                          >
                            <span className="font-mono text-indigo-400 mr-1.5">
                              {activeProject.key}-{t.number}
                            </span>
                            {t.title}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#111326] border border-indigo-500/15 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {notes.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => {
                            setSelectedNoteId(n.id);
                            setNoteTitle(n.title);
                            setNoteSaveStatus('idle');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                            activeNote?.id === n.id
                              ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                              : 'bg-[#0d1022] border-indigo-500/15 text-slate-400 hover:text-white'
                          }`}
                        >
                          {n.title || 'Untitled'}
                        </button>
                      ))}
                      <button
                        onClick={() => createNoteMutation.mutate()}
                        disabled={createNoteMutation.isPending}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 text-xs font-semibold text-white hover:bg-indigo-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        New Note
                      </button>
                    </div>
                    <div className="text-xs">
                      {noteSaveStatus === 'saving' && (
                        <span className="text-slate-400">Saving...</span>
                      )}
                      {noteSaveStatus === 'saved' && (
                        <span className="text-emerald-400">Saved</span>
                      )}
                    </div>
                  </div>

                  {activeNote ? (
                    <div className="rounded-xl bg-[#0d1022] border border-indigo-500/15 p-5">
                      <input
                        type="text"
                        value={noteTitle}
                        placeholder="Note title..."
                        onChange={(e) => {
                          const v = e.target.value;
                          setNoteTitle(v);
                          scheduleNoteAutoSave(activeNote.id, { title: v });
                        }}
                        className="w-full bg-transparent text-2xl font-bold text-white placeholder-slate-600 focus:outline-none mb-4"
                      />
                      <TiptapEditor
                        noteId={activeNote.id}
                        initialContent={activeNote.content}
                        onChange={(content) => scheduleNoteAutoSave(activeNote.id, { content })}
                      />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-indigo-500/20 p-8 text-center text-xs text-slate-400">
                      No notes yet for {activeProject.name}. Click &quot;New Note&quot; to start.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
