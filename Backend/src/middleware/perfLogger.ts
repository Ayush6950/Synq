import type { Request, Response, NextFunction } from 'express';
import { perfStorage, type RequestPerfStore } from '../lib/perfContext.js';

const TRACKED_PREFIXES = ['/boards', '/workspaces', '/planner', '/tasks', '/columns', '/drawings'];

export const perfLogger = (req: Request, res: Response, next: NextFunction): void => {
  const shouldTrack = TRACKED_PREFIXES.some((prefix) => req.path.startsWith(prefix));
  if (!shouldTrack) {
    next();
    return;
  }

  const startNs = process.hrtime.bigint();
  const store: RequestPerfStore = { dbQueryCount: 0, dbDurationMs: 0 };
  let responseBytes = 0;

  const originalSend = res.send.bind(res);
  res.send = ((body?: any) => {
    if (body !== undefined && body !== null) {
      if (Buffer.isBuffer(body)) {
        responseBytes = body.byteLength;
      } else if (typeof body === 'string') {
        responseBytes = Buffer.byteLength(body, 'utf8');
      } else {
        responseBytes = Buffer.byteLength(JSON.stringify(body), 'utf8');
      }
    }
    return originalSend(body);
  }) as any;

  res.on('finish', () => {
    const totalMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    const contentLengthHeader = res.getHeader('content-length');
    const finalBytes =
      responseBytes || (contentLengthHeader ? Number(contentLengthHeader) : 0);

    console.log(
      `[PERF] ${req.method} ${req.originalUrl} status=${res.statusCode} totalMs=${totalMs.toFixed(
        1
      )} dbMs=${store.dbDurationMs.toFixed(1)} dbQueries=${store.dbQueryCount} bytes=${finalBytes}`
    );
  });

  perfStorage.run(store, () => {
    next();
  });
};
