/**
 * Minimal structural pool helper kept in the website app so @rajveer/shared
 * stays free of server-side database pool abstractions.
 */
export interface PrismaClientLike {
  $disconnect(): Promise<void>;
  $transaction<T>(fn: (tx: PrismaClientLike) => Promise<T>): Promise<T>;
  [k: string]: unknown;
}

export class GlobalPrismaPool {
  private static instance: GlobalPrismaPool | undefined;
  private clients: Map<string, PrismaClientLike> = new Map();

  private constructor() {}

  public static getInstance(): GlobalPrismaPool {
    if (!GlobalPrismaPool.instance) {
      GlobalPrismaPool.instance = new GlobalPrismaPool();
    }
    return GlobalPrismaPool.instance;
  }

  public registerClient(poolId: string, client: PrismaClientLike): void {
    this.clients.set(poolId, client);
  }

  public getClient(poolId: string = "default"): PrismaClientLike {
    const client = this.clients.get(poolId);
    if (!client) {
      throw new Error(`No Prisma client registered for pool "${poolId}".`);
    }
    return client;
  }

  public async cleanup(): Promise<void> {
    await Promise.all(Array.from(this.clients.values()).map((client) => client.$disconnect()));
    this.clients.clear();
  }
}

export const globalPrismaPool = GlobalPrismaPool.getInstance();
