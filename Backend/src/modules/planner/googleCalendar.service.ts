import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import prisma from '../../lib/prisma.js';

const GOOGLE_API = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';
const accessTokenCache = new Map<string, { accessToken: string; expiresAt: number }>();

type GoogleEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  updated?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
};

async function getBoardAccess(
  userId: string,
  workspaceId: string,
  board: { id: string; visibility: string; archivedAt?: Date | null; members: Array<{ role: string }> },
) {
  if (board.archivedAt) return { canView: false, canEdit: false };
  const workspaceMember = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (!workspaceMember) return { canView: false, canEdit: false };
  if (workspaceMember.role === 'OWNER' || workspaceMember.role === 'ADMIN') return { canView: true, canEdit: true };
  const explicitRole = board.members[0]?.role;
  if (explicitRole) return { canView: true, canEdit: explicitRole === 'ADMIN' || explicitRole === 'EDITOR' };
  const workspaceAccess = workspaceMember.role === 'MEMBER' && board.visibility === 'WORKSPACE';
  return { canView: workspaceAccess, canEdit: workspaceAccess };
}

const googleConfig = () => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
    throw new Error('Google Calendar OAuth is not configured on the server');
  }
  return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri: GOOGLE_REDIRECT_URI };
};

const tokenKey = () => {
  const encoded = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!encoded) throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY is not configured');
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
  return key;
};

export const encryptGoogleRefreshToken = (value: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.');
};

const decryptGoogleRefreshToken = (value: string) => {
  const [iv, authTag, ciphertext] = value.split('.').map((part) => Buffer.from(part, 'base64url'));
  if (!iv || !authTag || !ciphertext) throw new Error('Stored Google Calendar token is invalid');
  const decipher = createDecipheriv('aes-256-gcm', tokenKey(), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
};

export const getGoogleAuthorizationUrl = (state: string) => {
  const config = googleConfig();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: `openid email ${GOOGLE_SCOPE}`,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  }).toString();
  return url.toString();
};

export async function completeGoogleAuthorization(userId: string, code: string) {
  const config = googleConfig();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const tokens = await response.json() as { access_token?: string; refresh_token?: string; error_description?: string };
  if (!response.ok) throw new Error(tokens.error_description || 'Google authorization failed');
  if (!tokens.access_token) throw new Error('Google did not return an access token');

  const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = await profileResponse.json() as { sub?: string };
  if (!profileResponse.ok || !profile.sub) throw new Error('Unable to verify the connected Google account');

  const oldConnection = await prisma.googleCalendarConnection.findUnique({ where: { userId } });
  const refreshToken = tokens.refresh_token
    ? encryptGoogleRefreshToken(tokens.refresh_token)
    : oldConnection?.googleAccountId === profile.sub
      ? oldConnection.refreshTokenEncrypted
      : null;
  if (!refreshToken) throw new Error('Google did not provide a refresh token; disconnect and reconnect with consent');

  if (oldConnection?.googleAccountId && oldConnection.googleAccountId !== profile.sub) {
    await prisma.$transaction([
      prisma.plannerEvent.updateMany({
        where: { userId, googleEventId: { not: null } },
        data: { googleEventId: null, googleUpdatedAt: null, lastSyncedAt: null },
      }),
      prisma.googleTaskSync.deleteMany({ where: { userId } }),
    ]);
  }

  await prisma.googleCalendarConnection.upsert({
    where: { userId },
    create: { userId, googleAccountId: profile.sub, refreshTokenEncrypted: refreshToken },
    update: { googleAccountId: profile.sub, refreshTokenEncrypted: refreshToken },
  });
  accessTokenCache.delete(userId);
}

