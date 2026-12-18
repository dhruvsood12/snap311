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

export type Authority = { key: string; code: string; letter: string; name: string; short: string; tone: keyof Colors & `authority${string}` };

export const AUTHORITIES: Authority[] = [
  { key: 'PW', code: 'DPW', letter: 'D', name: 'SF Public Works', short: 'Public Works', tone: 'authorityPW' },
  { key: 'MTA', code: 'MTA', letter: 'M', name: 'SFMTA', short: 'SFMTA', tone: 'authorityMTA' },
  { key: 'PUC', code: 'PUC', letter: 'U', name: 'SF Public Utilities', short: 'SFPUC', tone: 'authorityPUC' },
  { key: 'OTHER', code: 'OTH', letter: 'H', name: 'Other (incl. Healthy Streets)', short: 'Other', tone: 'authorityOther' },
];

export const AUTHORITY_COUNT = AUTHORITIES.length;

function agencyText(agency: unknown) {
  return typeof agency === 'string' ? agency : '';
}

export function authorityOf(agency: unknown): Authority {
  const prefix = agencyText(agency).split(' - ')[0];
  return AUTHORITIES.find((authority) => authority.key === prefix) ?? AUTHORITIES[AUTHORITIES.length - 1];
}

export function agencyTitle(agency: unknown) {
  const authority = authorityOf(agency);
  return authority.key === 'OTHER' ? agencyText(agency) || authority.name : authority.name;
}

export function agencyUnit(agency: unknown) {
  const [, unit] = agencyText(agency).split(' - ');
  return unit?.trim() || null;
}

const LABEL_GROUPS = new Map<string, WorkGroup>(Object.entries(workGroups.labels as Record<string, WorkGroup>));

export function groupOf(label: string): WorkGroup {
  return LABEL_GROUPS.get(label) ?? 'other';
}
