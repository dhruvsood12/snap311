export function shownMeters(meters: number) {
  return `${meters}\u00A0m`;
}

export function saidText(text: string) {
  return text.replaceAll('\u00A0', ' ');
}

export function classificationText(name: string, confidence: number, agencyName: string | null) {
  const percent = Math.round(confidence * 100);
  const head = `${name}, ${percent} percent confident.`;
  return agencyName ? `${head} Routed to ${agencyName}.` : head;
}

export function abstainText() {
  return "The model isn't sure. Choose the closest category.";
}

export function classifyFailedText(timedOut: boolean) {
  const head = timedOut ? 'Classification timed out.' : "Couldn't identify this photo.";
  return `${head} Your photo, location and note are still here.`;
}

export function reportWrittenText(language: string) {
  return language === 'English' ? 'Your report is ready.' : `Your report is ready, in ${language}.`;
}

export function writingReportText(language: string) {
  return language === 'English' ? 'Writing your report.' : `Writing your report, in ${language}.`;
}

export function reportFailedText(reason?: string | null) {
  const line = "Couldn't write the report. Your photo, category and choices are kept.";
  const why = reason?.trim();
  return why ? `${/[.!?]$/.test(why) ? why : `${why}.`} ${line}` : line;
}

export function emergencyText() {
  return 'Possible emergency. This looks dangerous. Call 911.';
}

export function mapSavedText() {
  return 'Added to the live map.';
}

export function fileItText(filingName?: string) {
  return filingName ? `file it with ${filingName}` : 'file it on sf311.org';
}

export function mapRejectedText(filingName?: string) {
  return `The live map can't take this report. You can still copy it and ${fileItText(filingName)}.`;
}

export function mapSaveFailedText(filingName?: string) {
  return `Couldn't add this to the live map. Try again, or copy it and ${fileItText(filingName)}.`;
}

export function offMapText() {
  return 'Encampment reports stay off the live map.';
}

export function mapWaitingText() {
  return 'Still adding this to the live map. Keep Fixline open.';
}

export function mapBusyText(wait: string) {
  return `The map is busy. Try again in ${wait}.`;
}

export function mapSaveLimitedText(wait: string, filingName?: string) {
  return `Too many reports were added to the map from your network. Try again in ${wait}, or copy this report and ${fileItText(filingName)}.`;
}

export function plusOneLimitedText(wait: string) {
  return `Too many +1 taps came from your network. Try again in ${wait}.`;
}

export function mapNeedsServerText() {
  return "This copy of Fixline isn't connected to its server, so it can't add to the live map.";
}

export function plusOneNeedsServerText() {
  return "This copy of Fixline isn't connected to its server, so it can't add a +1.";
}

export function plusOneDoneText() {
  return 'Plus one added.';
}

export function plusOneFailedText() {
  return 'Plus one failed. Retry plus one.';
}

export function plusOneLabel(visible: string) {
  return `${visible}. Plus one: I see the same issue here`;
}

export function plusOneDoneLabel() {
  return '+1 added. Plus one added';
}

export function plusOneErrorLabel() {
  return 'Retry +1. Plus one failed.';
}

export function plusOneGoneText() {
  return 'This report is no longer on the map.';
}

export function plusOneGoneLabel() {
  return 'Report removed. This report is no longer on the map.';
}

export function plusOneRetryLabel(reason: string) {
  return `Retry +1. ${reason}`;
}

export function photoAddedText() {
  return 'Photo added.';
}

export function locationFoundText(address?: string) {
  return address ? `Location found: ${address}.` : 'Location found.';
}

export function typeAddressText() {
  return 'Type the street address instead.';
}

export function locationFailedText(denied: boolean) {
  return `${denied ? 'Location access is off.' : "Couldn't find your location."} ${typeAddressText()}`;
}

function openReportsText(count: number, capped: boolean | undefined, radius: number) {
  return `${count}${capped ? '+' : ''} open ${count === 1 ? 'report' : 'reports'} within ${radius} m.`;
}

export function duplicateChoiceText() {
  return 'Choose Same issue or Different.';
}

export function lastYearText(year: number) {
  return `Only the city's ${year} records were checked. Newer reports may be missing, and one listed as open may already be closed.`;
}