async function getAccessToken(userId: string) {
  const connection = await prisma.googleCalendarConnection.findUnique({ where: { userId } });
  if (!connection) throw new Error('Google Calendar is not connected');
  const cached = accessTokenCache.get(userId);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return { accessToken: cached.accessToken, calendarId: connection.calendarId };
  }
  const config = googleConfig();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: decryptGoogleRefreshToken(connection.refreshTokenEncrypted),
      grant_type: 'refresh_token',
    }),
  });
  const tokens = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string };
  if (!response.ok || !tokens.access_token) throw new Error(tokens.error_description || 'Unable to refresh Google authorization');
  if (tokens.refresh_token) {
    await prisma.googleCalendarConnection.update({
      where: { userId },
      data: { refreshTokenEncrypted: encryptGoogleRefreshToken(tokens.refresh_token) },
    });
  }
  accessTokenCache.set(userId, {
    accessToken: tokens.access_token,
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
  });
  return { accessToken: tokens.access_token, calendarId: connection.calendarId };
}

async function googleRequest<T>(userId: string, path: string, init: RequestInit = {}): Promise<T> {
  const { accessToken } = await getAccessToken(userId);
  const response = await fetch(`${GOOGLE_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => ({})) as { error?: { message?: string } };
  if (!response.ok) throw new Error(body.error?.message || `Google Calendar API returned ${response.status}`);
  return body as T;
}

async function listEvents(userId: string, calendarId: string, from: Date, to: Date) {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: 'true',
      showDeleted: 'true',
      maxResults: '2500',
    });
    if (pageToken) query.set('pageToken', pageToken);
    const page = await googleRequest<{ items?: GoogleEvent[]; nextPageToken?: string }>(
      userId,
      `/calendars/${encodeURIComponent(calendarId)}/events?${query}`,
    );
    events.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return events;
}

const dateOnly = (date: Date | string) => new Date(date).toISOString().slice(0, 10);
const addDay = (date: string, amount: number) => {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
};
const googleEventDate = (value?: { date?: string; dateTime?: string }) => {
  const source = value?.date ?? value?.dateTime;
  return source ? new Date(`${source.slice(0, 10)}T00:00:00.000Z`) : null;
};

function taskToGoogleEvent(task: {
  id: string; title: string; description: string | null; startDate: Date | null; dueDate: Date | null;
  number: number;
}) {
  const taskStart = task.startDate ?? task.dueDate!;
  const taskEnd = task.dueDate ?? task.startDate!;
  const start = dateOnly(taskStart <= taskEnd ? taskStart : taskEnd);
  const end = addDay(dateOnly(taskEnd >= taskStart ? taskEnd : taskStart), 1);
  return {
    summary: task.title,
    description: task.description ?? '',
    start: { date: start },
    end: { date: end },
    extendedProperties: { private: { synqTaskId: task.id } },
  };
}

function taskDatesFromGoogle(event: GoogleEvent) {
  const start = googleEventDate(event.start);
  const end = googleEventDate(event.end);
  if (!start || !end) return null;
  return {
    startDate: event.start?.date ? start : start,
    dueDate: new Date(`${addDay(dateOnly(end), event.end?.date ? -1 : 0)}T00:00:00.000Z`),
  };
}

function eventToGoogleEvent(event: { title: string; description: string | null; startAt: Date; endAt: Date; allDay: boolean; id: string }) {
  return {
    summary: event.title,
    description: event.description ?? '',
    ...(event.allDay
      ? { start: { date: dateOnly(event.startAt) }, end: { date: dateOnly(event.endAt) } }
      : { start: { dateTime: event.startAt.toISOString() }, end: { dateTime: event.endAt.toISOString() } }),
    extendedProperties: { private: { synqPlannerEventId: event.id } },
  };
}

async function insertGoogleEvent(userId: string, calendarId: string, resource: unknown) {
  return googleRequest<GoogleEvent>(userId, `/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: 'POST', body: JSON.stringify(resource),
  });
}

async function patchGoogleEvent(userId: string, calendarId: string, eventId: string, resource: unknown) {
  return googleRequest<GoogleEvent>(userId, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH', body: JSON.stringify(resource),
  });
}

