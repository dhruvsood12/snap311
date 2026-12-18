import { ConvexError, v } from 'convex/values';
import categories from '../../contracts/categories.json';
import workGroups from '../../contracts/work_groups.json';
import { internal } from './_generated/api';
import { Doc, Id } from './_generated/dataModel';
import { QueryCtx, internalMutation, internalQuery, mutation, query } from './_generated/server';
import { AuthorityGroup, reportFields } from './schema';
import { takeWrite } from './writeLimits';

declare const process: { env: Record<string, string | undefined> };

const CATEGORY_LABELS = new Set(categories.classes.map((c) => c.label));
const WORK_GROUPS = workGroups.labels as Record<string, AuthorityGroup>;
export const NOT_MAPPED = new Set(['encampment']);
export const JURISDICTIONS = new Set(['sf', 'la', 'sd', 'ca_generic', 'outside_ca']);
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
const HOUR_MS = 3_600_000;
export const RETENTION_MS = 90 * 24 * HOUR_MS;
export const EXPIRE_BATCH = 256;

type Point = { lat: number; lng: number };

export function roundCoord(value: number) {
  return Math.round(value * 1000) / 1000 || 0;
}

export function roundClusterCoord(value: number) {
  return Math.round(value * 10_000) / 10_000 || 0;
}

export function storedPoint(lat: number, lng: number) {
  return {
    lat: roundCoord(lat),
    lng: roundCoord(lng),
    cluster_lat: roundClusterCoord(lat),
    cluster_lng: roundClusterCoord(lng),
  };
}

function retentionCutoff() {
  return Date.now() - RETENTION_MS;
}

function retentionEnabled() {
  return process.env.RETENTION_ENABLED === 'true';
}

function hidden(doc: Doc<'reports'>) {
  return NOT_MAPPED.has(doc.category) || doc._creationTime < retentionCutoff();
}

function clusterPoint(doc: Doc<'reports'>): Point {
  return { lat: doc.cluster_lat ?? doc.lat, lng: doc.cluster_lng ?? doc.lng };
}

export const PLACE_BY_JUR: ReadonlyMap<string, string> = new Map([
  ['sf', 'San Francisco'],
  ['la', 'Los Angeles'],
  ['sd', 'San Diego'],
]);

export function placeOf(jurisdiction: string | undefined): string | null {
  return PLACE_BY_JUR.get(jurisdiction ?? '') ?? null;
}

function nthSunday(year: number, month: number, n: number) {
  const weekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - weekday) % 7) + 7 * (n - 1);
}

export function pacificDay(ms: number) {
  const year = new Date(ms).getUTCFullYear();
  const summerStart = Date.UTC(year, 2, nthSunday(year, 2, 2), 10);
  const summerEnd = Date.UTC(year, 10, nthSunday(year, 10, 1), 9);
  const offsetHours = ms >= summerStart && ms < summerEnd ? -7 : -8;
  return new Date(ms + offsetHours * HOUR_MS).toISOString().slice(0, 10);
}

function distanceM(a: Point, b: Point) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export const save = mutation({
  args: reportFields,
  handler: async (ctx, args) => {
    if (NOT_MAPPED.has(args.category)) {
      throw new ConvexError('encampment_not_mapped');
    }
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
    if (args.jurisdiction !== undefined && !JURISDICTIONS.has(args.jurisdiction)) {
      throw new ConvexError('unknown jurisdiction');
    }
    if (args.authority_group !== undefined && args.authority_group !== WORK_GROUPS[args.category]) {
      throw new ConvexError('authority_group does not match the category');
    }
    const { address: _address, title_en: _title, lat, lng, ...kept } = args;
    return await ctx.db.insert('reports', {
      ...kept,
      ...storedPoint(lat, lng),
      place: placeOf(kept.jurisdiction),
    });
  },
});

export const confirm = mutation({
  args: { id: v.id('reports') },
  handler: async (ctx, { id }) => {
    await takeWrite(ctx, 'confirm');
    const doc = await ctx.db.get(id);
    if (!doc || hidden(doc)) {
      throw new ConvexError('report not found');
    }
    const confirmations = (doc.confirmations ?? 0) + 1;
    await ctx.db.patch(id, { confirmations });
    return confirmations;
  },
});

