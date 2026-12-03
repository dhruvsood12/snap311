import { LocationSource } from './location';

export type IdentifyRequest = {
  uri: string;
  key: string;
  language: string;
  note: string;
  lat?: number;
  lng?: number;
  address?: string;
  source?: LocationSource;
  accuracy?: number;
};

const KEEP = 8;
const requests = new Map<string, IdentifyRequest>();
let handed = 0;

export function handOff(request: IdentifyRequest) {
  handed += 1;
  const token = `${Date.now()}-${handed}`;
  requests.set(token, request);
  for (const old of requests.keys()) {
    if (requests.size <= KEEP) {
      break;
    }
    requests.delete(old);
  }
  return token;
}

export function handedOff(token: string | undefined) {
  return token ? requests.get(token) : undefined;
}
