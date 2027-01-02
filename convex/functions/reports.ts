import { ConvexError, Infer, v } from 'convex/values';
import categories from '../../contracts/categories.json';
import workGroups from '../../contracts/work_groups.json';
import { internal } from './_generated/api';
import { Doc, Id } from './_generated/dataModel';
import { MutationCtx, QueryCtx, internalMutation, internalQuery, mutation, query } from './_generated/server';
import { cleanAreaName } from './areaName';
import { AuthorityGroup, reportFields } from './schema';
import { SEED_MODEL_VERSION } from './seed';
import { takeWrite } from './writeLimits';

declare const process: { env: Record<string, string | undefined> };

const CATEGORY_LABELS = new Set(categories.classes.map((c) => c.label));
const WORK_GROUPS: ReadonlyMap<string, AuthorityGroup> = new Map(
  Object.entries(workGroups.labels as Record<string, AuthorityGroup>),
);
export const NOT_MAPPED = new Set(['encampment']);
export const MAPPED = new Set([...CATEGORY_LABELS].filter((label) => !NOT_MAPPED.has(label)));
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
const DUPLICATE_RADIUS_M = 160;
const EARTH_RADIUS_M = 6_371_000;
const HOUR_MS = 3_600_000;
export const RETENTION_MS = 90 * 24 * HOUR_MS;
export const EXPIRE_BATCH = 256;

type Point = { lat: number; lng: number };

export function roundCoord(value: number) {
  return Math.round(value * 1000) / 1000 || 0;
}

function retentionCutoff() {
  return Date.now() - RETENTION_MS;
}

function retentionEnabled() {
  return process.env.RETENTION_ENABLED === 'true';
}

function hidden(doc: Doc<'reports'>) {
  return !MAPPED.has(doc.category) || (doc._creationTime < retentionCutoff() && doc.model_version !== SEED_MODEL_VERSION);
}

export function groupOf(category: string): AuthorityGroup | null {
  return WORK_GROUPS.get(category) ?? null;
}

export const PLACE_BY_JUR: ReadonlyMap<string, string> = new Map([
  ['sf', 'San Francisco'],
  ['la', 'Los Angeles'],
  ['sd', 'San Diego'],
]);

export function placeOf(jurisdiction: string | null | undefined): string | null {
  return PLACE_BY_JUR.get(jurisdiction ?? '') ?? null;
}

export function knownJurisdiction(jurisdiction: string | undefined): string | null {
  return jurisdiction !== undefined && JURISDICTIONS.has(jurisdiction) ? jurisdiction : null;
}

