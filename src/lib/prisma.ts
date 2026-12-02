import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

const configuredClients = new WeakSet<PrismaClient>();
const pendingClients = new WeakMap<PrismaClient, Promise<void>>();

/**
 * 確保 SQLite 連線套用 WAL 模式與較寬鬆的鎖等待超時，減少多工站同時讀寫阻塞。
 */
export async function ensureSqlitePragmas(client: PrismaClient = prisma): Promise<void> {
  if (configuredClients.has(client)) return;
  let setup = pendingClients.get(client);
  if (!setup) {
    setup = (async () => {
      await client.$queryRawUnsafe('PRAGMA journal_mode = WAL');
      await client.$queryRawUnsafe('PRAGMA synchronous = NORMAL');
      await client.$queryRawUnsafe('PRAGMA busy_timeout = 15000');
      configuredClients.add(client);
    })().catch((error: unknown) => {
      pendingClients.delete(client);
      throw error;
    });
    pendingClients.set(client, setup);
  }
  await setup;
}
