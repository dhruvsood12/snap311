import workGroups from '../../contracts/work_groups.json';
import type { WorkGroup } from './api/types';
import { AUTHORITIES, authorityOf, categoryInfo, groupOf } from './categories';
import { CLUSTER_RADIUS_M, readClusters } from './clusterMatch';
import type { IconName } from './components/Icon';
import { ago, agoSpoken, dayAgo, dayAgoSpoken } from './elapsed';
import type { ListedCluster, MapReport, ReportCluster } from './live';
import { onMap } from './mapSave';
import type { Colors } from './tokens';

export type PinColours = 'agency' | 'group';

export const PIN_COLOURS: PinColours = 'agency';

export const V1_CLUSTER_RADIUS_M = 75;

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

export function placeName(report: MapReport) {
  return report.display_name || categoryInfo(report.category)?.display_name || report.category;
}

export function placeAgency(report: MapReport) {
  return report.agency || categoryInfo(report.category)?.primary_agency || '';
}

export function placeGroup(report: MapReport): WorkGroup {
  return report.authority_group ?? groupOf(report.category);
}

export function placeAddress(report: MapReport) {
  return report.address || null;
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

type Dated = Pick<ListedCluster, 'first_reported_at' | 'last_reported_at' | 'first_day' | 'last_day'>;

export type ClusterShape = 'v1' | 'public';

export function shapeOf(cluster: Dated): ClusterShape {
  return typeof cluster.last_day === 'string' || typeof cluster.last_reported_at !== 'number' ? 'public' : 'v1';
}

function publicOnly({ id, lat, lng, count, confirmations, first_day, last_day, latest }: ListedCluster): ListedCluster {
  const { category, authority_group, jurisdiction, place, day } = latest;
  return {
    id,
    lat,
    lng,
    count,
    confirmations,
    first_day,
    last_day,
    latest: { category, authority_group, jurisdiction, lat: latest.lat, lng: latest.lng, place, day, confirmations: latest.confirmations },
  };
}

export function readPlaces(listed: readonly ListedCluster[] | undefined): ReportCluster[] | undefined {
  return readClusters(
    listed
      ?.filter((cluster) => onMap(cluster.latest.category))
      .map((cluster) => (shapeOf(cluster) === 'public' ? publicOnly(cluster) : cluster)),
  );
}

export function placeRadius(cluster: Dated) {
  return shapeOf(cluster) === 'v1' ? V1_CLUSTER_RADIUS_M : CLUSTER_RADIUS_M;
}

export function mapRadius(clusters: readonly Dated[]) {
  return clusters.some((cluster) => shapeOf(cluster) === 'v1') ? V1_CLUSTER_RADIUS_M : CLUSTER_RADIUS_M;
}

export type PlaceWhen = { first: string; last: string; firstSpoken: string; lastSpoken: string };

export function placeWhen(cluster: Dated, now = Date.now()): PlaceWhen | null {
  const lastAt = cluster.last_reported_at;
  if (shapeOf(cluster) === 'v1' && typeof lastAt === 'number') {
    const first = cluster.first_reported_at ?? lastAt;
    return {
      first: ago(first, now),
      last: ago(lastAt, now),
      firstSpoken: agoSpoken(first, now),
      lastSpoken: agoSpoken(lastAt, now),
    };
  }
  if (typeof cluster.last_day !== 'string') {
    return null;
  }
  const firstDay = cluster.first_day ?? cluster.last_day;
  const first = dayAgo(firstDay, now);
  const last = dayAgo(cluster.last_day, now);
  const firstSpoken = dayAgoSpoken(firstDay, now);
  const lastSpoken = dayAgoSpoken(cluster.last_day, now);
  return first && last && firstSpoken && lastSpoken ? { first, last, firstSpoken, lastSpoken } : null;
}

export function placeCount(cluster: Dated & { count: number }, now = Date.now()) {
  const when = placeWhen(cluster, now);
  const radius = placeRadius(cluster);
  const several = cluster.count > 1;
  const count = several ? `${cluster.count} reports within ${radius} m` : '1 report';
  const time = when ? (several ? `first ${when.first}` : when.last) : null;
  const spokenCount = several ? `${cluster.count} reports within ${radius} meters` : '1 report';
  const spokenTime = when ? (several ? `first ${when.firstSpoken}` : when.lastSpoken) : null;
  return { count, time, spoken: spokenTime ? `${spokenCount}, ${spokenTime}` : spokenCount };
}
