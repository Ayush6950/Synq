import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import prisma from '../../lib/prisma.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  completeGoogleAuthorization,
  deletePlannerEventFromGoogle,
  getGoogleAuthorizationUrl,
  revokeGoogleCalendar,
  syncGoogleCalendar,
  syncPlannerEventToGoogle,
} from './googleCalendar.service.js';

type PlannerRequest = AuthenticatedRequest;

function parseRange(fromValue: unknown, toValue: unknown) {
  if (typeof fromValue !== 'string' || typeof toValue !== 'string') return null;
  const from = new Date(fromValue);
  const to = new Date(toValue);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) return null;
  if (to.getTime() - from.getTime() > 1000 * 60 * 60 * 24 * 100) return null;
  return { from, to };
}

const plannerRedirect = (res: Response, result: string) => {
  const frontend = process.env.FRONTEND_URL || 'http://localhost:3000';
  res.redirect(`${frontend.replace(/\/$/, '')}/planner?google=${encodeURIComponent(result)}`);
};

export const getPlannerData = async (req: PlannerRequest, res: Response): Promise<void> => {
  try {
    const range = parseRange(req.query.from, req.query.to);
    const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : '';
    const projectId =
      typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : undefined;
    if (!range || !workspaceId) {
      res.status(400).json({ error: 'A workspaceId and valid from/to range of 100 days or less are required' });
      return;
    }
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: req.user!.userId } },
    });
    if (!member) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const [events, tasks, unscheduledTasks, google] = await Promise.all([
      prisma.plannerEvent.findMany({
        where: { userId: req.user!.userId, archivedAt: null, startAt: { lte: range.to }, endAt: { gte: range.from } },
        orderBy: { startAt: 'asc' },
      }),
      prisma.task.findMany({
        where: {
          workspaceId,
          ...(projectId ? { projectId } : {}),
          archivedAt: null,
          board: {
            archivedAt: null,
            ...(member.role === 'OWNER' || member.role === 'ADMIN'
              ? {}
              : member.role === 'MEMBER'
                ? { OR: [{ visibility: 'WORKSPACE' as const }, { members: { some: { userId: req.user!.userId } } }] }
                : { members: { some: { userId: req.user!.userId } } }),
          },
          AND: [
            { OR: [{ startDate: { lte: range.to } }, { startDate: null }] },
            { OR: [{ dueDate: { gte: range.from } }, { dueDate: null }] },
            { OR: [{ startDate: { not: null } }, { dueDate: { not: null } }] },
          ],
        },
        select: {
          id: true, number: true, title: true, description: true, priority: true,
          startDate: true, dueDate: true, completedAt: true, version: true,
          project: { select: { id: true, key: true, name: true } },
          board: { select: { id: true, name: true } },
          column: { select: { id: true, name: true, isDone: true } },
          assignees: { select: { user: { select: { id: true, name: true, avatarUrl: true } } } },
        },
        orderBy: [{ dueDate: 'asc' }, { startDate: 'asc' }],
      }),
      prisma.task.findMany({
        where: {
          workspaceId,
          ...(projectId ? { projectId } : {}),
          archivedAt: null,
          startDate: null,
          dueDate: null,
          board: {
            archivedAt: null,
            ...(member.role === 'OWNER' || member.role === 'ADMIN'
              ? {}
              : member.role === 'MEMBER'
                ? { OR: [{ visibility: 'WORKSPACE' as const }, { members: { some: { userId: req.user!.userId } } }] }
                : { members: { some: { userId: req.user!.userId } } }),
          },
        },
        select: {
          id: true, number: true, title: true, priority: true,
          startDate: true, dueDate: true, completedAt: true, version: true,
          project: { select: { id: true, key: true, name: true } },
          board: { select: { id: true, name: true } },
          column: { select: { id: true, name: true, isDone: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 50,
      }),
      prisma.googleCalendarConnection.findUnique({ where: { userId: req.user!.userId }, select: { id: true } }),
    ]);
    res.status(200).json({ events, tasks, unscheduledTasks, googleConnected: Boolean(google) });
  } catch (error) {
    console.error('Error in getPlannerData:', error);
    res.status(500).json({ error: 'Unable to load planner' });
  }
};

export const createPlannerEvent = async (req: PlannerRequest, res: Response): Promise<void> => {
  try {
    const { title, description = null, startAt, endAt, allDay = false } = req.body;
    const start = new Date(startAt);
    const end = new Date(endAt);
    if (typeof title !== 'string' || !title.trim() || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      res.status(400).json({ error: 'A title and valid start/end times are required' });
      return;
    }
    const event = await prisma.plannerEvent.create({
      data: {
        userId: req.user!.userId,
        title: title.trim().slice(0, 200),
        description: typeof description === 'string' ? description.slice(0, 5000) : null,
        startAt: start,
        endAt: end,
        allDay: Boolean(allDay),
      },
    });
    let googleSyncPending = false;
    try {
      await syncPlannerEventToGoogle(req.user!.userId, event.id);
    } catch (error) {
      console.warn('Planner event saved locally; Google sync did not complete:', error);
      googleSyncPending = true;
    }
    const savedEvent = await prisma.plannerEvent.findUnique({ where: { id: event.id } });
    res.status(201).json({ event: savedEvent, googleSyncPending });
  } catch (error) {
    console.error('Error in createPlannerEvent:', error);
    res.status(500).json({ error: 'Unable to create planner event' });
  }
};

export const updatePlannerEvent = async (req: PlannerRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const existing = await prisma.plannerEvent.findFirst({ where: { id, userId: req.user!.userId, archivedAt: null } });
    if (!existing) {
      res.status(404).json({ error: 'Planner event not found' });
      return;
    }
    const data: { title?: string; description?: string | null; startAt?: Date; endAt?: Date; allDay?: boolean } = {};
    if (req.body.title !== undefined) {
      if (typeof req.body.title !== 'string' || !req.body.title.trim()) {
        res.status(400).json({ error: 'Title cannot be empty' });
        return;
      }
      data.title = req.body.title.trim().slice(0, 200);
    }
    if (req.body.description !== undefined) data.description = typeof req.body.description === 'string' ? req.body.description.slice(0, 5000) : null;
    if (req.body.startAt !== undefined) data.startAt = new Date(req.body.startAt);
    if (req.body.endAt !== undefined) data.endAt = new Date(req.body.endAt);
    if (req.body.allDay !== undefined) data.allDay = Boolean(req.body.allDay);
    const start = data.startAt ?? existing.startAt;
    const end = data.endAt ?? existing.endAt;
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      res.status(400).json({ error: 'End must be after start' });
      return;
    }
    await prisma.plannerEvent.update({ where: { id }, data: { ...data, lastSyncedAt: new Date(0) } });
    let googleSyncPending = false;
    try {
      await syncPlannerEventToGoogle(req.user!.userId, id);
    } catch (error) {
      console.warn('Planner event updated locally; Google sync did not complete:', error);
      googleSyncPending = true;
    }
    res.status(200).json({ event: await prisma.plannerEvent.findUnique({ where: { id } }), googleSyncPending });
  } catch (error) {
    console.error('Error in updatePlannerEvent:', error);
    res.status(500).json({ error: 'Unable to update planner event' });
  }
};