export function duplicateCheckText(count: number, capped: boolean, radius: number, canReport = true, note: string | null = null) {
  if (count === 0) {
    return `No open reports of this kind within ${radius} m.`;
  }
  const found = [openReportsText(count, capped, radius), note].filter(Boolean).join(' ');
  return canReport ? `${found} ${duplicateChoiceText()}` : found;
}

export type CheckOutcome =
  | { state: 'loading' }
  | { state: 'ready'; count: number; capped: boolean; note?: string | null }
  | { state: 'none'; line: string }
  | { state: 'error'; incomplete?: boolean };

export type CheckNews = { focus: 'checking' | 'duplicate' | 'retry' | 'noCheck' | 'route' | null; speech: string[] };

export function checkNews(outcome: CheckOutcome, radius: number, retry: boolean, noReport: string | null = null): CheckNews {
  const canReport = noReport === null;
  const withLine = (line: string) => [noReport ? `${line} ${noReport}` : line];
  if (outcome.state === 'loading') {
    return retry ? { focus: 'checking', speech: [] } : { focus: null, speech: [duplicateCheckStartText(radius)] };
  }
  if (outcome.state === 'ready') {
    if (retry) {
      return { focus: 'duplicate', speech: noReport ? [noReport] : outcome.count > 0 ? [duplicateChoiceText()] : [] };
    }
    return { focus: null, speech: withLine(duplicateCheckText(outcome.count, outcome.capped, radius, canReport, outcome.note)) };
  }
  if (outcome.state === 'none') {
    return retry ? { focus: 'noCheck', speech: noReport ? [noReport] : [] } : { focus: null, speech: withLine(outcome.line) };
  }
  if (outcome.incomplete) {
    return { focus: retry ? 'noCheck' : null, speech: [duplicateCheckIncompleteText(noReport)] };
  }
  return { focus: retry ? 'retry' : null, speech: [duplicateCheckFailedText(noReport)] };
}

export function duplicateRowLabel(count: number, capped: boolean | undefined, radius: number, detail: string | null, note: string | null = null) {
  const text = openReportsText(count, capped, radius);
  const row = detail ? `${text} ${detail}` : text;
  return saidText(note ? `${row}. ${note}` : row);
}

export function pipelineStepLabel(step: { label: string; state: string; ms?: number | null; note?: string }) {
  const parts = [step.label, step.state];
  if (step.note != null) {
    if (step.note) {
      parts.push(step.note);
    }
  } else if (step.ms != null && step.state !== 'running') {
    parts.push(`${(step.ms / 1000).toFixed(1)} seconds`);
  }
  return saidText(parts.join(', '));
}

export function duplicateCheckStartText(radius: number) {
  return `Checking open city reports within ${radius} m.`;
}

export function noteLimitText(limit: number) {
  return `Note is at the ${limit} character limit.`;
}

export function noteFullText(limit: number) {
  return `Note is full at ${limit} characters. Delete some text to type more.`;
}

export function duplicateCheckFailedText(noReport: string | null = null) {
  return `Duplicate check failed. ${noReport ?? 'Retry the check, or tick the box to file without it.'}`;
}

export function duplicateCheckIncompleteText(noReport: string | null = null) {
  return `Duplicate check incomplete. ${noReport ?? 'Tick the box to file without it.'}`;
}

export function missingRecordsText(year: number) {
  return `Fixline doesn't have the city's ${year} records yet, so it can't tell if there are open reports nearby. Neighbors may already have reported this.`;
}

export function addressSearchText(query: string) {
  return `Looking up ${query}.`;
}

export function matchesText(count: number) {
  if (count === 0) {
    return 'No match found. In San Francisco, you can use the address as typed.';
  }
  return count === 1 ? '1 match found.' : `${count} matches found.`;
}

export function addressFoundLabel(address: string | null, city: string) {
  return `${[address, city].filter(Boolean).join(', ')}. Use this address`;
}

export function addressNotFoundLabel(query: string) {
  return `${query}, not found, use as typed`;
}

export function textOnlyAskText() {
  return "Fixline couldn't find this address on the map. It can still use it as typed, but only in San Francisco. Is this address in San Francisco?";
}

function fileYourselfText(place: string, channel: string) {
  return channel === place ? `report the problem to ${place} directly` : `file them with ${channel}`;
}

