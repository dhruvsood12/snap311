import { ConvexError, v } from 'convex/values';
import { internalMutation } from './_generated/server';
import { NOT_MAPPED, placeOf, roundClusterCoord, roundCoord } from './reports';

const DEFAULT_BATCH = 200;
const MAX_BATCH = 1000;

export const run = internalMutation({
  args: {
    dryRun: v.optional(v.boolean()),
    confirm: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
    batchSize: v.optional(v.number()),
  },
  handler: async (ctx, { dryRun = true, confirm, cursor = null, batchSize = DEFAULT_BATCH }) => {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH) {
      throw new ConvexError(`batchSize must be a whole number from 1 to ${MAX_BATCH}`);
    }
    const rows = (await ctx.db.query('reports').collect()).length;
    if (!dryRun && confirm !== rows) {
      throw new ConvexError(`confirm must equal the row count (${rows}) that the dry run reports`);
    }
    const page = await ctx.db.query('reports').paginate({ cursor, numItems: batchSize });
    let deleted = 0;
    let patched = 0;
    let unchanged = 0;
    for (const doc of page.page) {
      if (NOT_MAPPED.has(doc.category)) {
        if (!dryRun) {
          await ctx.db.delete(doc._id);
        }
        deleted += 1;
        continue;
      }
      const { _id, _creationTime, address, title_en, ...kept } = doc;
      const lat = roundCoord(doc.lat);
      const lng = roundCoord(doc.lng);
      const cluster_lat = doc.cluster_lat ?? roundClusterCoord(doc.lat);
      const cluster_lng = doc.cluster_lng ?? roundClusterCoord(doc.lng);
      const place = placeOf(doc.jurisdiction);
      const clean =
        address === undefined &&
        title_en === undefined &&
        lat === doc.lat &&
        lng === doc.lng &&
        cluster_lat === doc.cluster_lat &&
        cluster_lng === doc.cluster_lng &&
        place === (doc.place ?? null);
      if (clean) {
        unchanged += 1;
        continue;
      }
      if (!dryRun) {
        await ctx.db.replace(_id, { ...kept, lat, lng, cluster_lat, cluster_lng, place });
      }
      patched += 1;
    }
    return {
      dryRun,
      scanned: page.page.length,
      deleted,
      patched,
      unchanged,
      cursor: page.continueCursor,
      isDone: page.isDone,
      rows: dryRun ? rows : rows - deleted,
    };
  },
});
