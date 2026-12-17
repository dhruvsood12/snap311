import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const reportFields = {
  category: v.string(),
  display_name: v.string(),
  agency: v.string(),
  lat: v.number(),
  lng: v.number(),
  address: v.union(v.string(), v.null()),
  location_source: v.union(v.literal('photo'), v.literal('gps'), v.literal('typed')),
  language: v.string(),
  title_en: v.string(),
  model_label: v.string(),
  submitted_label: v.optional(v.string()),
  confidence: v.number(),
  chosen_by: v.union(v.literal('model'), v.literal('resident')),
  agrees_with_classifier: v.boolean(),
  model_version: v.string(),
  city_open_nearby: v.optional(v.number()),
};

export default defineSchema({
  reports: defineTable({
    ...reportFields,
    confirmations: v.optional(v.number()),
    jurisdiction: v.optional(v.string()),
    authority_group: v.optional(
      v.union(v.literal('streets'), v.literal('traffic'), v.literal('water_sewer'), v.literal('cleanliness'), v.literal('other')),
    ),
  }).index('by_jurisdiction', ['jurisdiction']),
  writeLimits: defineTable({ name: v.string(), windowStart: v.number(), count: v.number() }).index('by_name', ['name']),
});