export function writerOffText(place: string, channel: string) {
  return `Fixline can't write reports for ${place} yet. Copy the details and ${fileYourselfText(place, channel)}.`;
}

export function writerOffHereText() {
  return "Fixline can't write reports for this spot yet. Copy the details and report the problem to your city or county.";
}

export function retryOrCopyText(place: string, channel: string) {
  return `Retry the check above, or copy the details and ${fileYourselfText(place, channel)}.`;
}

export function findingPlaceText() {
  return 'Finding the city or county…';
}

export function placeLostName() {
  return 'City or county not found';
}

export function placeLostTitle() {
  return "Couldn't find the city or county";
}

export function placeLostBody(reason: string | null) {
  return `Fixline couldn't work out where to report this${reason ? ` (${reason})` : ''}.`;
}

export function placeLostText() {
  return 'Try again above, or copy the details and report the problem to your city or county.';
}

export function placeLostSpeech() {
  return `${placeLostTitle()}. Try again.`;
}

export function placeNews(state: 'finding' | 'lost', retry: boolean): CheckNews {
  if (state === 'finding') {
    return { focus: retry ? 'route' : null, speech: [] };
  }
  return { focus: retry ? 'retry' : null, speech: [placeLostSpeech()] };
}

export function noLinkText(place: string) {
  return `Fixline doesn't have a reporting link for ${place}. Look for 311 or public works on its website.`;
}

export function linkText(place: string) {
  return `Fixline doesn't know ${place}'s own category names. Pick the closest one when you file.`;
}

export function reportPageText(place: string, named: boolean) {
  const then = named ? `report the problem on ${place}'s page` : `check that ${place}'s page takes this kind of problem`;
  return `Fixline can't write reports for ${place} yet. Copy the details, then ${then}.`;
}

export function countyText() {
  return "This spot isn't inside a city, so it goes to the county.";
}

export function nearBoundaryText(place: string) {
  return `This spot is close to a boundary. Check that ${place} is right before you file.`;
}

export function outsideCaliforniaText() {
  return 'Fixline only knows where to report problems in California.';
}

export function textOnlyRefusedText() {
  return 'Outside San Francisco, Fixline needs an address it can find. Check the spelling, or add the city.';
}

function reportNoun(count: number, demo: boolean) {
  return `${demo ? 'demo ' : ''}${count === 1 ? 'report' : 'reports'}`;
}

export function listCountText(count: number | null, demo: boolean) {
  if (count === null) {
    return demo ? 'demo reports' : null;
  }
  return `${count} ${reportNoun(count, demo)}`;
}

export function cardCountText(count: number | null, radius: number, unit: 'm' | 'meters', demo: boolean) {
  return count === null || count === 1 ? listCountText(count, demo) : `${listCountText(count, demo)} within ${unit === 'm' ? shownMeters(radius) : `${radius} ${unit}`}`;
}

export function demoCardText(several: boolean) {
  return several
    ? 'These are demos. Fixline made them up to show how the map works.'
    : 'This is a demo. Fixline made it up to show how the map works.';
}

export function demoKeyText() {
  return 'Demo reports are made up to show how the map works.';
}

export function pinLabel(name: string, count: number | null, place: string | null, tail: string | null, selected: boolean, demo = false) {
  const parts = [name];
  const reports = listCountText(count, demo);
  if (reports) {
    parts.push(reports);
  }
  if (place) {
    parts.push(`near ${place}`);
  }
  if (tail) {
    parts.push(tail);
  }
  if (selected) {
    parts.push('selected');
  }
  return parts.join(', ');
}

export function zoomedText(places: number) {
  return `Zoomed in on ${places} ${places === 1 ? 'place' : 'places'}.`;
}

export const AT_LEAST = 'At least';

export const AT_LEAST_MID = 'at least';

export const AT_LEAST_MARK = '+';

export function floorCount(count: number, partial: boolean) {
  return partial ? `${count}${AT_LEAST_MARK}` : String(count);
}

function reportsText(count: number) {
  return `${count} ${count === 1 ? 'report' : 'reports'}`;
}

type Counted = { count: number | null; latest?: { demo?: unknown } };

export type ReportTally = { reports: number; partial: boolean; demos: number; demoPartial: boolean };

