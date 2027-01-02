import { defineSchema, defineTable } from 'convex/server';
import { Infer, v } from 'convex/values';

export const authorityGroup = v.union(
  v.literal('streets'),
  v.literal('traffic'),
  v.literal('water_sewer'),
  v.literal('cleanliness'),
  v.literal('other'),
);
export type AuthorityGroup = Infer<typeof authorityGroup>;

const commonFields = {
  category: v.string(),
  display_name: v.string(),
  agency: v.string(),
  lat: v.number(),
  lng: v.number(),
  location_source: v.union(v.literal('photo'), v.literal('gps'), v.literal('typed')),
  language: v.string(),
  model_label: v.string(),
  submitted_label: v.optional(v.string()),
  confidence: v.number(),
  chosen_by: v.union(v.literal('model'), v.literal('resident')),
  agrees_with_classifier: v.boolean(),
  model_version: v.string(),
  city_open_nearby: v.optional(v.number()),
  jurisdiction: v.optional(v.string()),
  authority_group: v.optional(authorityGroup),
  area: v.optional(v.string()),
};

const legacyFields = {
  address: v.optional(v.union(v.string(), v.null())),
  title_en: v.optional(v.string()),
};

export const reportFields = { ...commonFields, ...legacyFields };

export default defineSchema({
  reports: defineTable({
    ...commonFields,
    ...legacyFields,
    place: v.optional(v.union(v.string(), v.null())),
    confirmations: v.optional(v.number()),
  })
    .index('by_jurisdiction', ['jurisdiction'])
    .index('by_model_version', ['model_version']),
  writeLimits: defineTable({ name: v.string(), windowStart: v.number(), count: v.number() }).index('by_name', ['name']),
  writeRequests: defineTable({
    request_id: v.string(),
    kind: v.union(v.literal('save'), v.literal('confirm')),
    report: v.id('reports'),
    confirmations: v.optional(v.number()),
  }).index('by_request', ['kind', 'request_id']),
});
