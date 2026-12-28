export const NOTE_LIMIT = 500;

export class ApiError extends Error {
  status: number;
  code?: 'not_yet';

  constructor(status: number, message: string, code?: 'not_yet') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class MapWriteError extends ApiError {
  error: string | null;
  retryAfter: number | null;

  constructor(status: number, error: string | null, retryAfter: number | null) {
    super(status, `The server returned ${status}`);
    this.name = 'MapWriteError';
    this.error = error;
    this.retryAfter = retryAfter;
  }
}

export type Candidate = {
  label: string;
  display_name: string;
  agency: string;
  prob: number;
};

export type Classification = {
  model_version: string;
  top_k: Candidate[];
  abstain: boolean;
  abstain_threshold: number;
  latency_ms: number;
  used_location: boolean;
};

export type NearbyReport = {
  service_request_id: string;
  distance_m: number;
  requested_at: string;
  days_open: number;
  status: string;
  address?: string | null;
};

export type FixTime = {
  median_days: number;
  p75_days: number;
  n: number;
  scope: string;
};

export type WorkGroup = 'streets' | 'traffic' | 'water_sewer' | 'cleanliness' | 'other';

export type JurisdictionKind = 'adapter_city' | 'ca_city' | 'ca_unincorporated' | 'outside_ca';

export type Jurisdiction = {
  id: string;
  kind: JurisdictionKind;
  name: string;
  county: string | null;
  near_boundary: boolean;
};

export type RequestType = {
  name: string;
  department: string | null;
  authority_group: WorkGroup;
  live_check: boolean;
};

export type Filing = {
  name: string;
  url: string | null;
  takes?: string[];
  phone: string | null;
  phone_label?: string;
  app: string | null;
  verified_on: string | null;
};

export type JurisdictionResolved = {
  id: string;
  kind: JurisdictionKind;
  name: string;
  county: string | null;
  near_boundary: boolean;
  boundaries_version: string;
};

export type JurisdictionUnavailable = {
  error: 'jurisdiction_unavailable';
  detail: string;
};

export type JurisdictionResponse = JurisdictionResolved | JurisdictionUnavailable;

export type JurisdictionBadRequest = {
  error: 'bad_request';
  detail: string;
};

export type JurisdictionFields = {
  jurisdiction?: Jurisdiction;
  request_type?: RequestType | null;
  filing?: Filing;
  pack_version?: string;
};

export type Health = {
  status: 'ok';
  model_version: string;
  num_classes: number;
  report_ready?: boolean;
  jurisdictions?: string[];
  boundaries_version?: string | null;
};

export type CityContext = JurisdictionFields & {
  label: string;
  address: string | null;
  nearby_open: NearbyReport[];
  nearby_checked: boolean;
  fix_time: FixTime | null;
  data_as_of: string;
  report_writer_on?: boolean;
};

export type ReportLocation = {
  lat: number;
  lng: number;
  address: string | null;
};

export type ReportRequest = {
  image_b64: string;
  media_type: 'image/jpeg' | 'image/png' | 'image/webp';
  classification: Classification;
  chosen_label: string | null;
  language: string;
  location: ReportLocation | null;
  user_note: string | null;
};

export type Report = JurisdictionFields & {
  category: string;
  agrees_with_classifier: boolean;
  agency: string;
  title: string;
  description: string;
  title_en: string;
  description_en: string;
  next_steps: string;
  emergency: boolean;
  language: string;
  claude_model: string;
};

export type GeoPoint = {
  lat: number;
  lng: number;
};

export type PreparedPhoto = {
  uri: string;
  base64: string;
  key: string;
};

export type MapSaveRequest = {
  request_id: string;
  category: string;
  display_name: string;
  agency: string;
  lat: number;
  lng: number;
  location_source: 'gps' | 'photo' | 'typed';
  language: string;
  model_label: string;
  submitted_label?: string;
  confidence: number;
  chosen_by: 'model' | 'resident';
  agrees_with_classifier: boolean;
  model_version: string;
  city_open_nearby?: number;
  jurisdiction?: string;
  authority_group?: WorkGroup;
};

export type MapConfirmRequest = {
  id: string;
  request_id: string;
};

export type MapSaved = { id: string };

export type MapConfirmed = { confirmations: number };

export interface Api {
  classify(photo: PreparedPhoto, location: GeoPoint | null): Promise<Classification>;
  context(label: string, location: GeoPoint): Promise<CityContext>;
  report(request: ReportRequest): Promise<Report>;
  jurisdiction(location: GeoPoint): Promise<JurisdictionResponse | JurisdictionBadRequest>;
  mapSave(request: MapSaveRequest): Promise<MapSaved>;
  mapConfirm(request: MapConfirmRequest): Promise<MapConfirmed>;
}