export function reportTally(places: readonly Counted[]): ReportTally {
  const tally = { reports: 0, partial: false, demos: 0, demoPartial: false };
  for (const place of places) {
    const count = place.count ?? 1;
    tally.reports += count;
    tally.partial ||= place.count === null;
    if (place.latest?.demo === true) {
      tally.demos += count;
      tally.demoPartial ||= place.count === null;
    }
  }
  return tally;
}

export function totalsNoun(tally: ReportTally) {
  return reportNoun(tally.reports, tally.demos > 0 && tally.demos === tally.reports);
}

export function demoShareText(tally: ReportTally) {
  return tally.demos > 0 && tally.demos < tally.reports ? `${tally.demoPartial ? `${AT_LEAST_MID} ` : ''}${tally.demos} of them demo` : null;
}

function totalsLead(tally: ReportTally) {
  const lead = `${tally.reports} ${totalsNoun(tally)}`;
  return tally.partial ? `${AT_LEAST} ${lead}` : lead;
}

function withShare(text: string, tally: ReportTally) {
  const share = demoShareText(tally);
  return share ? `${text}, ${share}` : text;
}

export function areaLabel(reports: number, places: number, partial = false, demos = 0, demoPartial = false) {
  const tally = { reports, partial, demos, demoPartial };
  return `${withShare(`${totalsLead(tally)} in ${places} ${places === 1 ? 'place' : 'places'} nearby`, tally)}. Zoom in`;
}

export function legendLabel(name: string, count: number, partial = false) {
  return `${name}, ${partial ? `${AT_LEAST_MID} ` : ''}${reportsText(count)}`;
}

type Recent = { count: number | null; last_reported_at?: number; last_day?: string };

function recency(place: Recent) {
  const day = place.last_day && /^\d{4}-\d{2}-\d{2}$/.test(place.last_day) ? Date.parse(place.last_day) : 0;
  return place.last_reported_at ?? day;
}

export function sortPlaces<T extends Recent>(places: readonly T[]): T[] {
  return [...places].sort((a, b) => (b.count ?? 1) - (a.count ?? 1) || recency(b) - recency(a));
}

export function modeText(list: boolean) {
  return list ? 'Showing places as a list.' : 'Showing the map.';
}

export function mapLoadedText(places: readonly Counted[]) {
  const tally = reportTally(places);
  if (tally.reports === 0) {
    return 'Live map loaded. No reports yet.';
  }
  return `Live map loaded. ${withShare(`${totalsLead(tally)} at ${places.length} ${places.length === 1 ? 'place' : 'places'}`, tally)}.`;
}

export function mapOfflineTitle() {
  return "Can't reach the live map";
}

export function mapOfflineMessage() {
  return "The map loads by itself once it can connect. If you're offline, check your internet connection.";
}

export function mapOfflineText() {
  return `${mapOfflineTitle()}. ${mapOfflineMessage()}`;
}

export function mapStaleTitle() {
  return "The live map isn't updating";
}

export function mapStaleMessage() {
  return 'Places shown may be out of date. They update by themselves once Fixline can connect.';
}

export function mapStaleText() {
  return `${mapStaleTitle()}. ${mapStaleMessage()}`;
}

export function mapFreshText() {
  return 'The live map is updating again.';
}

export function mapStillOfflineText() {
  return "Still can't reach the live map. Fixline tries again by itself once it can connect.";
}

export function mapFailedTitle() {
  return "The live map couldn't load";
}

export function mapFailedMessage() {
  return 'Something went wrong while loading it. Try again in a moment.';
}

export function mapFailedText() {
  return `${mapFailedTitle()}. ${mapFailedMessage()}`;
}

export function placeGoneText() {
  return 'That place is no longer on the map, so its card closed.';
}

export function optionLabel(option: { label: string; source: string; confidence: string }) {
  return [option.label, option.source, option.confidence].filter((part) => part !== '').join(', ');
}

export function aboutStepLabel(step: number, text: string) {
  return `${step}. ${saidText(text)}`;
}

export function inScreenOrder(...parts: Array<string | undefined>) {
  return parts.flatMap((part) => (part ? [part.replace(/\.$/, '')] : [])).join(', ');
}

export function addressLimitText(limit: number) {
  return `Address is at the ${limit} character limit.`;
}

export function addressFullText(limit: number) {
  return `Address is full at ${limit} characters. Delete some text to type more.`;
}
