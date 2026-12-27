import type { Filing, Jurisdiction, NearbyReport, RequestType } from './api/types';
import { lastYearText, outsideCaliforniaText, retryOrCopyText, writerOffText } from './a11yText';
import { agencyTitle } from './categories';
import { type FilingPlan, filingPlan, routeDetailText, routeWhyText, safeUrl } from './filing';
import { type CityId, PLACE_CITIES, type Point, cityAt, pacificDate } from './place';

export type CityService = {
  channel: string;
  url: string;
  requestTypes: Readonly<Record<string, readonly string[]>>;
};

export const CITY_SERVICES: Readonly<Record<Exclude<CityId, 'sf'>, CityService>> = {
  la: {
    channel: 'MyLA311',
    url: 'https://myla311.lacity.gov',
    requestTypes: {
      blocked_sidewalk: ['Obstructions'],
      curb_ramp_defect: ['Report a Sidewalk Problem'],
      encampment: ['Homeless Encampment'],
      garbage_debris: ['Illegal Dumping Item Pickup'],
      graffiti: ['Graffiti Removal'],
      illegal_posting: ['Illegal Sign Removal, News Rack Issues'],
      litter_receptacle: ['Public Street Receptacles'],
      pavement_defect: ['Street Pavement Issues'],
      sewer_flooding: ['Flooding'],
      sidewalk_defect: ['Report a Sidewalk Problem'],
      streetlight: ['Streetlight Repair Services'],
      traffic_sign: ['Traffic Sign Issues'],
      tree_issue: ['Tree Emergency', 'Tree Obstruction', 'Street Tree Inspection'],
    },
  },
  sd: {
    channel: 'Get It Done',
    url: 'https://www.sandiego.gov/get-it-done',
    requestTypes: {
      abandoned_vehicle: ['Parking - 72-Hours'],
      blocking_driveway: ['Parking Violation / Blocked Driveway'],
      curb_ramp_defect: ['Pavement Maintenance / DAMAGED CURB', 'Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE', 'Sidewalk Repair Issue / Curb Maintenance'],
      encampment: ['Encampment'],
      garbage_debris: ['Illegal Dumping / Illegal Dumping'],
      graffiti: ['Graffiti - Public', 'Graffiti - Private'],
      litter_receptacle: ['Trash/Recycling Collection / Street Litter Container'],
      parked_on_sidewalk: ['Parking Violation / Sidewalk'],
      pavement_defect: ['Pothole'],
      sidewalk_defect: ['Sidewalk Repair Issue (all details)'],
      streetlight: ['Street Light Maintenance (all details)'],
      traffic_sign: ['Traffic Sign Maintenance', 'ROW Maintenance / SIGN - MAINT *'],
      tree_issue: ['Tree Maintenance (all details)'],
    },
  },
};

type CityAnswer = { jurisdiction?: Jurisdiction | null; filing?: Filing | null; request_type?: RequestType | null };

export function cityServiceOf(jurisdiction: unknown): CityService | null {
  return jurisdiction === 'la' || jurisdiction === 'sd' ? CITY_SERVICES[jurisdiction] : null;
}

const MATCH_NOTE = / (?:\(all details\)|\*)$/;

function shownRequestType(requestType: string) {
  const name = requestType.replace(MATCH_NOTE, '');
  const halves = name.split('/');
  return halves.length === 2 && halves[0].trim() === halves[1].trim() ? halves[0].trim() : name;
}

function formatType(requestType: string) {
  return `\u201c${shownRequestType(requestType)}\u201d`;
}

