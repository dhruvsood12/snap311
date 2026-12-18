import { ConvexReactClient } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import { LocationSource } from './location';

export { readClusters } from './clusterMatch';

export type NewReport = {
  category: string;
  display_name: string;
  agency: string;
  lat: number;
  lng: number;
  address: string | null;
  location_source: LocationSource;
  language: string;
  title_en: string;
  model_label: string;
  submitted_label?: string;
  confidence: number;
  chosen_by: 'model' | 'resident';
  agrees_with_classifier: boolean;
  model_version: string;
  city_open_nearby?: number;
};

export type SavedReport = NewReport & { _id: string; _creationTime: number; confirmations?: number };

export type ReportCluster = {
  id: string;
  lat: number;
  lng: number;
  count: number;
  first_reported_at: number;
  last_reported_at: number;
  city_open_nearby?: number;
  confirmations?: number;
  latest: SavedReport;
};

export const MAP_BUSY = 'The map is busy. Try again in a minute.';

export function isRateLimited(error: unknown) {
  return error instanceof ConvexError && error.data === 'rate_limited';
}

const url = process.env.EXPO_PUBLIC_CONVEX_URL?.trim();

export const convex = url ? new ConvexReactClient(url, { unsavedChangesWarning: false }) : null;

export const saveReport = makeFunctionReference<'mutation', NewReport, string>('reports:save');
export const confirmReport = makeFunctionReference<'mutation', { id: string }, number>('reports:confirm');
export const listClusters = makeFunctionReference<'query', Record<string, never>, ReportCluster[]>(
  'reports:clusters',
);
export const holderOfReport = makeFunctionReference<'query', { id: string; jurisdiction?: string }, string | null>(
  'reports:holderOf',
);
