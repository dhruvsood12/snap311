import { api, type JurisdictionKind, type JurisdictionResolved } from './api';

const KINDS: readonly string[] = ['adapter_city', 'ca_city', 'ca_unincorporated', 'outside_ca'] satisfies JurisdictionKind[];

const FIELDS = ['boundaries_version', 'county', 'id', 'kind', 'name', 'near_boundary'];

function isKind(kind: unknown): kind is JurisdictionKind {
  return typeof kind === 'string' && KINDS.includes(kind);
}

function resolved(body: unknown): JurisdictionResolved | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return null;
  }
  const keys = Object.keys(body).sort();
  if (keys.length !== FIELDS.length || keys.some((key, index) => key !== FIELDS[index])) {
    return null;
  }
  const { id, kind, name, county, near_boundary, boundaries_version } = body as Record<string, unknown>;
  if (
    typeof id !== 'string' ||
    !isKind(kind) ||
    typeof name !== 'string' ||
    !(county === null || typeof county === 'string') ||
    typeof near_boundary !== 'boolean' ||
    typeof boundaries_version !== 'string'
  ) {
    return null;
  }
  return { id, kind, name, county, near_boundary, boundaries_version };
}

export async function getJurisdiction(lat: number, lng: number): Promise<JurisdictionResolved | null> {
  try {
    return resolved(await api.jurisdiction({ lat, lng }));
  } catch {
    return null;
  }
}