export const deletePlannerEvent = async (req: PlannerRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const event = await prisma.plannerEvent.findFirst({ where: { id, userId: req.user!.userId, archivedAt: null } });
    if (!event) {
      res.status(404).json({ error: 'Planner event not found' });
      return;
    }
    if (event.googleEventId) await deletePlannerEventFromGoogle(req.user!.userId, event.googleEventId);
    await prisma.plannerEvent.update({ where: { id }, data: { archivedAt: new Date() } });
    res.status(200).json({ message: 'Planner event deleted' });
  } catch (error) {
    console.error('Error in deletePlannerEvent:', error);
    res.status(502).json({ error: 'Unable to delete the event from Google Calendar; it remains in Synq' });
  }
};

export const updatePlannerTaskSchedule = async (req: PlannerRequest, res: Response): Promise<void> => {
  try {
    const taskId = req.params.id as string;
    const task = await prisma.task.findUnique({ where: { id: taskId }, select: { id: true, version: true, archivedAt: true } });
    if (!task || task.archivedAt) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    if (req.body.version !== undefined && Number(req.body.version) !== task.version) {
      res.status(409).json({ error: 'This task changed. Refresh and try again.', currentVersion: task.version });
      return;
    }
    const parseOptionalDate = (value: unknown) => {
      if (value === null || value === '') return null;
      if (typeof value !== 'string') return undefined;
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? date : undefined;
    };
    const startDate = parseOptionalDate(req.body.startDate);
    const dueDate = parseOptionalDate(req.body.dueDate);
    if (startDate === undefined || dueDate === undefined) {
      res.status(400).json({ error: 'Invalid task date' });
      return;
    }
    if (startDate && dueDate && dueDate < startDate) {
      res.status(400).json({ error: 'Due date must be on or after the start date' });
      return;
    }
    const updated = await prisma.task.update({
      where: { id: taskId },
      data: { startDate, dueDate, version: { increment: 1 } },
      select: { id: true, startDate: true, dueDate: true, version: true },
    });
    res.status(200).json({ task: updated });
  } catch (error) {
    console.error('Error in updatePlannerTaskSchedule:', error);
    res.status(500).json({ error: 'Unable to schedule task' });
  }
};

