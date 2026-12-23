import abstainExample from '../../../contracts/examples/classify.response.abstain.json';
import classifyExample from '../../../contracts/examples/classify.response.json';
import contextExample from '../../../contracts/examples/context.response.json';
import laContextExample from '../../../contracts/examples/context.response.la.json';
import laPack from '../../../contracts/jurisdictions/la.json';
import sdPack from '../../../contracts/jurisdictions/sd.json';
import sfPack from '../../../contracts/jurisdictions/sf.json';
import { categoryInfo, groupOf } from '../categories';
import { type CityId, cityAt, inCalifornia, inSanFrancisco } from '../place';
import {
  type Api,
  type CityContext,
  type Classification,
  type Filing,
  type Jurisdiction,
  type JurisdictionBadRequest,
  type JurisdictionFields,
  type JurisdictionResponse,
  MapWriteError,
  type Report,
  type RequestType,
} from './types';

type Channel = { name: string; url: string } | null;

type PhoneLine = { label: string; number: string; reports_for?: string | string[] };

type Pack = {
  name: string;
  pack_version: string;
  last_verified: string;
  channels: { web: Channel; app_ios: Channel; app_android: Channel; phone: PhoneLine[] };
  types: Record<string, { request_type: string[]; department: string[]; live_check: boolean }>;
  not_handled: Record<string, { redirect: { name: string; url: string | null; phone: string | null } }>;
};

const PACKS: Record<CityId, Pack> = { sf: sfPack, la: laPack, sd: sdPack };

const MOCK_JURISDICTION: Jurisdiction = {
  id: 'sf',
  kind: 'adapter_city',
  name: 'San Francisco',
  county: 'San Francisco',
  near_boundary: false,
};

const MOCK_CITIES: Record<Exclude<CityId, 'sf'>, Jurisdiction> = {
  la: { id: 'la', kind: 'adapter_city', name: 'Los Angeles', county: 'Los Angeles', near_boundary: false },
  sd: { id: 'sd', kind: 'adapter_city', name: 'San Diego', county: 'San Diego', near_boundary: false },
};

const OUTSIDE_CALIFORNIA: Jurisdiction = {
  id: 'outside_ca',
  kind: 'outside_ca',
  name: 'Outside California',
  county: null,
  near_boundary: false,
};

const MOCK_BOUNDARIES = 'mock';
const MOCK_ELSEWHERE = 'the mock knows San Francisco, Los Angeles and San Diego only, not other California places';

function mockCity(lat: number, lng: number) {
  const city = cityAt(lat, lng);
  return city && city.id !== 'sf' ? { id: city.id, jurisdiction: MOCK_CITIES[city.id] } : null;
}

function requestType(pack: Pack, label: string): RequestType | null {
  const entry = pack.types[label];
  if (!entry) {
    return null;
  }
  return {
    name: entry.request_type[0],
    department: entry.department[0] ?? null,
    authority_group: groupOf(label),
    live_check: entry.live_check,
  };
}

function markedFor(line: PhoneLine, label: string) {
  return line.reports_for === 'all' || (Array.isArray(line.reports_for) && line.reports_for.includes(label));
}

function filingWith(name: string, url: string | null, line: PhoneLine | undefined, app: string | null, verified: string | null): Filing {
  const phone = line ? { phone: line.number, phone_label: line.label } : { phone: null };
  return { name, url, ...phone, app, verified_on: verified };
}

function filing(pack: Pack, label: string): Filing {
  const redirect = pack.not_handled[label]?.redirect;
  const { web, app_ios, app_android, phone } = pack.channels;
  if (redirect) {
    const line = phone.find((one) => one.number === redirect.phone && markedFor(one, label));
    return filingWith(redirect.name, redirect.url, line, null, redirect.url ? pack.last_verified : null);
  }
  const line = phone.find((one) => markedFor(one, label));
  return filingWith(web?.name ?? pack.name, web?.url ?? null, line, (app_ios ?? app_android)?.name ?? null, pack.last_verified);
}