export type PublicReport = {
  category: string;
  authority_group: AuthorityGroup | null;
  jurisdiction: string | null;
  lat: number;
  lng: number;
  place: string | null;
  day: string;
  confirmations: number;
};

function publicReport(doc: Doc<'reports'>): PublicReport {
  return {
    category: doc.category,
    authority_group: doc.authority_group ?? WORK_GROUPS[doc.category] ?? null,
    jurisdiction: doc.jurisdiction ?? null,
    lat: roundCoord(doc.lat),
    lng: roundCoord(doc.lng),
    place: placeOf(doc.jurisdiction),
    day: pacificDay(doc._creationTime),
    confirmations: doc.confirmations ?? 0,
  };
}

function newestMapped(ctx: QueryCtx, jurisdiction: string | undefined) {
  const cutoff = Date.now() - RETENTION_MS;
  const reports = ctx.db.query('reports');
  const ordered =
    jurisdiction === undefined
      ? reports.withIndex('by_creation_time', (q) => q.gte('_creationTime', cutoff)).order('desc')
      : reports
          .withIndex('by_jurisdiction', (q) => q.eq('jurisdiction', jurisdiction).gte('_creationTime', cutoff))
          .order('desc');
  return ordered.filter((q) => q.and(...[...NOT_MAPPED].map((category) => q.neq(q.field('category'), category))));
}

export const listRecent = query({
  args: { limit: v.optional(v.number()), jurisdiction: v.optional(v.string()) },
  handler: async (ctx, { limit, jurisdiction }): Promise<PublicReport[]> => {
    const n = Math.max(1, Math.min(limit ?? 200, MAX_LIST));
    const recent = await newestMapped(ctx, jurisdiction).take(n);
    return recent.map(publicReport);
  },
});

type Cluster = {
  id: Id<'reports'>;
  lat: number;
  lng: number;
  count: number;
  confirmations: number;
  first_day: string;
  last_day: string;
  latest: PublicReport;
};

type Group = { at: Point; ids: Id<'reports'>[]; cluster: Cluster };

function groupReports(recent: Doc<'reports'>[]): Group[] {
  const found: Group[] = [];
  for (const doc of recent) {
    const report = publicReport(doc);
    const at = clusterPoint(doc);
    const home = found.find(
      ({ at: anchor, cluster }) =>
        cluster.latest.category === report.category && distanceM(anchor, at) <= DUPLICATE_RADIUS_M,
    );
    if (home) {
      home.ids.push(doc._id);
      home.cluster.count += 1;
      home.cluster.confirmations += report.confirmations;
      home.cluster.first_day = report.day;
      continue;
    }
    found.push({
      at,
      ids: [doc._id],
      cluster: {
        id: doc._id,
        lat: report.lat,
        lng: report.lng,
        count: 1,
        confirmations: report.confirmations,
        first_day: report.day,
        last_day: report.day,
        latest: report,
      },
    });
  }
  return found;
}

export const clusters = query({
  args: { jurisdiction: v.optional(v.string()) },
  handler: async (ctx, { jurisdiction }): Promise<Cluster[]> => {
    const groups = groupReports(await newestMapped(ctx, jurisdiction).take(MAX_LIST));
    return groups.map(({ cluster }) => cluster);
  },
});

export const holderOf = query({
  args: { id: v.id('reports'), jurisdiction: v.optional(v.string()) },
  handler: async (ctx, { id, jurisdiction }): Promise<Id<'reports'> | null> => {
    const groups = groupReports(await newestMapped(ctx, jurisdiction).take(MAX_LIST));
    return groups.find(({ ids }) => ids.includes(id))?.cluster.id ?? null;
  },
});

export const expireOld = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ deleted: number }> => {
    if (!retentionEnabled()) {
      return { deleted: 0 };
    }
    const cutoff = retentionCutoff();
    const old = await ctx.db
      .query('reports')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', cutoff))
      .take(EXPIRE_BATCH);
    for (const doc of old) {
      await ctx.db.delete(doc._id);
    }
    if (old.length === EXPIRE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.reports.expireOld, {});
    }
    return { deleted: old.length };
  },
});

export const countExpired = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ expired: number; cutoff: number; enabled: boolean }> => {
    const cutoff = retentionCutoff();
    const old = await ctx.db
      .query('reports')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', cutoff))
      .collect();
    return { expired: old.length, cutoff, enabled: retentionEnabled() };
  },
});