async function deleteGoogleEvent(userId: string, calendarId: string, eventId: string) {
  await googleRequest(userId, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
}

async function getGoogleEvent(userId: string, calendarId: string, eventId: string) {
  try {
    return await googleRequest<GoogleEvent>(userId, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`);
  } catch (error) {
    if (error instanceof Error && /returned (404|410)/.test(error.message)) return null;
    throw error;
  }
}

export async function syncGoogleCalendar(userId: string, workspaceId: string, from: Date, to: Date) {
  const connection = await prisma.googleCalendarConnection.findUnique({ where: { userId } });
  if (!connection) throw new Error('Connect Google Calendar before syncing');
  const googleFrom = new Date(from.getTime() - 24 * 60 * 60 * 1000);
  const googleTo = new Date(to.getTime() + 24 * 60 * 60 * 1000);
  const remoteEvents = await listEvents(userId, connection.calendarId, googleFrom, googleTo);
  const byId = new Map(remoteEvents.map((event) => [event.id, event]));
  let imported = 0;
  let exported = 0;
  let taskChanges = 0;

  const archivedPlannerEvents = await prisma.plannerEvent.findMany({
    where: { userId, archivedAt: { not: null }, googleEventId: { not: null } },
  });
  for (const event of archivedPlannerEvents) {
    try {
      await deleteGoogleEvent(userId, connection.calendarId, event.googleEventId!);
    } catch (error) {
      if (!(error instanceof Error && error.message.includes('404'))) throw error;
    }
    await prisma.plannerEvent.update({ where: { id: event.id }, data: { googleEventId: null } });
  }

  // Import Google-created personal events; resolve edits by comparing both sides to the last sync.
  for (const remote of remoteEvents) {
    if (!remote.id) continue;
    const linkedTask = await prisma.googleTaskSync.findUnique({ where: { userId_googleEventId: { userId, googleEventId: remote.id } } });
    if (linkedTask) {
      if (remote.status === 'cancelled') {
        await prisma.googleTaskSync.update({ where: { id: linkedTask.id }, data: { disabledAt: new Date() } });
        continue;
      }
      if (linkedTask.disabledAt) continue;
      const task = await prisma.task.findUnique({
        where: { id: linkedTask.taskId },
        include: { board: { include: { members: { where: { userId } } } } },
      });
      if (!task || task.archivedAt) continue;
      const remoteUpdated = new Date(remote.updated ?? 0);
      const taskDates = taskDatesFromGoogle(remote);
      const remoteChanged = remoteUpdated > (linkedTask.googleUpdatedAt ?? new Date(0));
      const localChanged = task.updatedAt > linkedTask.lastSyncedAt;
      if (taskDates && remoteChanged && (!localChanged || remoteUpdated >= task.updatedAt)) {
        const membership = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: task.workspaceId, userId } } });
        const boardAccess = await getBoardAccess(userId, task.workspaceId, task.board);
        const remoteTitle = remote.summary?.trim() || task.title;
        const remoteDescription = remote.description || null;
        const changed = remoteTitle !== task.title || remoteDescription !== task.description ||
          taskDates.startDate?.getTime() !== task.startDate?.getTime() || taskDates.dueDate?.getTime() !== task.dueDate?.getTime();
        if (changed && membership && boardAccess.canEdit) {
          const updatedTask = await prisma.task.update({
            where: { id: task.id },
            data: { title: remoteTitle, description: remoteDescription, ...taskDates, version: { increment: 1 } },
            select: { updatedAt: true },
          });
          await prisma.googleTaskSync.update({ where: { id: linkedTask.id }, data: { lastSyncedAt: updatedTask.updatedAt, googleUpdatedAt: remoteUpdated } });
          taskChanges++;
        } else {
          await prisma.googleTaskSync.update({ where: { id: linkedTask.id }, data: { lastSyncedAt: new Date(), googleUpdatedAt: remoteUpdated } });
        }
      } else if (localChanged && (!remoteChanged || task.updatedAt > remoteUpdated)) {
        const updated = await patchGoogleEvent(userId, connection.calendarId, remote.id, taskToGoogleEvent(task));
        await prisma.googleTaskSync.update({ where: { id: linkedTask.id }, data: { lastSyncedAt: new Date(), googleUpdatedAt: new Date(updated.updated ?? Date.now()) } });
        exported++;
      }
      continue;
    }

    if (remote.status !== 'cancelled' && remote.start && remote.end) {
      const remoteStart = remote.start.dateTime ? new Date(remote.start.dateTime) : new Date(`${remote.start.date}T00:00:00.000Z`);
      const remoteEnd = remote.end.dateTime ? new Date(remote.end.dateTime) : new Date(`${remote.end.date}T00:00:00.000Z`);
      if (remoteEnd <= from || remoteStart >= to) continue;
    }
    const existing = await prisma.plannerEvent.findFirst({ where: { userId, googleEventId: remote.id } });
    if (remote.status === 'cancelled') {
      if (existing) await prisma.plannerEvent.update({ where: { id: existing.id }, data: { archivedAt: new Date() } });
      continue;
    }
    if (!remote.start || !remote.end) continue;
    const allDay = Boolean(remote.start.date);
    const startAt = allDay ? new Date(`${remote.start.date}T00:00:00.000Z`) : new Date(remote.start.dateTime!);
    const endAt = allDay ? new Date(`${remote.end.date}T00:00:00.000Z`) : new Date(remote.end.dateTime!);
    const remoteUpdated = new Date(remote.updated ?? Date.now());
    if (!existing) {
      await prisma.plannerEvent.create({
        data: {
          userId, title: remote.summary || 'Untitled event', description: remote.description ?? null,
          startAt, endAt, allDay, googleEventId: remote.id, googleUpdatedAt: remoteUpdated, lastSyncedAt: new Date(),
        },
      });
      imported++;
    } else if (remoteUpdated > (existing.googleUpdatedAt ?? new Date(0)) &&
      (!(existing.updatedAt > (existing.lastSyncedAt ?? new Date(0))) || remoteUpdated >= existing.updatedAt)) {
      await prisma.plannerEvent.update({
        where: { id: existing.id },
        data: {
          title: remote.summary || 'Untitled event', description: remote.description ?? null,
          startAt, endAt, allDay, googleUpdatedAt: remoteUpdated, lastSyncedAt: new Date(),
        },
      });
      imported++;
    } else if (existing.updatedAt > (existing.lastSyncedAt ?? new Date(0)) && remoteUpdated < existing.updatedAt) {
      const updated = await patchGoogleEvent(userId, connection.calendarId, remote.id, eventToGoogleEvent(existing));
      await prisma.plannerEvent.update({ where: { id: existing.id }, data: { googleUpdatedAt: new Date(updated.updated ?? Date.now()), lastSyncedAt: new Date() } });
      exported++;
    }
  }

  // Export or update Synq personal events that fall in the requested range.
  const localEvents = await prisma.plannerEvent.findMany({
    where: { userId, archivedAt: null, startAt: { lte: to }, endAt: { gte: from } },
  });
  for (const event of localEvents) {
    if (!event.googleEventId) {
      const remote = await insertGoogleEvent(userId, connection.calendarId, eventToGoogleEvent(event));
      await prisma.plannerEvent.update({ where: { id: event.id }, data: { googleEventId: remote.id, googleUpdatedAt: new Date(remote.updated ?? Date.now()), lastSyncedAt: new Date() } });
      exported++;
    } else if (!byId.has(event.googleEventId)) {
      // Fetch mapped events directly too, so a Google-side move outside this month is still observed.
      const remote = await getGoogleEvent(userId, connection.calendarId, event.googleEventId);
      if (!remote || remote.status === 'cancelled') {
        await prisma.plannerEvent.update({ where: { id: event.id }, data: { archivedAt: new Date() } });
        continue;
      }
      if (!remote.start || !remote.end) continue;
      const remoteUpdated = new Date(remote.updated ?? 0);
      if (remoteUpdated > (event.googleUpdatedAt ?? new Date(0)) &&
        (!(event.updatedAt > (event.lastSyncedAt ?? new Date(0))) || remoteUpdated >= event.updatedAt)) {
        const allDay = Boolean(remote.start.date);
        const startAt = allDay ? new Date(`${remote.start.date}T00:00:00.000Z`) : new Date(remote.start.dateTime!);
        const endAt = allDay ? new Date(`${remote.end.date}T00:00:00.000Z`) : new Date(remote.end.dateTime!);
        await prisma.plannerEvent.update({
          where: { id: event.id },
          data: { title: remote.summary || 'Untitled event', description: remote.description ?? null, startAt, endAt, allDay, googleUpdatedAt: remoteUpdated, lastSyncedAt: new Date() },
        });
        imported++;
      } else if (event.updatedAt > (event.lastSyncedAt ?? new Date(0))) {
        const updated = await patchGoogleEvent(userId, connection.calendarId, event.googleEventId, eventToGoogleEvent(event));
        await prisma.plannerEvent.update({ where: { id: event.id }, data: { googleUpdatedAt: new Date(updated.updated ?? Date.now()), lastSyncedAt: new Date() } });
        exported++;
      }
    }
  }

  // Mirror workspace tasks into this user's primary calendar; each user's mapping is independent.
  const workspaceMember = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (!workspaceMember) throw new Error('You no longer have access to this workspace');

  const existingTaskMappings = await prisma.googleTaskSync.findMany({
    where: { userId, task: { workspaceId }, disabledAt: null },
    include: { task: { include: { board: { include: { members: { where: { userId } } } } } } },
  });
  for (const mapping of existingTaskMappings) {
    const access = await getBoardAccess(userId, workspaceId, mapping.task.board);
    if (!mapping.task.archivedAt && access.canView && (mapping.task.startDate || mapping.task.dueDate)) continue;
    try {
      await deleteGoogleEvent(userId, connection.calendarId, mapping.googleEventId);
    } catch (error) {
      if (!(error instanceof Error && error.message.includes('404'))) throw error;
    }
    await prisma.googleTaskSync.update({ where: { id: mapping.id }, data: { disabledAt: new Date() } });
  }

  const tasks = await prisma.task.findMany({
    where: {
      workspaceId,
      archivedAt: null,
      board: {
        archivedAt: null,
        ...(workspaceMember.role === 'OWNER' || workspaceMember.role === 'ADMIN'
          ? {}
          : workspaceMember.role === 'MEMBER'
            ? { OR: [{ visibility: 'WORKSPACE' as const }, { members: { some: { userId } } }] }
            : { members: { some: { userId } } }),
      },
      OR: [{ startDate: { lte: to } }, { dueDate: { lte: to } }],
      AND: [{ OR: [{ startDate: { gte: from } }, { dueDate: { gte: from } }, { startDate: { lte: from }, dueDate: { gte: from } }] }],
    },
    include: { project: { select: { key: true } }, googleSyncs: { where: { userId } } },
  });
  for (const task of tasks) {
    if (!task.startDate && !task.dueDate) continue;
    const sync = task.googleSyncs[0];
    if (sync?.disabledAt) {
      if (task.updatedAt > sync.disabledAt) {
        const remote = await insertGoogleEvent(userId, connection.calendarId, taskToGoogleEvent(task));
        await prisma.googleTaskSync.update({
          where: { id: sync.id },
          data: { googleEventId: remote.id, lastSyncedAt: new Date(), googleUpdatedAt: new Date(remote.updated ?? Date.now()), disabledAt: null },
        });
        exported++;
      }
      continue;
    }
    if (!sync) {
      const remote = await insertGoogleEvent(userId, connection.calendarId, taskToGoogleEvent(task));
      await prisma.googleTaskSync.create({
        data: { userId, taskId: task.id, googleEventId: remote.id, lastSyncedAt: new Date(), googleUpdatedAt: new Date(remote.updated ?? Date.now()) },
      });
      exported++;
      continue;
    }
    const remote = byId.get(sync.googleEventId) ?? await getGoogleEvent(userId, connection.calendarId, sync.googleEventId);
    if (!remote || remote.status === 'cancelled') {
      await prisma.googleTaskSync.update({ where: { id: sync.id }, data: { disabledAt: new Date() } });
      continue;
    }
    const remoteUpdated = new Date(remote?.updated ?? 0);
    const remoteChanged = Boolean(remote && remoteUpdated > (sync.googleUpdatedAt ?? new Date(0)));
    const localChanged = task.updatedAt > sync.lastSyncedAt;
    if (remote && remoteChanged && (!localChanged || remoteUpdated >= task.updatedAt)) {
      const dates = taskDatesFromGoogle(remote);
      if (!dates) continue;
      const title = remote.summary?.trim() || task.title;
      const description = remote.description || null;
      const changed = title !== task.title || description !== task.description || dates.startDate?.getTime() !== task.startDate?.getTime() || dates.dueDate?.getTime() !== task.dueDate?.getTime();
      if (changed) {
        const membership = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
        const board = await prisma.board.findUnique({ where: { id: task.boardId }, include: { members: { where: { userId } } } });
        const boardAccess = board ? await getBoardAccess(userId, workspaceId, board) : { canView: false, canEdit: false };
        if (membership && boardAccess.canEdit) {
          const updated = await prisma.task.update({ where: { id: task.id }, data: { title, description, ...dates, version: { increment: 1 } }, select: { updatedAt: true } });
          await prisma.googleTaskSync.update({ where: { id: sync.id }, data: { lastSyncedAt: updated.updatedAt, googleUpdatedAt: remoteUpdated } });
          taskChanges++;
        } else {
          await prisma.googleTaskSync.update({ where: { id: sync.id }, data: { lastSyncedAt: new Date(), googleUpdatedAt: remoteUpdated } });
        }
      }
    } else if (localChanged && (!remoteChanged || task.updatedAt > remoteUpdated)) {
      const updated = await patchGoogleEvent(userId, connection.calendarId, sync.googleEventId, taskToGoogleEvent(task));
      await prisma.googleTaskSync.update({ where: { id: sync.id }, data: { lastSyncedAt: new Date(), googleUpdatedAt: new Date(updated.updated ?? Date.now()) } });
      exported++;
    }
  }

  return { imported, exported, taskChanges };
}

export async function syncPlannerEventToGoogle(userId: string, eventId: string) {
  const [connection, event] = await Promise.all([
    prisma.googleCalendarConnection.findUnique({ where: { userId } }),
    prisma.plannerEvent.findFirst({ where: { id: eventId, userId } }),
  ]);
  if (!connection || !event || event.archivedAt) return;
  const remote = event.googleEventId
    ? await patchGoogleEvent(userId, connection.calendarId, event.googleEventId, eventToGoogleEvent(event))
    : await insertGoogleEvent(userId, connection.calendarId, eventToGoogleEvent(event));
  await prisma.plannerEvent.update({
    where: { id: event.id },
    data: { googleEventId: remote.id, googleUpdatedAt: new Date(remote.updated ?? Date.now()), lastSyncedAt: new Date() },
  });
}

export async function deletePlannerEventFromGoogle(userId: string, googleEventId: string) {
  const connection = await prisma.googleCalendarConnection.findUnique({ where: { userId } });
  if (connection) await deleteGoogleEvent(userId, connection.calendarId, googleEventId);
}

export async function revokeGoogleCalendar(userId: string) {
  const connection = await prisma.googleCalendarConnection.findUnique({ where: { userId } });
  if (!connection) return;
  try {
    const token = decryptGoogleRefreshToken(connection.refreshTokenEncrypted);
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' });
  } finally {
    accessTokenCache.delete(userId);
    await prisma.googleCalendarConnection.deleteMany({ where: { userId } });
  }
}