function packFields(id: CityId, jurisdiction: Jurisdiction, label: string): JurisdictionFields {
  const pack = PACKS[id];
  return {
    jurisdiction,
    request_type: requestType(pack, label),
    filing: filing(pack, label),
    pack_version: pack.pack_version,
  };
}

function fieldsAt(label: string, lat: number | undefined, lng: number | undefined): JurisdictionFields {
  const city = lat !== undefined && lng !== undefined ? mockCity(lat, lng) : null;
  if (city) {
    return packFields(city.id, city.jurisdiction, label);
  }
  if (lat === undefined || lng === undefined || inSanFrancisco(lat, lng)) {
    return packFields('sf', MOCK_JURISDICTION, label);
  }
  if (inCalifornia(lat, lng)) {
    throw new Error(MOCK_ELSEWHERE);
  }
  return { jurisdiction: OUTSIDE_CALIFORNIA, request_type: null, filing: filingWith(OUTSIDE_CALIFORNIA.name, null, undefined, null, null), pack_version: PACKS.sf.pack_version };
}

function cityContext(label: string, fields: JurisdictionFields): CityContext {
  const live = !!fields.request_type?.live_check;
  return {
    label,
    address: null,
    nearby_open: [],
    nearby_checked: live,
    fix_time: live && fields.jurisdiction?.id === 'la' ? laContextExample.fix_time : null,
    data_as_of: laContextExample.data_as_of,
    report_writer_on: laContextExample.report_writer_on,
    ...fields,
  };
}

function mockJurisdiction(lat: number, lng: number): JurisdictionResponse | JurisdictionBadRequest {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { error: 'bad_request', detail: 'lat and lng must be a point on the map' };
  }
  if (inSanFrancisco(lat, lng)) {
    return { ...MOCK_JURISDICTION, boundaries_version: MOCK_BOUNDARIES };
  }
  const city = mockCity(lat, lng);
  if (city) {
    return { ...city.jurisdiction, boundaries_version: MOCK_BOUNDARIES };
  }
  if (!inCalifornia(lat, lng)) {
    return { ...OUTSIDE_CALIFORNIA, boundaries_version: MOCK_BOUNDARIES };
  }
  return {
    error: 'jurisdiction_unavailable',
    detail: MOCK_ELSEWHERE,
  };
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

  async context(label, location) {
    await wait(400);
    const fields = fieldsAt(label, location.lat, location.lng);
    if (fields.jurisdiction?.id !== 'sf') {
      return cityContext(label, fields);
    }
    const example: CityContext = contextExample;
    return { ...example, label, ...fields };
  },

  async report(request) {
    await wait(1200);
    const label = request.chosen_label ?? request.classification.top_k[0].label;
    const info = categoryInfo(label);
    const name = info?.display_name ?? label;
    const fields = fieldsAt(label, request.location?.lat, request.location?.lng);
    const sf = fields.jurisdiction?.id === 'sf';
    const where = request.location?.address ? ` at ${request.location.address}` : '';
    const text = `Mock data: no Claude call was made. With the API connected, Claude writes this report about the ${name.toLowerCase()}${where} in the chosen language, with an English copy.`;
    const report: Report = {
      category: label,
      agrees_with_classifier: label === request.classification.top_k[0].label,
      agency: sf ? (info?.primary_agency ?? '') : (fields.request_type?.department ?? ''),
      title: `Mock report: ${name}`,
      description: text,
      title_en: `Mock report: ${name}`,
      description_en: text,
      next_steps: 'Connect the API to get a real report. Fixline never files for you.',
      emergency: false,
      language: request.language,
      claude_model: 'mock',
      ...fields,
    };
    return report;
  },

  async jurisdiction(location) {
    await wait(300);
    return mockJurisdiction(location.lat, location.lng);
  },

  async mapSave() {
    throw new MapWriteError(503, 'map_unavailable', null);
  },

  async mapConfirm() {
    throw new MapWriteError(503, 'map_unavailable', null);
  },
};