function typeList(requestTypes: readonly string[]) {
  const shown = requestTypes.map(formatType);
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} or ${shown[shown.length - 1]}` : (shown[0] ?? null);
}

function serviceTypes(service: CityService, label: unknown) {
  const known = typeof label === 'string' && Object.prototype.hasOwnProperty.call(service.requestTypes, label);
  return typeList(known ? service.requestTypes[label] : []);
}

export function serviceWhyText(service: CityService, label: unknown) {
  const types = serviceTypes(service, label);
  return types
    ? `${service.channel} lists this as ${types}.`
    : `${service.channel} has no matching category for this. Pick the closest one if you file.`;
}

export function serviceCategoryText(service: CityService, label: unknown) {
  const types = serviceTypes(service, label);
  return types ? `${service.channel} category: ${types}` : null;
}

export function pickerSourceText(service: CityService, label: unknown) {
  const types = serviceTypes(service, label);
  return types ? `${service.channel}: ${types}` : `Not listed in ${service.channel}`;
}

export function routeTexts(plan: FilingPlan, where: { id: string } | null | undefined, requestType: RequestType | null | undefined, label: string) {
  const service = cityServiceOf(where?.id);
  return service
    ? { detail: null, why: serviceWhyText(service, label) }
    : { detail: routeDetailText(requestType), why: routeWhyText(plan, requestType) };
}

export function routeCityId(city: CityAnswer | null | undefined, location: Point | null | undefined): string | undefined {
  if (city?.jurisdiction) {
    return city.jurisdiction.id;
  }
  return location ? cityAt(location.lat, location.lng)?.id : undefined;
}

export function resultPlan(city: CityAnswer | null | undefined, location: Point | null | undefined): FilingPlan | null {
  if (city?.jurisdiction) {
    return filingPlan(city.jurisdiction, city.filing, city.request_type);
  }
  const here = location ? cityAt(location.lat, location.lng) : null;
  const service = here ? cityServiceOf(here.id) : null;
  if (!here || !service) {
    return null;
  }
  return { place: here.name, name: service.channel, url: safeUrl(service.url), phone: null, phoneLabel: null, tel: null, app: null, general: false, outside: false };
}

export function contextFits(context: { jurisdiction?: Jurisdiction | null }, location: Point | null | undefined) {
  if (context.jurisdiction || !location) {
    return true;
  }
  return cityAt(location.lat, location.lng)?.id === 'sf';
}

export function offersReport(context: (CityAnswer & { report_writer_on?: boolean }) | null, location: Point | null) {
  if (!location) {
    return true;
  }
  return routeCityId(context, location) === 'sf' ? context?.report_writer_on !== false : context?.report_writer_on === true;
}

export function noReportText(city: CityAnswer | null, location: Point | null, failed: boolean) {
  const plan = resultPlan(city, location);
  if (plan?.outside) {
    return outsideCaliforniaText();
  }
  const place = plan?.place ?? 'San Francisco';
  const channel = cityServiceOf(routeCityId(city, location))?.channel ?? plan?.name ?? 'SF311';
  return failed ? retryOrCopyText(place, channel) : writerOffText(place, channel);
}

export function noLiveCheck(context: { nearby_checked: boolean; request_type?: RequestType | null }) {
  return (
    context.nearby_checked === false &&
    Object.prototype.hasOwnProperty.call(context, 'request_type') &&
    (context.request_type === null || context.request_type?.live_check === false)
  );
}

const DAY_MS = 86_400_000;
const AGE_ROUNDING_DAYS = 0.005;

type CheckAnswer = { jurisdiction?: Jurisdiction | null; nearby_open: readonly NearbyReport[]; data_as_of: string };

export function lastYearChecked(context: CheckAnswer): number | null {
  const [newest] = context.nearby_open;
  if (context.jurisdiction?.id !== 'la' || !newest) {
    return null;
  }
  const lastRecord = Number(context.data_as_of.slice(0, 4));
  const checkedAt = new Date(Date.parse(`${newest.requested_at}Z`) + (newest.days_open + AGE_ROUNDING_DAYS) * DAY_MS);
  return lastRecord < checkedAt.getUTCFullYear() ? lastRecord : null;
}

export function lastYearLine(context: CheckAnswer) {
  const year = lastYearChecked(context);
  return year ? lastYearText(year) : null;
}

export function missingYear(context: CheckAnswer & { nearby_checked: boolean }, today = pacificDate()): number | null {
  const year = Number(today.slice(0, 4));
  return context.jurisdiction?.id === 'la' && context.nearby_checked === false && Number(context.data_as_of.slice(0, 4)) < year ? year : null;
}

export function noCheckText(plan: FilingPlan | null, jurisdictionId: string | null | undefined) {
  const generic = !!jurisdictionId && !PLACE_CITIES.some((city) => city.id === jurisdictionId);
  const place = plan && !plan.outside ? plan.place : null;
  if (generic) {
    return place ? `Fixline can't check open city reports in ${place}.` : "Fixline can't check open city reports here.";
  }
  return place
    ? `Fixline can't check open city reports for this kind of problem in ${place}.`
    : "Fixline can't check open city reports for this kind of problem here.";
}

export function noCheckLine(context: CityAnswer, location: Point | null | undefined) {
  return noCheckText(resultPlan(context, location), context.jurisdiction?.id);
}

export function routedName(location: Point | null | undefined, agency: string | null) {
  const here = location ? cityAt(location.lat, location.lng) : null;
  if (here && here.id !== 'sf') {
    return here.name;
  }
  return agency ? agencyTitle(agency) : null;
}
