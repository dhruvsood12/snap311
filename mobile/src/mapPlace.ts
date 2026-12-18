import workGroups from '../../contracts/work_groups.json';
import type { WorkGroup } from './api/types';
import { AUTHORITIES, authorityOf, categoryInfo, groupOf } from './categories';
import { CLUSTER_RADIUS_M, readClusters, roundCoord } from './clusterMatch';
import type { IconName } from './components/Icon';
import { dayAgo, dayAgoSpoken, pacificDay } from './elapsed';
import type { ListedCluster, MapReport, ReportCluster } from './live';
import { onMap } from './mapSave';
import type { Colors } from './tokens';

export type PinColours = 'agency' | 'group';

export const PIN_COLOURS: PinColours = 'agency';

export const V1_CLUSTER_RADIUS_M = 75;

const DATE_LIMIT_MS = 8.64e15 - 24 * 3_600_000;

type PinTone = keyof Colors & (`authority${string}` | `group${string}`);

export type PinMark = { kind: PinColours; key: string; code: string; short: string; tone: PinTone } & (
  | { letter: string; glyph?: undefined }
  | { glyph: IconName; letter?: undefined }
);

const GROUP_GLYPHS: Record<WorkGroup, { glyph: IconName; tone: PinTone }> = {
  streets: { glyph: 'groupStreets', tone: 'groupStreets' },
  traffic: { glyph: 'groupTraffic', tone: 'groupTraffic' },
  water_sewer: { glyph: 'groupWater', tone: 'groupWater' },
  cleanliness: { glyph: 'groupCleanliness', tone: 'groupCleanliness' },
  other: { glyph: 'groupOther', tone: 'groupOther' },
};

const GROUP_NAMES: ReadonlyMap<string, string> = new Map(workGroups.groups.map((group) => [group.id, group.display_name]));

const AGENCY_MARKS: readonly PinMark[] = AUTHORITIES.map(
  (authority): PinMark => ({
    kind: 'agency',
    key: authority.key,
    code: authority.code,
    short: authority.short,
    tone: authority.tone,
    letter: authority.letter,
  }),
);

const GROUP_MARKS: readonly PinMark[] = (Object.keys(GROUP_GLYPHS) as WorkGroup[]).map(
  (group): PinMark => ({
    kind: 'group',
    key: group,
    code: GROUP_NAMES.get(group) ?? group,
    short: GROUP_NAMES.get(group) ?? group,
    ...GROUP_GLYPHS[group],
  }),
);

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : null;
}

function groupName(group: unknown) {
  return (typeof group === 'string' && GROUP_NAMES.get(group)) || GROUP_NAMES.get('other') || 'Other';
}

export function categoryName(label: unknown, group?: unknown) {
  const info = typeof label === 'string' ? categoryInfo(label) : null;
  return info?.display_name ?? groupName(group ?? (typeof label === 'string' ? groupOf(label) : 'other'));
}

export function placeName(report: MapReport) {
  return text(report.display_name) ?? categoryName(report.category, report.authority_group);
}

export function placeAgency(report: MapReport) {
  if (typeof report.agency === 'string') {
    return report.agency;
  }
  return (typeof report.category === 'string' && categoryInfo(report.category)?.primary_agency) || '';
}

export function placeGroup(report: MapReport): WorkGroup {
  const group = report.authority_group;
  return typeof group === 'string' && Object.keys(GROUP_GLYPHS).includes(group) ? group : groupOf(report.category);
}

export function placeAddress(report: MapReport) {
  return text(report.address);
}

export function placeInSF(report: MapReport) {
  return report.jurisdiction === undefined || report.jurisdiction === null || report.jurisdiction === 'sf';
}

export function pinMarks(scheme: PinColours): readonly PinMark[] {
  return scheme === 'group' ? GROUP_MARKS : AGENCY_MARKS;
}

export function markFor(scheme: PinColours, report: MapReport): PinMark {
  const marks = pinMarks(scheme);
  const key = scheme === 'group' ? placeGroup(report) : authorityOf(placeAgency(report)).key;
  return marks.find((mark) => mark.key === key) ?? marks[marks.length - 1];
}

export const PIN_MARKS = pinMarks(PIN_COLOURS);

export function pinMarkOf(report: MapReport) {
  return markFor(PIN_COLOURS, report);
}

export function placeOrAgency(report: MapReport) {
  return placeInSF(report) ? pinMarkOf(report).short : text(report.place);
}

type Dated = Pick<ListedCluster, 'first_reported_at' | 'last_reported_at' | 'first_day' | 'last_day' | 'shape'>;

export type ClusterShape = 'v1' | 'public';

function detectShape(cluster: Dated): ClusterShape {
  return typeof cluster.last_day === 'string' || typeof cluster.last_reported_at !== 'number' ? 'public' : 'v1';
}

export function shapeOf(cluster: Dated): ClusterShape {
  return cluster.shape ?? detectShape(cluster);
}

function coord(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Math.abs(value) <= limit;
}

