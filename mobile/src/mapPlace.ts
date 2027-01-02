import workGroups from '../../contracts/work_groups.json';
import { cardCountText, pinLabel } from './a11yText';
import type { WorkGroup } from './api/types';
import { categoryInfo, groupOf } from './categories';
import { CLUSTER_RADIUS_M, readClusters, roundCoord } from './clusterMatch';
import { dayAgo, dayAgoSpoken, pacificDay } from './elapsed';
import { GROUP_MARKS, type GroupMark } from './groupMarks';
import type { ListedCluster, MapReport, ReportCluster } from './live';
import { onMap } from './mapSave';
import { type CityId, PLACE_CITIES, cityAt, inV1SanFranciscoBox } from './place';

export const V1_CLUSTER_RADIUS_M = 75;

const DATE_LIMIT_MS = 8.64e15 - 24 * 3_600_000;

export type PinMark = GroupMark & { key: WorkGroup; name: string };

const GROUP_NAMES: ReadonlyMap<string, string> = new Map(workGroups.groups.map((group) => [group.id, group.display_name]));

export const PIN_MARKS: readonly PinMark[] = (Object.keys(GROUP_MARKS) as WorkGroup[]).map(
  (group): PinMark => ({
    key: group,
    name: GROUP_NAMES.get(group) ?? group,
    ...GROUP_MARKS[group],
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
  return typeof group === 'string' && Object.keys(GROUP_MARKS).includes(group) ? group : groupOf(report.category);
}

export function placeDemo(report: Pick<MapReport, 'demo'> | undefined) {
  return report?.demo === true;
}

export function placeAddress(report: MapReport) {
  return text(report.address);
}

export function placeCity(report: MapReport): CityId | null {
  if (report.jurisdiction === undefined || report.jurisdiction === null) {
    return inV1SanFranciscoBox(report.lat, report.lng) ? 'sf' : (cityAt(report.lat, report.lng)?.id ?? null);
  }
  return PLACE_CITIES.find((city) => city.id === report.jurisdiction)?.id ?? null;
}

export function placeInSF(report: MapReport) {
  return placeCity(report) === 'sf';
}

export function placeSetName(reports: readonly MapReport[]) {
  const names = new Set(reports.map((report) => PLACE_CITIES.find((city) => city.id === placeCity(report))?.name ?? null));
  const [only] = names;
  return names.size === 1 && only ? only : 'California';
}

export function pinMarkOf(report: MapReport): PinMark {
  const key = placeGroup(report);
  return PIN_MARKS.find((mark) => mark.key === key) ?? PIN_MARKS[PIN_MARKS.length - 1];
}

const AREA_NAME = /^[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff][A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff -]{0,59}$/;

function sentArea(report: MapReport): unknown {
  return report.area;
}

function areaOf(report: MapReport) {
  const name = text(sentArea(report))?.trim();
  return name && AREA_NAME.test(name) ? name : null;
}

export function placeNear(report: MapReport) {
  const area = areaOf(report);
  if (!area || placeAddress(report)) {
    return null;
  }
  const city = placeInSF(report) ? null : text(report.place) ?? PLACE_CITIES.find(({ id }) => id === placeCity(report))?.name;
  return city && !area.toLowerCase().includes(city.toLowerCase()) ? `${area}, ${city}` : area;
}

export function placeOrGroup(report: MapReport) {
  const group = pinMarkOf(report).name;
  return [placeInSF(report) || placeNear(report) ? null : text(report.place), group === placeName(report) ? null : group].filter(Boolean).join(', ');
}

type Dated = Pick<ListedCluster, 'first_reported_at' | 'last_reported_at' | 'first_day' | 'last_day' | 'shape'> & { latest?: Pick<MapReport, 'demo'> };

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

function calendarDay(day: unknown) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return undefined;
  }
  const at = Date.parse(day);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === day ? day : undefined;
}

function publicOnly(cluster: ListedCluster): ListedCluster {
  const { id, count, confirmations, latest } = cluster;
  const { category, authority_group, jurisdiction, place } = latest;
  const area = areaOf(latest);
  const at = pointOf(cluster);
  return {
    id,
    lat: at.lat,
    lng: at.lng,
    count,
    confirmations,
    first_day: calendarDay(cluster.first_day),
    last_day: calendarDay(cluster.last_day),
    shape: 'public',
    latest: {
      category,
      authority_group,
      jurisdiction,
      lat: at.latestLat,
      lng: at.latestLng,
      place,
      ...(area ? { area } : null),
      day: calendarDay(latest.day),
      confirmations: latest.confirmations,
      ...(placeDemo(latest) ? { demo: true as const } : null),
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
  const { _creationTime: _made, area: _sent, ...latest } = cluster.latest;
  const area = areaOf(cluster.latest);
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
    latest: { ...latest, ...(area ? { area } : null), lat: at.latestLat, lng: at.latestLng },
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
  const seen = new Set<string>();
  return readClusters(
    listed
      .filter(readable)
      .filter((cluster) => onMap(cluster.latest.category))
      .filter((cluster) => !seen.has(cluster.id) && !!seen.add(cluster.id))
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
  if (!lastDay || placeDemo(cluster.latest)) {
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
  const demo = placeDemo(cluster.latest);
  const several = reports !== null && reports > 1;
  const count = cardCountText(reports, radius, 'm', demo);
  const time = when ? (several ? `first ${when.first}` : when.last) : null;
  const spokenCount = cardCountText(reports, radius, 'meters', demo);
  const spokenTime = when ? (several ? `first ${when.firstSpoken}` : when.lastSpoken) : null;
  return { count, time, spoken: [spokenCount, spokenTime].filter(Boolean).join(', ') || null };
}

export function placeDay(cluster: Dated & { count: unknown }, now = Date.now()) {
  const when = placeWhen(cluster, now);
  return when && ((reportCount(cluster.count) ?? 1) > 1 ? `latest ${when.lastSpoken}` : when.lastSpoken);
}

export function placeLabel(cluster: ReportCluster, selected: boolean, now = Date.now()) {
  const { latest } = cluster;
  const where = placeAddress(latest) ?? placeNear(latest);
  return [
    pinLabel(placeName(latest), cluster.count, null, null, false, placeDemo(latest)),
    placeDay(cluster, now),
    where && `near ${where}`,
    placeOrGroup(latest),
    selected && 'selected',
  ]
    .filter(Boolean)
    .join(', ');
}
