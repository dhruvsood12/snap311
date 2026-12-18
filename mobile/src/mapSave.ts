import { ConvexError } from 'convex/values';

export type SaveProblem = 'busy' | 'rejected' | 'failed';

export type PlusOneProblem = 'busy' | 'gone' | 'error';

export function plusOneProblem(error: unknown): PlusOneProblem {
  if (error instanceof ConvexError) {
    if (error.data === 'rate_limited') {
      return 'busy';
    }
    if (error.data === 'report not found') {
      return 'gone';
    }
  }
  return 'error';
}

export function saveProblem(error: unknown): SaveProblem {
  if (error instanceof ConvexError) {
    return error.data === 'rate_limited' ? 'busy' : 'rejected';
  }
  return 'failed';
}

export const NOT_MAPPED: ReadonlySet<string> = new Set(['encampment']);

export const MAP_JURISDICTIONS: ReadonlySet<string> = new Set(['sf', 'la', 'sd', 'ca_generic', 'outside_ca']);

export function onMap(category: unknown) {
  return !NOT_MAPPED.has(typeof category === 'string' ? category.trim().toLowerCase() : '');
}

export function mapJurisdiction(id: string | null | undefined): string | null {
  return id && MAP_JURISDICTIONS.has(id) ? id : null;
}
