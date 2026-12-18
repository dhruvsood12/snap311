export const CLUSTER_RADIUS_M = 75;

const EARTH_RADIUS_M = 6_371_000;

type Point = { lat: number; lng: number };

type Report = Point & { category: string };
type Anchor = Report & { _id: string };

type Cluster = Point & { id: string; latest: Report; holds?: readonly string[] };

type Listed = Point & { id: string; latest: Report };

export function distanceM(a: Point, b: Point) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function readClusters<T extends Listed>(
  listed: readonly T[] | undefined,
  holders: ReadonlyMap<string, string | null | undefined>,
): Array<T & { latest: T['latest'] & { _id: string }; holds: string[] }> | undefined {
  return listed?.map((cluster) => ({
    ...cluster,
    latest: { ...cluster.latest, _id: cluster.id },
    holds: [...holders].filter(([, holder]) => holder === cluster.id).map(([id]) => id),
  }));
}

export function openCluster<T extends Cluster>(
  open: { report: Anchor } | null,
  clusters: readonly T[] | undefined,
): T | null {
  if (!open || !clusters) {
    return null;
  }
  return clusters.find((cluster) => cluster.id === open.report._id) ?? clusterHolding(open.report, clusters);
}

export function followOpened<O extends { id: string; report: Anchor }>(
  open: O,
  clusters: readonly Cluster[],
): O | null {
  const holder = openCluster(open, clusters);
  if (!holder) {
    return null;
  }
  return holder.id === open.id ? open : { ...open, id: holder.id };
}

export function clusterHolding<T extends Cluster>(report: Report & { _id?: string }, clusters: readonly T[]): T | null {
  const id = report._id;
  return (
    (id === undefined ? undefined : clusters.find((cluster) => cluster.holds?.includes(id))) ??
    clusters.find(
      (cluster) => cluster.latest.category === report.category && distanceM(cluster, report) <= CLUSTER_RADIUS_M,
    ) ??
    null
  );
}
