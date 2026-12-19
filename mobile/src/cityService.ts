import type { Jurisdiction, RequestType } from './api/types';
import { type FilingPlan, routeDetailText, routeWhyText } from './filing';
import type { CityId } from './place';

export type CityService = { channel: string; requestTypes: Readonly<Record<string, string>> };

export const CITY_SERVICES: Readonly<Record<Exclude<CityId, 'sf'>, CityService>> = {
  la: {
    channel: 'MyLA311',
    requestTypes: {
      blocked_sidewalk: 'Obstructions',
      curb_ramp_defect: 'Report a Sidewalk Problem',
      encampment: 'Homeless Encampment',
      garbage_debris: 'Illegal Dumping Item Pickup',
      graffiti: 'Graffiti Removal',
      illegal_posting: 'Illegal Sign Removal, News Rack Issues',
      litter_receptacle: 'Public Street Receptacles',
      pavement_defect: 'Street Pavement Issues',
      sewer_flooding: 'Flooding',
      sidewalk_defect: 'Report a Sidewalk Problem',
      streetlight: 'Streetlight Repair Services',
      traffic_sign: 'Traffic Sign Issues',
      tree_issue: 'Tree Emergency',
    },
  },
  sd: {
    channel: 'Get It Done',
    requestTypes: {
      abandoned_vehicle: 'Parking - 72-Hours',
      blocking_driveway: 'Parking Violation / Blocked Driveway',
      curb_ramp_defect: 'Pavement Maintenance / DAMAGED CURB, CONCRETE CURB RAMPS REPAIR ISSUE',
      encampment: 'Encampment',
      garbage_debris: 'Illegal Dumping / Illegal Dumping',
      graffiti: 'Graffiti - Public',
      litter_receptacle: 'Trash/Recycling Collection / Street Litter Container',
      parked_on_sidewalk: 'Parking Violation / Sidewalk',
      pavement_defect: 'Pothole',
      sidewalk_defect: 'Sidewalk Repair Issue (all details)',
      streetlight: 'Street Light Maintenance (all details)',
      traffic_sign: 'Traffic Sign Maintenance',
      tree_issue: 'Tree Maintenance (all details)',
    },
  },
};

export function cityServiceOf(jurisdiction: unknown): CityService | null {
  return jurisdiction === 'la' || jurisdiction === 'sd' ? CITY_SERVICES[jurisdiction] : null;
}

function shownRequestType(requestType: string) {
  const halves = requestType.split('/');
  return halves.length === 2 && halves[0].trim() === halves[1].trim() ? halves[0].trim() : requestType;
}

export function serviceWhyText(service: CityService, label: unknown) {
  const requestType = typeof label === 'string' && Object.prototype.hasOwnProperty.call(service.requestTypes, label) ? service.requestTypes[label] : null;
  return requestType
    ? `${service.channel} lists this as ${shownRequestType(requestType)}.`
    : `${service.channel} has no matching category for this. Pick the closest one if you file.`;
}

export function routeTexts(plan: FilingPlan, where: Jurisdiction | null | undefined, requestType: RequestType | null | undefined, label: string) {
  const service = cityServiceOf(where?.id);
  return service
    ? { detail: null, why: serviceWhyText(service, label) }
    : { detail: routeDetailText(requestType), why: routeWhyText(plan, requestType) };
}
