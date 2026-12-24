'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, ExternalLink, Loader2, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useAuth } from '../../src/context/AuthContext';
import api from '../../src/lib/api';
import { AlertBanner, Badge, Button } from '../../src/components/ui';

type PlannerEvent = {
  id: string;
  title: string;
  description: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  googleEventId?: string | null;
};

type PlannerTask = {
  id: string;
  number: number;
  title: string;
  priority: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  version: number;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  project: { id: string; key: string; name: string };
  board: { id: string; name: string };
  column: { id: string; name: string; isDone: boolean };
};

type PlannerData = { events: PlannerEvent[]; tasks: PlannerTask[]; unscheduledTasks: PlannerTask[]; googleConnected: boolean };
type EventFormState = { id?: string; title: string; description: string; start: string; end: string; allDay: boolean };
type TaskScheduleState = { task: PlannerTask; startDate: string; dueDate: string };

const localDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const utcDateKey = (value: string) => new Date(value).toISOString().slice(0, 10);
const toLocalInput = (value: string) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocalInput = (value: string) => new Date(value).toISOString();
const allDayStart = (date: string) => new Date(`${date}T00:00:00.000Z`).toISOString();
const allDayEnd = (date: string) => {
  const end = new Date(`${date}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return end.toISOString();
};
const eventEndDay = (event: PlannerEvent) => {
  if (!event.allDay) return localDateKey(new Date(new Date(event.endAt).getTime() - 1));
  const end = new Date(event.endAt);
  end.setUTCDate(end.getUTCDate() - 1);
  return utcDateKey(end.toISOString());
};

const priorityStyle: Record<PlannerTask['priority'], string> = {
  NONE: 'border-slate-700 bg-slate-800/70 text-slate-200',
  LOW: 'border-sky-800/70 bg-sky-950/50 text-sky-200',
  MEDIUM: 'border-amber-800/70 bg-amber-950/40 text-amber-200',
  HIGH: 'border-orange-800/70 bg-orange-950/40 text-orange-200',
  URGENT: 'border-rose-800/70 bg-rose-950/40 text-rose-200',
};

export default function PlannerPage() {
  const router = useRouter();
  const { user, activeWorkspace, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  // Use deterministic initial values for Next's prerender, then choose the user's
  // current local month after hydration (Cache Components rejects new Date() in render).
  const [month, setMonth] = useState(() => new Date(2000, 0, 1));
  const [selectedDay, setSelectedDay] = useState('2000-01-01');
  const [todayKey, setTodayKey] = useState('2000-01-01');
  const [calendarReady, setCalendarReady] = useState(false);
  const [form, setForm] = useState<EventFormState | null>(null);
  const [taskSchedule, setTaskSchedule] = useState<TaskScheduleState | null>(null);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const now = new Date();
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDay(localDateKey(now));
    setTodayKey(localDateKey(now));
    setCalendarReady(true);
  }, []);

  useEffect(() => {
    if (!authLoading && !user) router.replace('/login');
  }, [authLoading, user, router]);

  useEffect(() => {
    const googleResult = new URLSearchParams(window.location.search).get('google');
    if (googleResult === 'connected') {
      setMessage('Google Calendar connected. Use Sync Google to bring in events and board tasks.');
      queryClient.invalidateQueries({ queryKey: ['planner'] });
      window.history.replaceState({}, '', '/planner');
    } else if (googleResult) {
      setErrorMessage('Google Calendar could not be connected. Check the server configuration and try again.');
      window.history.replaceState({}, '', '/planner');
    }
  }, [queryClient]);

  const gridDays = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
    return Array.from({ length: 42 }, (_, index) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index));
  }, [month]);
  const rangeFrom = localDateKey(gridDays[0]);
  const rangeTo = localDateKey(new Date(gridDays[41].getFullYear(), gridDays[41].getMonth(), gridDays[41].getDate() + 1));
  const plannerQuery = useQuery<PlannerData>({
    queryKey: ['planner', activeWorkspace?.id, rangeFrom, rangeTo],
    queryFn: async () => {
      const result = await api.get('/planner', {
        params: {
          workspaceId: activeWorkspace!.id,
          from: new Date(`${rangeFrom}T00:00:00.000Z`).toISOString(),
          to: new Date(`${rangeTo}T00:00:00.000Z`).toISOString(),
        },
      });
      return result.data as PlannerData;
    },
    enabled: Boolean(user && activeWorkspace?.id),
  });
  const events = plannerQuery.data?.events ?? [];
  const tasks = plannerQuery.data?.tasks ?? [];
  const unscheduledTasks = plannerQuery.data?.unscheduledTasks ?? [];
  const googleConnected = Boolean(plannerQuery.data?.googleConnected);

  const eventsByDay = useMemo(() => {
    const grouped = new Map<string, Array<{ kind: 'event' | 'task'; value: PlannerEvent | PlannerTask }>>();
    const add = (day: string, item: { kind: 'event' | 'task'; value: PlannerEvent | PlannerTask }) => {
      const items = grouped.get(day) ?? [];
      items.push(item);
      grouped.set(day, items);
    };
    for (const event of events) {
      let day = event.allDay ? utcDateKey(event.startAt) : localDateKey(new Date(event.startAt));
      const lastDay = eventEndDay(event);
      while (day <= lastDay) {
        if (day >= rangeFrom && day < rangeTo) add(day, { kind: 'event', value: event });
        const next = new Date(`${day}T00:00:00.000Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        day = utcDateKey(next.toISOString());
      }
    }
    for (const task of tasks) {
      const firstDay = task.startDate ? utcDateKey(task.startDate) : task.dueDate ? utcDateKey(task.dueDate) : null;
      const lastDay = task.dueDate ? utcDateKey(task.dueDate) : firstDay;
      if (!firstDay || !lastDay) continue;
      let day = firstDay;
      while (day <= lastDay) {
        if (day >= rangeFrom && day < rangeTo) add(day, { kind: 'task', value: task });
        const next = new Date(`${day}T00:00:00.000Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        day = utcDateKey(next.toISOString());
      }
    }
    return grouped;
  }, [events, tasks, rangeFrom, rangeTo]);

  const invalidatePlanner = () => queryClient.invalidateQueries({ queryKey: ['planner', activeWorkspace?.id] });
  const saveEvent = useMutation({
    mutationFn: async (payload: EventFormState) => {
      const { id, ...formValues } = payload;
      const dates = formValues.allDay
        ? { startAt: allDayStart(formValues.start), endAt: allDayEnd(formValues.end), allDay: true }
        : { startAt: fromLocalInput(formValues.start), endAt: fromLocalInput(formValues.end), allDay: false };
      if (id) return (await api.patch(`/planner/events/${id}`, { ...dates, title: formValues.title, description: formValues.description })).data;
      return (await api.post('/planner/events', { ...dates, title: formValues.title, description: formValues.description })).data;
    },
    onSuccess: (result) => {
      if (result.googleSyncPending) setMessage('Saved in Synq. Google sync is pending; use Sync Google to retry.');
      else setMessage('Event saved.');
      setForm(null);
      invalidatePlanner();
    },
    onError: () => setErrorMessage('Could not save this event.'),
  });
  const removeEvent = useMutation({
    mutationFn: (id: string) => api.delete(`/planner/events/${id}`),
    onSuccess: () => { setForm(null); setMessage('Event deleted.'); invalidatePlanner(); },
    onError: () => setErrorMessage('Could not delete the event. It may still exist in Google Calendar.'),
  });
  const saveTaskSchedule = useMutation({
    mutationFn: async (schedule: TaskScheduleState) => api.patch(`/planner/tasks/${schedule.task.id}/schedule`, {
      startDate: schedule.startDate ? allDayStart(schedule.startDate) : null,
      dueDate: schedule.dueDate ? allDayStart(schedule.dueDate) : null,
      version: schedule.task.version,
    }),
    onSuccess: () => {
      setTaskSchedule(null);
      setMessage('Task dates updated.');
      invalidatePlanner();
      queryClient.invalidateQueries({ queryKey: ['board', taskSchedule?.task.board.id] });
    },
    onError: (error: any) => setErrorMessage(error?.response?.data?.error || 'Could not update task dates. Refresh and try again.'),
  });
  const connectGoogle = useMutation({
    mutationFn: async () => (await api.get('/planner/google/connect')).data.url as string,
    onSuccess: (url) => { window.location.assign(url); },
    onError: (error: any) => setErrorMessage(error?.response?.data?.error || 'Google Calendar is not configured on the server.'),
  });
  const disconnectGoogle = useMutation({
    mutationFn: () => api.post('/planner/google/disconnect'),
    onSuccess: () => { setMessage('Google Calendar disconnected.'); invalidatePlanner(); },
  });
  const syncGoogle = useMutation({
    mutationFn: async () => {
      const startRes = await api.post('/planner/google/sync', {
        workspaceId: activeWorkspace!.id,
        from: new Date(`${rangeFrom}T00:00:00.000Z`).toISOString(),
        to: new Date(`${rangeTo}T00:00:00.000Z`).toISOString(),
      });
      const { jobId } = startRes.data as { jobId?: string };
      if (!jobId) {
        return startRes.data as { imported: number; exported: number; taskChanges: number };
      }
      setMessage('Google sync queued in background...');
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const statusRes = await api.get(`/planner/google/sync/${jobId}`);
        const job = statusRes.data.job as {
          status: string;
          result?: { imported: number; exported: number; taskChanges: number };
          error?: string;
        };
        if (job.status === 'completed' && job.result) {
          return job.result;
        }
        if (job.status === 'failed') {
          throw new Error(job.error || 'Google Calendar sync failed.');
        }
      }
      throw new Error('Google Calendar sync is still running in the background.');
    },
    onSuccess: (result) => {
      setMessage(`Google sync complete: ${result.imported} events imported, ${result.exported} exported, ${result.taskChanges} board tasks updated.`);
      invalidatePlanner();
    },
    onError: (error: any) => setErrorMessage(error?.response?.data?.error || error?.message || 'Google Calendar sync failed.'),
  });

  const openNewEvent = (day: string) => {
    setErrorMessage('');
    setForm({ id: undefined, title: '', description: '', start: day, end: day, allDay: true });
  };
  const openEditEvent = (event: PlannerEvent) => {
    setErrorMessage('');
    setForm({
      id: event.id,
      title: event.title,
      description: event.description ?? '',
      start: event.allDay ? utcDateKey(event.startAt) : toLocalInput(event.startAt),
      end: event.allDay ? eventEndDay(event) : toLocalInput(event.endAt),
      allDay: event.allDay,
    });
  };
  const openTaskSchedule = (task: PlannerTask) => {
    setErrorMessage('');
    setTaskSchedule({
      task,
      startDate: task.startDate ? utcDateKey(task.startDate) : '',
      dueDate: task.dueDate ? utcDateKey(task.dueDate) : '',
    });
  };

  if (!calendarReady || authLoading || !user) return <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">Loading Planner…</div>;

  return (
    <div className="min-h-full bg-slate-950 text-white">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-900/60 px-4 sm:px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-white">Planner</h1>
              <Badge variant={googleConnected ? 'success' : 'neutral'}>
                {googleConnected ? 'Google Calendar connected' : 'Local only'}
              </Badge>
            </div>
            <p className="text-xs text-slate-400">
              Personal events and {activeWorkspace?.name ?? 'workspace'} board tasks
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {googleConnected ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => syncGoogle.mutate()}
                isLoading={syncGoogle.isPending}
                disabled={!activeWorkspace}
              >
                {!syncGoogle.isPending && <RefreshCw className="h-3.5 w-3.5" />}
                Sync Google
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => disconnectGoogle.mutate()}
              >
                Disconnect
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => connectGoogle.mutate()}
              isLoading={connectGoogle.isPending}
            >
              {!connectGoogle.isPending && <ExternalLink className="h-3.5 w-3.5" />}
              Connect Google Calendar
            </Button>
          )}
          <Button size="sm" onClick={() => openNewEvent(selectedDay)}>
            <Plus className="h-3.5 w-3.5" />
            New event
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:p-6 space-y-5">
        {(message || errorMessage) && (
          <AlertBanner
            variant={errorMessage ? 'error' : 'success'}
            message={errorMessage || message}
            onDismiss={() => {
              setMessage('');
              setErrorMessage('');
            }}
          />
        )}

        <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <button onClick={() => { const next = new Date(month.getFullYear(), month.getMonth() - 1, 1); setMonth(next); setSelectedDay(localDateKey(next)); }} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
              <h2 className="min-w-40 text-center text-sm font-semibold">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
              <button onClick={() => { const next = new Date(month.getFullYear(), month.getMonth() + 1, 1); setMonth(next); setSelectedDay(localDateKey(next)); }} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
              <button onClick={() => { const now = new Date(); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelectedDay(localDateKey(now)); }} className="ml-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-slate-800">Today</button>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-400"><span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-indigo-400" />Personal</span><span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-amber-400" />Board task</span></div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-slate-800 bg-slate-950/30 text-center text-xs font-semibold uppercase tracking-wide text-slate-400">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <div key={day} className="py-2">{day}</div>)}
              </div>
              <div className="grid grid-cols-7">
                {gridDays.map((day) => {
                  const key = localDateKey(day);
                  const dayItems = eventsByDay.get(key) ?? [];
                  const inMonth = day.getMonth() === month.getMonth();
                  const isSelected = key === selectedDay;
                  return <button key={key} onClick={() => setSelectedDay(key)} onDoubleClick={() => openNewEvent(key)} className={`group min-h-24 border-b border-r border-slate-800/70 p-1.5 text-left transition md:min-h-32 ${!inMonth ? 'bg-slate-950/30 text-slate-600' : 'text-slate-200'} ${isSelected ? 'bg-indigo-950/30 ring-1 ring-inset ring-indigo-500/60' : 'hover:bg-slate-800/40'}`}>
                    <div className="mb-1 flex items-center justify-between"><span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${key === todayKey ? 'bg-indigo-600 font-semibold text-white' : ''}`}>{day.getDate()}</span>{inMonth && <span role="button" aria-label={`Add event on ${key}`} onClick={(event) => { event.stopPropagation(); openNewEvent(key); }} className="rounded p-0.5 text-slate-600 opacity-0 hover:bg-slate-700 hover:text-white group-hover:opacity-100"><Plus className="h-3 w-3" /></span>}</div>
                    <div className="space-y-1">
                      {dayItems.slice(0, 3).map((item, index) => item.kind === 'event' ? <div key={`event-${item.value.id}-${key}-${index}`} onClick={(event) => { event.stopPropagation(); openEditEvent(item.value as PlannerEvent); }} className="truncate rounded border border-indigo-800/60 bg-indigo-950/40 px-1.5 py-1 text-[11px] text-indigo-200 hover:bg-indigo-900/50">{(item.value as PlannerEvent).title}</div> : <div key={`task-${item.value.id}-${key}-${index}`} onClick={(event) => { event.stopPropagation(); router.push(`/boards/${(item.value as PlannerTask).board.id}`); }} className={`truncate rounded border px-1.5 py-1 text-[11px] ${(item.value as PlannerTask).column.isDone ? 'border-emerald-900/60 bg-emerald-950/30 text-emerald-200' : priorityStyle[(item.value as PlannerTask).priority]}`} title={`${(item.value as PlannerTask).project.key}-${(item.value as PlannerTask).number} · ${(item.value as PlannerTask).board.name}`}>{(item.value as PlannerTask).project.key}-{(item.value as PlannerTask).number} {(item.value as PlannerTask).title}</div>)}
                      {dayItems.length > 3 && <div className="px-1 text-[11px] text-slate-400">+{dayItems.length - 3} more</div>}
                    </div>
                  </button>;
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/40">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div><h2 className="text-sm font-semibold">{new Date(`${selectedDay}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><p className="mt-0.5 text-xs text-slate-500">{eventsByDay.get(selectedDay)?.length ?? 0} planned item(s)</p></div>
            <button onClick={() => openNewEvent(selectedDay)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-indigo-300 hover:bg-indigo-950/50"><Plus className="h-3.5 w-3.5" />Add event</button>
          </div>
          <div className="divide-y divide-slate-800/70">
            {(eventsByDay.get(selectedDay) ?? []).length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing planned. Add a personal event or date a task on a board.</p>}
            {(eventsByDay.get(selectedDay) ?? []).map((item, index) => item.kind === 'event' ? <div key={`selected-event-${item.value.id}-${index}`} className="flex items-center gap-3 px-4 py-3">
              <div className="h-9 w-1 rounded-full bg-indigo-500" /><CalendarDays className="h-4 w-4 text-indigo-300" />
              <button onClick={() => openEditEvent(item.value as PlannerEvent)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium text-white">{(item.value as PlannerEvent).title}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{(item.value as PlannerEvent).description || 'Personal event'}{(item.value as PlannerEvent).googleEventId ? ' · Google Calendar' : ''}</span></button>
              <span className="whitespace-nowrap text-xs text-slate-400">{(item.value as PlannerEvent).allDay ? 'All day' : new Date((item.value as PlannerEvent).startAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
              <button onClick={() => removeEvent.mutate((item.value as PlannerEvent).id)} className="rounded p-2 text-slate-500 hover:bg-rose-950/40 hover:text-rose-300" aria-label="Delete event"><Trash2 className="h-4 w-4" /></button>
            </div> : <div key={`selected-task-${item.value.id}-${index}`} className="flex items-center gap-3 px-4 py-3">
              <div className="h-9 w-1 rounded-full bg-amber-500" /><Clock3 className="h-4 w-4 text-amber-300" />
              <button onClick={() => router.push(`/boards/${(item.value as PlannerTask).board.id}`)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium text-white">{(item.value as PlannerTask).title}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{(item.value as PlannerTask).project.key}-{(item.value as PlannerTask).number} · {(item.value as PlannerTask).board.name} · {(item.value as PlannerTask).column.name}</span></button>
              <button onClick={() => openTaskSchedule(item.value as PlannerTask)} aria-label="Schedule task" title="Schedule task" className="rounded p-2 text-slate-500 hover:bg-amber-950/40 hover:text-amber-300"><CalendarDays className="h-4 w-4" /></button>
              <span className="whitespace-nowrap text-xs text-slate-400">{(item.value as PlannerTask).dueDate ? `Due ${new Date(`${utcDateKey((item.value as PlannerTask).dueDate!)}T12:00:00Z`).toLocaleDateString()}` : 'Scheduled'}</span>
            </div>)}
          </div>
        </section>

        {unscheduledTasks.length > 0 && <section className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/40">
          <div className="border-b border-slate-800 px-4 py-3"><h2 className="text-sm font-semibold">Unscheduled board tasks</h2><p className="mt-0.5 text-xs text-slate-500">Choose a task to add start or due dates.</p></div>
          <div className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
            {unscheduledTasks.map((task) => <div key={task.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2.5">
              <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-slate-200">{task.title}</p><p className="mt-0.5 truncate text-[10px] text-slate-500">{task.project.key}-{task.number} · {task.board.name}</p></div>
              <button onClick={() => openTaskSchedule(task)} className="shrink-0 rounded-lg border border-slate-700 p-2 text-slate-400 hover:border-amber-700 hover:bg-amber-950/30 hover:text-amber-300" title="Schedule task" aria-label={`Schedule ${task.title}`}><CalendarDays className="h-4 w-4" /></button>
            </div>)}
          </div>
        </section>}
        {plannerQuery.isLoading && <div className="fixed bottom-5 right-5 rounded-full border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300"><Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" />Loading calendar</div>}
        {plannerQuery.isError && <div className="mt-4 rounded-xl border border-rose-900/60 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">Could not load planner data. Check your workspace connection and try again.</div>}
      </main>

      {form && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setForm(null); }}>
        <form onSubmit={(event) => { event.preventDefault(); if (form.title.trim()) saveEvent.mutate(form); }} className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
          <div className="mb-5 flex items-center justify-between"><h2 className="text-base font-semibold">{form.id ? 'Edit event' : 'New personal event'}</h2><button type="button" onClick={() => setForm(null)} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"><X className="h-4 w-4" /></button></div>
          <label className="mb-4 block text-xs font-medium text-slate-400">Title<input autoFocus required maxLength={200} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500" placeholder="What are you planning?" /></label>
          <label className="mb-4 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={form.allDay} onChange={(event) => {
            const allDay = event.target.checked;
            setForm({
              ...form,
              allDay,
              start: allDay ? form.start.slice(0, 10) : `${form.start.slice(0, 10)}T09:00`,
              end: allDay ? form.end.slice(0, 10) : `${form.end.slice(0, 10)}T10:00`,
            });
          }} className="accent-indigo-500" />All day</label>
          <div className="mb-4 grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-400">Starts<input required type={form.allDay ? 'date' : 'datetime-local'} value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500" /></label>
            <label className="text-xs font-medium text-slate-400">Ends<input required type={form.allDay ? 'date' : 'datetime-local'} value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500" /></label>
          </div>
          <label className="mb-5 block text-xs font-medium text-slate-400">Notes<textarea rows={3} maxLength={5000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1.5 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500" /></label>
          {errorMessage && <p className="mb-3 text-xs text-rose-300">{errorMessage}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setForm(null)} className="rounded-lg px-3 py-2 text-xs text-slate-300 hover:bg-slate-800">Cancel</button><button disabled={saveEvent.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">{saveEvent.isPending ? 'Saving…' : 'Save event'}</button></div>
        </form>
      </div>}

      {taskSchedule && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setTaskSchedule(null); }}>
        <form onSubmit={(event) => { event.preventDefault(); saveTaskSchedule.mutate(taskSchedule); }} className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
          <div className="mb-1 flex items-center justify-between"><h2 className="text-base font-semibold">Schedule board task</h2><button type="button" onClick={() => setTaskSchedule(null)} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"><X className="h-4 w-4" /></button></div>
          <p className="mb-5 truncate text-xs text-slate-500">{taskSchedule.task.project.key}-{taskSchedule.task.number} · {taskSchedule.task.title}</p>
          <div className="mb-5 grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-400">Start date<input type="date" value={taskSchedule.startDate} onChange={(event) => setTaskSchedule({ ...taskSchedule, startDate: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500" /></label>
            <label className="text-xs font-medium text-slate-400">Due date<input type="date" value={taskSchedule.dueDate} onChange={(event) => setTaskSchedule({ ...taskSchedule, dueDate: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500" /></label>
          </div>
          <p className="mb-5 text-[11px] text-slate-500">Clear both dates to remove this task from the calendar.</p>
          {errorMessage && <p className="mb-3 text-xs text-rose-300">{errorMessage}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setTaskSchedule(null)} className="rounded-lg px-3 py-2 text-xs text-slate-300 hover:bg-slate-800">Cancel</button><button disabled={saveTaskSchedule.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">{saveTaskSchedule.isPending ? 'Saving…' : 'Save dates'}</button></div>
        </form>
      </div>}
    </div>
  );
}
