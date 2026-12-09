import { ConvexError } from 'convex/values';

export type SaveProblem = 'busy' | 'rejected' | 'failed';

export function saveProblem(error: unknown): SaveProblem {
  if (error instanceof ConvexError) {
    return error.data === 'rate_limited' ? 'busy' : 'rejected';
  }
  return 'failed';
}
