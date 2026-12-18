import { api, ApiError, type Jurisdiction } from './api';

const CANNOT_PLACE = new Set([404, 503]);

export async function getJurisdiction(lat: number, lng: number): Promise<Jurisdiction | null> {
  try {
    return (await api.jurisdiction({ lat, lng })).jurisdiction;
  } catch (error) {
    if (error instanceof ApiError && CANNOT_PLACE.has(error.status)) {
      return null;
    }
    throw error;
  }
}