export const connectGoogleCalendar = async (req: PlannerRequest, res: Response): Promise<void> => {
  try {
    await prisma.googleOAuthState.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    const state = randomBytes(32).toString('hex');
    await prisma.googleOAuthState.create({ data: { id: state, userId: req.user!.userId, expiresAt: new Date(Date.now() + 10 * 60 * 1000) } });
    res.status(200).json({ url: getGoogleAuthorizationUrl(state) });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : 'Google Calendar is not configured' });
  }
};

export const googleCalendarCallback = async (req: Request, res: Response): Promise<void> => {
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
  if (!state || oauthError || !code) {
    plannerRedirect(res, 'error');
    return;
  }
  try {
    const savedState = await prisma.googleOAuthState.findUnique({ where: { id: state } });
    if (!savedState || savedState.expiresAt <= new Date()) {
      plannerRedirect(res, 'invalid-state');
      return;
    }
    const consumed = await prisma.googleOAuthState.deleteMany({ where: { id: state, expiresAt: { gt: new Date() } } });
    if (consumed.count !== 1) {
      plannerRedirect(res, 'invalid-state');
      return;
    }
    await completeGoogleAuthorization(savedState.userId, code);
    plannerRedirect(res, 'connected');
  } catch (error) {
    console.error('Google Calendar OAuth callback failed:', error);
    plannerRedirect(res, 'error');
  }
};

export const googleCalendarStatus = async (req: PlannerRequest, res: Response): Promise<void> => {
  const connection = await prisma.googleCalendarConnection.findUnique({ where: { userId: req.user!.userId }, select: { connectedAt: true } });
  res.status(200).json({ connected: Boolean(connection), connectedAt: connection?.connectedAt ?? null });
};

export const disconnectGoogleCalendar = async (req: PlannerRequest, res: Response): Promise<void> => {
  await revokeGoogleCalendar(req.user!.userId);
  res.status(200).json({ connected: false });
};

export const syncPlannerWithGoogle = async (req: PlannerRequest, res: Response): Promise<void> => {
  try {
    const range = parseRange(req.body.from, req.body.to);
    const workspaceId = typeof req.body.workspaceId === 'string' ? req.body.workspaceId : '';
    if (!range || !workspaceId) {
      res.status(400).json({ error: 'A workspaceId and valid from/to range of 100 days or less are required' });
      return;
    }
    const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: req.user!.userId } } });
    if (!member) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const result = await syncGoogleCalendar(req.user!.userId, workspaceId, range.from, range.to);
    res.status(200).json(result);
  } catch (error) {
    console.error('Google Calendar sync failed:', error);
    res.status(502).json({ error: error instanceof Error ? error.message : 'Google Calendar sync failed' });
  }
};
