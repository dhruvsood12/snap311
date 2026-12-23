import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import { Id } from './_generated/dataModel';
import { MutationCtx, internalMutation } from './_generated/server';
import { confirmReport, saveReport } from './reports';
import { SEED_MODEL_VERSION } from './seed';
import { reportFields } from './schema';

export const REQUEST_ID = /^[0-9a-f]{32}$/;
export const REQUEST_KEEP_MS = 24 * 3_600_000;
export const REQUEST_BATCH = 256;

function checkRequestId(requestId: string) {
  if (!REQUEST_ID.test(requestId)) {
    throw new ConvexError('bad_request_id');
  }
}

async function receiptFor(ctx: MutationCtx, kind: 'save' | 'confirm', requestId: string) {
  return await ctx.db
    .query('writeRequests')
    .withIndex('by_request', (q) => q.eq('kind', kind).eq('request_id', requestId))
    .first();
}

export const save = internalMutation({
  args: { request_id: v.string(), ...reportFields },
  handler: async (ctx, { request_id, ...report }): Promise<{ id: Id<'reports'>; repeated: boolean }> => {
    checkRequestId(request_id);
    if (report.model_version === SEED_MODEL_VERSION) {
      throw new ConvexError('reserved_model_version');
    }
    const seen = await receiptFor(ctx, 'save', request_id);
    if (seen) {
      return { id: seen.report, repeated: true };
    }
    const id = await saveReport(ctx, report);
    await ctx.db.insert('writeRequests', { request_id, kind: 'save', report: id });
    return { id, repeated: false };
  },
});

export const confirm = internalMutation({
  args: { request_id: v.string(), id: v.id('reports') },
  handler: async (ctx, { request_id, id }): Promise<{ confirmations: number; repeated: boolean }> => {
    checkRequestId(request_id);
    const seen = await receiptFor(ctx, 'confirm', request_id);
    if (seen) {
      if (seen.report !== id) {
        throw new ConvexError('request_reused');
      }
      return { confirmations: seen.confirmations ?? 0, repeated: true };
    }
    const confirmations = await confirmReport(ctx, id);
    await ctx.db.insert('writeRequests', { request_id, kind: 'confirm', report: id, confirmations });
    return { confirmations, repeated: false };
  },
});

export const expireRequests = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ deleted: number }> => {
    const cutoff = Date.now() - REQUEST_KEEP_MS;
    const old = await ctx.db
      .query('writeRequests')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', cutoff))
      .take(REQUEST_BATCH);
    for (const doc of old) {
      await ctx.db.delete(doc._id);
    }
    if (old.length === REQUEST_BATCH) {
      await ctx.scheduler.runAfter(0, internal.mapWrites.expireRequests, {});
    }
    return { deleted: old.length };
  },
});
