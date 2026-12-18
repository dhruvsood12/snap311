import categories from '../../contracts/categories.json';
import workGroups from '../../contracts/work_groups.json';
import type { WorkGroup } from './api/types';
import type { Colors } from './tokens';

type Category = { label: string; display_name: string; primary_agency: string };

const byLabel = new Map<string, Category>(
  (categories.classes as Category[]).map((category) => [category.label, category]),
);

export const CATEGORY_COUNT = byLabel.size;

export const ALL_CATEGORIES = [...byLabel.values()].sort((a, b) => a.display_name.localeCompare(b.display_name));

export function categoryInfo(label: string) {
  return byLabel.get(label) ?? null;
}

export type Authority = { key: WorkGroup; code: string; letter: string; name: string; short: string; tone: keyof Colors & `authority${string}` };

export const AUTHORITIES: Authority[] = [
  { key: 'streets', code: 'Streets', letter: 'S', name: 'Streets and sidewalks', short: 'Streets', tone: 'authorityPW' },
  { key: 'traffic', code: 'Traffic', letter: 'T', name: 'Traffic and parking', short: 'Traffic', tone: 'authorityMTA' },
  { key: 'water_sewer', code: 'Water', letter: 'W', name: 'Water and sewer', short: 'Water and sewer', tone: 'authorityPUC' },
  { key: 'cleanliness', code: 'Cleanliness', letter: 'C', name: 'Cleanliness', short: 'Cleanliness', tone: 'authorityPW' },
  { key: 'other', code: 'Other', letter: 'O', name: 'Other', short: 'Other', tone: 'authorityOther' },
];

export const AUTHORITY_COUNT = AUTHORITIES.length;

const groupOf = new Map<string, WorkGroup>(Object.entries(workGroups.labels as Record<string, WorkGroup>));

const OTHER = AUTHORITIES[AUTHORITIES.length - 1];

export function authorityOf(label: string): Authority {
  const group = groupOf.get(label);
  return AUTHORITIES.find((authority) => authority.key === group) ?? OTHER;
}

const SF_AGENCY_NAMES = new Map([
  ['PW', 'SF Public Works'],
  ['MTA', 'SFMTA'],
  ['PUC', 'SF Public Utilities'],
]);

export function agencyTitle(agency: string) {
  return SF_AGENCY_NAMES.get(agency.split(' - ')[0]) ?? agency;
}

export function agencyUnit(agency: string) {
  const [, unit] = agency.split(' - ');
  return unit?.trim() || null;
}
