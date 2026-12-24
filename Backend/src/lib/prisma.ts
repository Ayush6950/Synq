import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../Database/generated/prisma/client.js';
import dotenv from 'dotenv';
import { recordDbQueryDuration } from './perfContext.js';

dotenv.config();

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is not defined in environment variables.');
}

const adapter = new PrismaPg({ connectionString });

function createPrismaClient() {
  const client = new PrismaClient({
    adapter,
    log: [
      { emit: 'event', level: 'query' },
      { emit: 'stdout', level: 'error' },
      { emit: 'stdout', level: 'warn' },
    ],
  });

  (client as any).$on('query', (e: { duration: number }) => {
    recordDbQueryDuration(e.duration);
  });

  return client;
}

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: ReturnType<typeof createPrismaClient> | undefined;
}

export const prisma = globalThis.prismaGlobal ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalThis.prismaGlobal = prisma;
}

export default prisma;
