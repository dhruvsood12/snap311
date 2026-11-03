import { ConvexError } from 'convex/values';
import { MutationCtx } from './_generated/server';

export const WINDOW_MS = 60_000;
export const LIMITS = { save: 20, confirm: 60 } as const;
export type LimitName = keyof typeof LIMITS;

export async function takeWrite(ctx: MutationCtx, name: LimitName) {
  const now = Date.now();
  const windowStart = now - (now % WINDOW_MS);
  const row = await ctx.db
    .query('writeLimits')
    .withIndex('by_name', (q) => q.eq('name', name))
    .unique();
  if (!row) {
    await ctx.db.insert('writeLimits', { name, windowStart, count: 1 });
    return;
  }
  if (row.windowStart !== windowStart) {
    await ctx.db.patch(row._id, { windowStart, count: 1 });
    return;
  }
  if (row.count >= LIMITS[name]) {
    throw new ConvexError('rate_limited');
  }
  await ctx.db.patch(row._id, { count: row.count + 1 });
}