function unknownFilter(jurisdiction: string | undefined) {
  return jurisdiction !== undefined && !JURISDICTIONS.has(jurisdiction);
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

const reportObject = v.object(reportFields);

export type NewReport = Infer<typeof reportObject>;

export const APP_UPDATE_NEEDED = 'app_update_needed';

export const save = mutation({
  args: v.any(),
  handler: async () => {
    throw new ConvexError(APP_UPDATE_NEEDED);
  },
});

export const confirm = mutation({
  args: v.any(),
  handler: async () => {
    throw new ConvexError(APP_UPDATE_NEEDED);
  },
});

export const insertReport = internalMutation({
  args: reportFields,
  handler: async (ctx, args) => await saveReport(ctx, args),
});

export const addConfirmation = internalMutation({
  args: { id: v.id('reports') },
  handler: async (ctx, { id }) => await confirmReport(ctx, id),
});

export async function saveReport(ctx: MutationCtx, args: NewReport) {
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
  if (args.authority_group !== undefined && args.authority_group !== groupOf(args.category)) {
    throw new ConvexError('authority_group does not match the category');
  }
  const area = args.area === undefined ? undefined : cleanAreaName(args.area);
  if (area === null) {
    throw new ConvexError('area is not a clean area name');
  }
  const { address: _address, title_en: _title, area: _area, lat, lng, ...kept } = args;
  return await ctx.db.insert('reports', {
    ...kept,
    ...(area === undefined ? {} : { area }),
    lat: roundCoord(lat),
    lng: roundCoord(lng),
    place: placeOf(kept.jurisdiction),
  });
}

export async function confirmReport(ctx: MutationCtx, id: Id<'reports'>) {
  await takeWrite(ctx, 'confirm');
  const doc = await ctx.db.get(id);
  if (!doc || hidden(doc)) {
    throw new ConvexError('report not found');
  }
  const confirmations = (doc.confirmations ?? 0) + 1;
  await ctx.db.patch(id, { confirmations });
  return confirmations;
}

export type PublicReport = {
  category: string;
  authority_group: AuthorityGroup | null;
  jurisdiction: string | null;
  lat: number;
  lng: number;
  place: string | null;
  day: string;
  confirmations: number;
  area?: string;
  demo?: true;
};

function publicReport(doc: Doc<'reports'>): PublicReport {
  const jurisdiction = knownJurisdiction(doc.jurisdiction);
  return {
    category: doc.category,
    authority_group: doc.authority_group ?? groupOf(doc.category),
    jurisdiction,
    lat: roundCoord(doc.lat),
    lng: roundCoord(doc.lng),
    place: placeOf(jurisdiction),
    day: pacificDay(doc._creationTime),
    confirmations: doc.confirmations ?? 0,
    ...(doc.area === undefined ? {} : { area: doc.area }),
    ...(doc.model_version === SEED_MODEL_VERSION ? { demo: true as const } : {}),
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
  return ordered.filter((q) => q.or(...[...MAPPED].map((category) => q.eq(q.field('category'), category))));
}

function demosPastRetention(ctx: QueryCtx, jurisdiction: string | undefined) {
  return ctx.db
    .query('reports')
    .withIndex('by_model_version', (q) => q.eq('model_version', SEED_MODEL_VERSION).lt('_creationTime', retentionCutoff()))
    .order('desc')
    .filter((q) =>
      q.and(
        jurisdiction === undefined || q.eq(q.field('jurisdiction'), jurisdiction),
        q.or(...[...MAPPED].map((category) => q.eq(q.field('category'), category))),
      ),
    );
}

async function newestShown(ctx: QueryCtx, jurisdiction: string | undefined, limit: number) {
  const recent = await newestMapped(ctx, jurisdiction).take(limit);
  if (recent.length >= limit) {
    return recent;
  }
  return [...recent, ...(await demosPastRetention(ctx, jurisdiction).take(limit - recent.length))];
}

export const listRecent = query({
  args: { limit: v.optional(v.number()), jurisdiction: v.optional(v.string()) },
  handler: async (ctx, { limit, jurisdiction }): Promise<PublicReport[]> => {
    if (unknownFilter(jurisdiction)) {
      return [];
    }
    const n = Math.max(1, Math.min(limit ?? 200, MAX_LIST));
    const recent = await newestShown(ctx, jurisdiction, n);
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

export const clusters = query({
  args: { jurisdiction: v.optional(v.string()) },
  handler: async (ctx, { jurisdiction }): Promise<Cluster[]> => {
    if (unknownFilter(jurisdiction)) {
      return [];
    }
    const recent = await newestShown(ctx, jurisdiction, MAX_LIST);
    const result: Cluster[] = [];
    for (const doc of recent) {
      const report = publicReport(doc);
      const home = result.find(
        (cluster) =>
          cluster.latest.category === report.category &&
          cluster.latest.demo === report.demo &&
          distanceM(cluster, report) <= DUPLICATE_RADIUS_M,
      );
      if (home) {
        home.count += 1;
        home.confirmations += report.confirmations;
        home.first_day = report.day;
        continue;
      }
      result.push({
        id: doc._id,
        lat: report.lat,
        lng: report.lng,
        count: 1,
        confirmations: report.confirmations,
        first_day: report.day,
        last_day: report.day,
        latest: report,
      });
    }
    return result;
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
      .filter((q) => q.neq(q.field('model_version'), SEED_MODEL_VERSION))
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
      .filter((q) => q.neq(q.field('model_version'), SEED_MODEL_VERSION))
      .collect();
    return { expired: old.length, cutoff, enabled: retentionEnabled() };
  },
});