function pointOf(cluster: ListedCluster) {
  const lat = roundCoord(cluster.lat);
  const lng = roundCoord(cluster.lng);
  const { latest } = cluster;
  return {
    lat,
    lng,
    latestLat: coord(latest.lat, 90) ? roundCoord(latest.lat) : lat,
    latestLng: coord(latest.lng, 180) ? roundCoord(latest.lng) : lng,
  };
}

function publicOnly(cluster: ListedCluster): ListedCluster {
  const { id, count, confirmations, first_day, last_day, latest } = cluster;
  const { category, authority_group, jurisdiction, place, day } = latest;
  const at = pointOf(cluster);
  return {
    id,
    lat: at.lat,
    lng: at.lng,
    count,
    confirmations,
    first_day,
    last_day,
    shape: 'public',
    latest: {
      category,
      authority_group,
      jurisdiction,
      lat: at.latestLat,
      lng: at.latestLng,
      place,
      day,
      confirmations: latest.confirmations,
    },
  };
}

function timeOf(at: unknown) {
  return typeof at === 'number' && Number.isFinite(at) && Math.abs(at) <= DATE_LIMIT_MS ? at : null;
}

function openNearby(count: unknown) {
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

function v1Display(cluster: ListedCluster): ListedCluster {
  const { first_reported_at: firstAt, last_reported_at: lastAt, ...kept } = cluster;
  const { _creationTime: _made, ...latest } = cluster.latest;
  const last = timeOf(lastAt);
  const first = timeOf(firstAt);
  const lastDay = last === null ? undefined : pacificDay(last);
  const at = pointOf(cluster);
  return {
    ...kept,
    shape: 'v1',
    lat: at.lat,
    lng: at.lng,
    city_open_nearby: openNearby(cluster.city_open_nearby),
    first_day: first === null ? lastDay : pacificDay(first),
    last_day: lastDay,
    latest: { ...latest, lat: at.latestLat, lng: at.latestLng },
  };
}

export const MAX_PLACE_REPORTS = 500;

export const MAX_CONFIRMATIONS = 1_000_000;

export function confirmationCount(count: unknown) {
  return typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= MAX_CONFIRMATIONS ? count : null;
}

export function reportCount(count: unknown) {
  return typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= MAX_PLACE_REPORTS ? count : null;
}

function readable(row: unknown): row is ListedCluster {
  if (!row || typeof row !== 'object') {
    return false;
  }
  const { id, lat, lng, latest } = row as Partial<ListedCluster>;
  return typeof id === 'string' && coord(lat, 90) && coord(lng, 180) && !!latest && typeof latest === 'object';
}

export function readPlaces(listed: unknown): ReportCluster[] | null | undefined {
  if (listed === undefined) {
    return undefined;
  }
  if (!Array.isArray(listed)) {
    return null;
  }
  return readClusters(
    listed
      .filter(readable)
      .filter((cluster) => onMap(cluster.latest.category))
      .map((cluster) => ({
        ...(detectShape(cluster) === 'public' ? publicOnly(cluster) : v1Display(cluster)),
        count: reportCount(cluster.count),
        confirmations: confirmationCount(cluster.confirmations),
      })),
  );
}

export function placeRadius(cluster: Dated) {
  return shapeOf(cluster) === 'v1' ? V1_CLUSTER_RADIUS_M : CLUSTER_RADIUS_M;
}

export function mapRadius(clusters: readonly Dated[]) {
  if (clusters.length === 0) {
    return null;
  }
  return clusters.some((cluster) => shapeOf(cluster) === 'v1') ? V1_CLUSTER_RADIUS_M : CLUSTER_RADIUS_M;
}

export type PlaceWhen = { first: string; last: string; firstSpoken: string; lastSpoken: string };

function dayOf(day: unknown, at: unknown) {
  const time = timeOf(at);
  return typeof day === 'string' ? day : time === null ? null : pacificDay(time);
}

export function placeWhen(cluster: Dated, now = Date.now()): PlaceWhen | null {
  const lastDay = dayOf(cluster.last_day, cluster.last_reported_at);
  if (!lastDay) {
    return null;
  }
  const firstDay = dayOf(cluster.first_day, cluster.first_reported_at) ?? lastDay;
  const first = dayAgo(firstDay, now);
  const last = dayAgo(lastDay, now);
  const firstSpoken = dayAgoSpoken(firstDay, now);
  const lastSpoken = dayAgoSpoken(lastDay, now);
  return first && last && firstSpoken && lastSpoken ? { first, last, firstSpoken, lastSpoken } : null;
}

export function placeCount(cluster: Dated & { count: unknown }, now = Date.now()) {
  const when = placeWhen(cluster, now);
  const radius = placeRadius(cluster);
  const reports = reportCount(cluster.count);
  const several = reports !== null && reports > 1;
  const count = reports === null ? null : several ? `${reports} reports within ${radius} m` : '1 report';
  const time = when ? (several ? `first ${when.first}` : when.last) : null;
  const spokenCount = reports === null ? null : several ? `${reports} reports within ${radius} meters` : '1 report';
  const spokenTime = when ? (several ? `first ${when.firstSpoken}` : when.lastSpoken) : null;
  return { count, time, spoken: [spokenCount, spokenTime].filter(Boolean).join(', ') || null };
}
