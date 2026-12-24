import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestPerfStore {
  dbQueryCount: number;
  dbDurationMs: number;
}

export const perfStorage = new AsyncLocalStorage<RequestPerfStore>();

export function recordDbQueryDuration(durationMs: number): void {
  const store = perfStorage.getStore();
  if (store) {
    store.dbQueryCount += 1;
    store.dbDurationMs += durationMs;
  }
}
