import type { Filing, Jurisdiction, RequestType } from './api/types';

export type FilingPlan = {
  place: string;
  name: string;
  url: string | null;
  phone: string | null;
  phoneLabel: string | null;
  tel: string | null;
  app: string | null;
  general: boolean;
  outside: boolean;
};

const HTTPS_URL = /^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?(?:[/?#][^\s]*)?$/;
const PHONE = /^\+?[0-9(][0-9 ().-]*$/;
const MIN_DIGITS = 3;
const MAX_DIGITS = 15;
const MAX_URL = 2048;
const MAX_PHONE = 64;

function text(value: unknown): string | null {
  if (typeof value !== 'string' || value.includes('\0')) {
    return null;
  }
  return value.trim() ? value.trim() : null;
}

function phoneText(value: unknown): string | null {
  const phone = text(value);
  return phone && phone.length <= MAX_PHONE ? phone : null;
}

export function safeUrl(value: unknown): string | null {
  const url = text(value);
  return url && url.length <= MAX_URL && HTTPS_URL.test(url) ? url : null;
}

export function telUrl(value: unknown): string | null {
  const phone = phoneText(value);
  if (!phone || !PHONE.test(phone)) {
    return null;
  }
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length < MIN_DIGITS || digits.length > MAX_DIGITS) {
    return null;
  }
  return `tel:${phone.startsWith('+') ? '+' : ''}${digits}`;
}

function pageRead(filing: Filing | null | undefined) {
  return Array.isArray(filing?.takes) && filing.takes.length >= 2;
}

const PAGE_KINDS: Record<string, string> = { pavement_defect: 'pothole', streetlight: 'streetlight', graffiti: 'graffiti', garbage_debris: 'dumping' };

export function pageNames(filing: Filing | null | undefined, label: string | null) {
  const kind = label ? PAGE_KINDS[label] : undefined;
  return kind !== undefined && pageRead(filing) && filing?.takes?.includes(kind) === true;
}

export function filingPlan(
  where: Jurisdiction | null | undefined,
  filing: Filing | null | undefined,
  requestType: RequestType | null | undefined,
): FilingPlan | null {
  if (!where || where.id === 'sf') {
    return null;
  }
  const named = text(where.name) ?? 'this city';
  if (where.kind !== 'adapter_city') {
    const county = text(where.county) ?? named;
    const place = where.kind === 'outside_ca' ? named : (text(filing?.name) ?? (where.kind === 'ca_unincorporated' ? `${county} County` : named));
    return { place, name: place, url: pageRead(filing) && where.kind !== 'outside_ca' ? safeUrl(filing?.url) : null, phone: null, phoneLabel: null, tel: null, app: null, general: false, outside: where.kind === 'outside_ca' };
  }
  const place = named;
  const phoneLabel = text(filing?.phone_label);
  const phone = phoneLabel ? phoneText(filing?.phone) : null;
  return {
    place,
    name: text(filing?.name) ?? place,
    url: safeUrl(filing?.url),
    phone,
    phoneLabel: phone ? phoneLabel : null,
    tel: phone ? telUrl(phone) : null,
    app: text(filing?.app),
    general: requestType === null,
    outside: false,
  };
}

export function openFilingLabel(plan: FilingPlan) {
  return `Open ${plan.name}`;
}

export function openReportPageLabel(plan: FilingPlan) {
  return `Open ${plan.place}'s report page`;
}

export function callFilingLabel(plan: FilingPlan) {
  return `Call ${plan.phone}`;
}

export function callFilingName(plan: FilingPlan) {
  return `${callFilingLabel(plan)}, ${plan.phoneLabel}`;
}

function howToFile(plan: FilingPlan) {
  if (plan.url && plan.app) {
    return `Paste the report into ${plan.name} on the web or in the ${plan.app} app.`;
  }
  if (plan.url) {
    return `Paste the report into ${plan.name} on the web.`;
  }
  if (plan.app) {
    return `Paste the report into the ${plan.app} app.`;
  }
  if (plan.phone) {
    return `Call ${plan.phone}${plan.phoneLabel ? ` (${plan.phoneLabel})` : ''} to report it.`;
  }
  if (plan.outside) {
    return 'There is no filing link outside California.';
  }
  return `Report it to ${plan.name} directly.`;
}

export function generalRequestText(plan: FilingPlan) {
  return `${plan.name} has no request type for this, so it goes in as a general request.`;
}

export function fileHintText(plan: FilingPlan) {
  const how = `We never file for you. ${howToFile(plan)}`;
  return plan.general ? `${generalRequestText(plan)} ${how}` : how;
}

export function reportFailedHintText(plan: FilingPlan) {
  return plan.outside
    ? 'Try again, or copy the details and file them yourself.'
    : `Try again, or copy the details and file them with ${plan.name} yourself.`;
}

export function routeWhyText(plan: FilingPlan, requestType: RequestType | null | undefined) {
  if (plan.general) {
    return generalRequestText(plan);
  }
  return requestType ? `${plan.name} files this as ${requestType.name}.` : null;
}

export function routeDetailText(requestType: RequestType | null | undefined) {
  if (!requestType) {
    return null;
  }
  return requestType.department ? `${requestType.name}, ${requestType.department}` : requestType.name;
}
