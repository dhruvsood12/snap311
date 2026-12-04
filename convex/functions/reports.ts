import { ConvexError, v } from 'convex/values';
import categories from '../../contracts/categories.json';
import { Doc } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import { reportFields } from './schema';
import { takeWrite } from './writeLimits';

const CATEGORY_LABELS = new Set(categories.classes.map((c) => c.label));
const TEXT_CAPS = [
  ['display_name', 80],
  ['agency', 80],
  ['language', 35],
  ['title_en', 200],
  ['address', 200],
  ['model_label', 32],
  ['submitted_label', 32],
  ['model_version', 128],
] as const;

const MAX_LIST = 500;
const DUPLICATE_RADIUS_M = 75;
const EARTH_RADIUS_M = 6_371_000;

function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export const save = mutation({
  args: reportFields,
  handler: async (ctx, args) => {
    await takeWrite(ctx, 'save');
    if (!Number.isFinite(args.lat) || !Number.isFinite(args.lng) || Math.abs(args.lat) > 90 || Math.abs(args.lng) > 180) {
      throw new ConvexError('lat/lng out of range');
    }
    if (!Number.isFinite(args.confidence) || args.confidence < 0 || args.confidence > 1) {
      throw new ConvexError('confidence must be between 0 and 1');
    }
    if (!CATEGORY_LABELS.has(args.category)) {
      throw new ConvexError('unknown category');
    }
    for (const [field, cap] of TEXT_CAPS) {
      if ((args[field]?.length ?? 0) > cap) {
        throw new ConvexError(`${field} is too long`);
      }
    }
    if (args.city_open_nearby !== undefined && !(Number.isFinite(args.city_open_nearby) && args.city_open_nearby >= 0)) {
      throw new ConvexError('city_open_nearby must be a finite number, not negative');
    }
    return await ctx.db.insert('reports', args);
  },
});

export const confirm = mutation({
  args: { id: v.id('reports') },
  handler: async (ctx, { id }) => {
    await takeWrite(ctx, 'confirm');
    const doc = await ctx.db.get(id);
    if (!doc) {
      throw new ConvexError('report not found');
    }
    const confirmations = (doc.confirmations ?? 0) + 1;
    await ctx.db.patch(id, { confirmations });
    return confirmations;
  },
});

export const listRecent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    const n = Math.max(1, Math.min(limit ?? 200, MAX_LIST));
    return await ctx.db.query('reports').order('desc').take(n);
  },
});

type Cluster = {
  id: string;
  lat: number;
  lng: number;
  count: number;
  first_reported_at: number;
  last_reported_at: number;
  city_open_nearby?: number;
  confirmations: number;
  latest: Doc<'reports'>;
};

export const clusters = query({
  args: {},
  handler: async (ctx) => {
    const recent = await ctx.db.query('reports').order('desc').take(MAX_LIST);
    const result: Cluster[] = [];
    for (const report of recent) {
      const home = result.find(
        (cluster) =>
          cluster.latest.category === report.category && distanceM(cluster, report) <= DUPLICATE_RADIUS_M,
      );
      if (home) {
        home.count += 1;
        home.confirmations += report.confirmations ?? 0;
        home.first_reported_at = report._creationTime;
        if (report.city_open_nearby !== undefined) {
          home.city_open_nearby = Math.max(home.city_open_nearby ?? 0, report.city_open_nearby);
        }
        continue;
      }
      result.push({
        id: report._id,
        lat: report.lat,
        lng: report.lng,
        count: 1,
        first_reported_at: report._creationTime,
        last_reported_at: report._creationTime,
        city_open_nearby: report.city_open_nearby,
        confirmations: report.confirmations ?? 0,
        latest: report,
      });
    }
    return result;
  },
});
