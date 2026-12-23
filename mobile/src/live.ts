import { ConvexReactClient } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import type { WorkGroup } from './api/types';
import { LocationSource } from './location';

export type NewReport = {
  category: string;
  display_name: string;
  agency: string;
  lat: number;
  lng: number;
  address: null;
  location_source: LocationSource;
  language: string;
  title_en: '';
  model_label: string;
  submitted_label?: string;
  confidence: number;
  chosen_by: 'model' | 'resident';
  agrees_with_classifier: boolean;
  model_version: string;
  city_open_nearby?: number;
};

type LegacyRead = { address: string | null; title_en: string };

type V1Only = Omit<NewReport, 'category' | 'lat' | 'lng' | 'address' | 'title_en'> & LegacyRead & { _creationTime: number };

type PublicOnly = {
  authority_group: WorkGroup | null;
  jurisdiction: string | null;
  place: string | null;
  area: string | null;
  day: string;
};

export type MapReport = { category: string; lat: number; lng: number; _id?: string; confirmations?: number } & Partial<V1Only> &
  Partial<PublicOnly>;

export type ListedCluster = {
  id: string;
  lat: number;
  lng: number;
  count: number;
  confirmations?: number;
  first_reported_at?: number;
  last_reported_at?: number;
  city_open_nearby?: number;
  first_day?: string;
  last_day?: string;
  shape?: 'v1' | 'public';
  latest: MapReport;
};

export type ReportCluster = Omit<ListedCluster, 'count' | 'confirmations'> & {
  count: number | null;
  confirmations: number | null;
  latest: MapReport & { _id: string };
};

export const MAP_BUSY = 'The map is busy. Try again in a minute.';

export function isRateLimited(error: unknown) {
  return error instanceof ConvexError && error.data === 'rate_limited';
}

const url = process.env.EXPO_PUBLIC_CONVEX_URL?.trim();

export const convex = url ? new ConvexReactClient(url, { unsavedChangesWarning: false }) : null;

export const saveReport = makeFunctionReference<'mutation', NewReport, string>('reports:save');
export const confirmReport = makeFunctionReference<'mutation', { id: string }, number>('reports:confirm');
export const listClusters = makeFunctionReference<'query', Record<string, never>, ListedCluster[]>(
  'reports:clusters',
);
