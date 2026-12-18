import abstainExample from '../../../contracts/examples/classify.response.abstain.json';
import classifyExample from '../../../contracts/examples/classify.response.json';
import contextExample from '../../../contracts/examples/context.response.json';
import { categoryInfo } from '../categories';
import { inCalifornia, inSanFrancisco } from '../place';
import type { Api, Classification, CityContext, Jurisdiction, JurisdictionBadRequest, JurisdictionResponse, Report } from './types';

const MOCK_JURISDICTION: Jurisdiction = {
  id: 'sf',
  kind: 'adapter_city',
  name: 'San Francisco',
  county: 'San Francisco',
  near_boundary: false,
};

const OUTSIDE_CALIFORNIA: Jurisdiction = {
  id: 'outside_ca',
  kind: 'outside_ca',
  name: 'Outside California',
  county: null,
  near_boundary: false,
};

const MOCK_BOUNDARIES = 'mock';

function mockJurisdiction(lat: number, lng: number): JurisdictionResponse | JurisdictionBadRequest {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { error: 'bad_request', detail: 'lat and lng must be a point on the map' };
  }
  if (inSanFrancisco(lat, lng)) {
    return { ...MOCK_JURISDICTION, boundaries_version: MOCK_BOUNDARIES };
  }
  if (!inCalifornia(lat, lng)) {
    return { ...OUTSIDE_CALIFORNIA, boundaries_version: MOCK_BOUNDARIES };
  }
  return { error: 'jurisdiction_unavailable', detail: 'the mock knows San Francisco only, not other California places' };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isUnsure(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return (hash & 1) === 1;
}

export const mockApi: Api = {
  async classify(photo, location) {
    await wait(600);
    const example: Classification = isUnsure(photo.key) ? abstainExample : classifyExample;
    return { ...example, used_location: location !== null };
  },

  async context(label) {
    await wait(400);
    const example: CityContext = contextExample;
    return { ...example, label, jurisdiction: MOCK_JURISDICTION };
  },

  async report(request) {
    await wait(1200);
    const label = request.chosen_label ?? request.classification.top_k[0].label;
    const info = categoryInfo(label);
    const name = info?.display_name ?? label;
    const where = request.location?.address ? ` at ${request.location.address}` : '';
    const text = `Mock data: no Claude call was made. With the API connected, Claude writes this report about the ${name.toLowerCase()}${where} in the chosen language, with an English copy.`;
    const report: Report = {
      category: label,
      agrees_with_classifier: label === request.classification.top_k[0].label,
      agency: info?.primary_agency ?? '',
      title: `Mock report: ${name}`,
      description: text,
      title_en: `Mock report: ${name}`,
      description_en: text,
      next_steps: 'Connect the API to get a real report. Fixline never files for you.',
      emergency: false,
      language: request.language,
      claude_model: 'mock',
      jurisdiction: MOCK_JURISDICTION,
    };
    return report;
  },

  async jurisdiction(location) {
    await wait(300);
    return mockJurisdiction(location.lat, location.lng);
  },
};
