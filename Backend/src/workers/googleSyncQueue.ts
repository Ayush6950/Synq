import { randomUUID } from 'node:crypto';
import {
  deletePlannerEventFromGoogle,
  syncGoogleCalendar,
  syncPlannerEventToGoogle,
} from '../modules/planner/googleCalendar.service.js';

export type GoogleSyncJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface GoogleSyncJobRecord {
  jobId: string;
  userId: string;
  type: 'full-sync' | 'push-event' | 'delete-event';
  status: GoogleSyncJobStatus;
  attempts: number;
  maxAttempts: number;
  result?: unknown;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

const jobStore = new Map<string, GoogleSyncJobRecord>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function pruneOldJobs() {
  if (jobStore.size <= 500) return;
  const cutoff = Date.now() - 1000 * 60 * 30;
  for (const [id, job] of jobStore.entries()) {
    if (new Date(job.updatedAt).getTime() < cutoff) {
      jobStore.delete(id);
    }
  }
}

async function runWithRetries(
  job: GoogleSyncJobRecord,
  fn: () => Promise<unknown>
): Promise<void> {
  job.status = 'running';
  job.updatedAt = new Date().toISOString();

  for (let attempt = 1; attempt <= job.maxAttempts; attempt++) {
    job.attempts = attempt;
    try {
      const result = await fn();
      job.status = 'completed';
      job.result = result;
      job.updatedAt = new Date().toISOString();
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google sync failed';
      if (attempt < job.maxAttempts) {
        const delayMs = attempt * 1500;
        await sleep(delayMs);
      } else {
        job.status = 'failed';
        job.error = message;
        job.updatedAt = new Date().toISOString();
        console.warn(`[GoogleSyncQueue] Job ${job.jobId} (${job.type}) failed:`, message);
      }
    }
  }
}

export function enqueuePushPlannerEvent(userId: string, eventId: string): string {
  pruneOldJobs();
  const jobId = randomUUID();
  const now = new Date().toISOString();
  const job: GoogleSyncJobRecord = {
    jobId,
    userId,
    type: 'push-event',
    status: 'queued',
    attempts: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
  };
  jobStore.set(jobId, job);

  setImmediate(() => {
    void runWithRetries(job, () => syncPlannerEventToGoogle(userId, eventId));
  });

  return jobId;
}

export function enqueueDeleteGoogleEvent(userId: string, googleEventId: string): string {
  pruneOldJobs();
  const jobId = randomUUID();
  const now = new Date().toISOString();
  const job: GoogleSyncJobRecord = {
    jobId,
    userId,
    type: 'delete-event',
    status: 'queued',
    attempts: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
  };
  jobStore.set(jobId, job);

  setImmediate(() => {
    void runWithRetries(job, () => deletePlannerEventFromGoogle(userId, googleEventId));
  });

  return jobId;
}

export function enqueueFullGoogleSync(
  userId: string,
  workspaceId: string,
  from: Date,
  to: Date
): string {
  pruneOldJobs();
  const jobId = randomUUID();
  const now = new Date().toISOString();
  const job: GoogleSyncJobRecord = {
    jobId,
    userId,
    type: 'full-sync',
    status: 'queued',
    attempts: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
  };
  jobStore.set(jobId, job);

  setImmediate(() => {
    void runWithRetries(job, () => syncGoogleCalendar(userId, workspaceId, from, to));
  });

  return jobId;
}

export function getGoogleSyncJob(jobId: string, userId: string): GoogleSyncJobRecord | null {
  const job = jobStore.get(jobId);
  if (!job || job.userId !== userId) return null;
  return job;
}
