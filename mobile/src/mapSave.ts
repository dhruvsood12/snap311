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
