import resolvedExample from '../../../contracts/examples/jurisdiction.response.json';
import badRequestExample from '../../../contracts/examples/jurisdiction.response.bad_request.json';
import unavailableExample from '../../../contracts/examples/jurisdiction.response.unavailable.json';
import { JurisdictionBadRequest, JurisdictionResolved, JurisdictionUnavailable } from './types';

type AsJson<T> = { [K in keyof T]: T[K] extends string ? string : T[K] };

type SameKeys<A, B> = [keyof A] extends [keyof B] ? ([keyof B] extends [keyof A] ? true : false) : false;

export const jurisdictionExamples: [
  AsJson<JurisdictionResolved>,
  AsJson<JurisdictionUnavailable>,
  AsJson<JurisdictionBadRequest>,
] = [resolvedExample, unavailableExample, badRequestExample];

export const jurisdictionExampleKeys: [
  SameKeys<typeof resolvedExample, JurisdictionResolved>,
  SameKeys<typeof unavailableExample, JurisdictionUnavailable>,
  SameKeys<typeof badRequestExample, JurisdictionBadRequest>,
] = [true, true, true];
