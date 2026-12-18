export const LIVE_CITY_IDS: readonly string[] = ['sf'];

const FIRST_CLASS: { id: string; name: string }[] = [
  { id: 'sf', name: 'San Francisco' },
  { id: 'la', name: 'Los Angeles' },
  { id: 'sd', name: 'San Diego' },
];

export type Coverage = { live: string[]; coming: string[]; unmeasured: string[]; measured: string };

function listed(names: string[]) {
  if (names.length < 3) {
    return names.join(' and ');
  }
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

export function coverageFor(liveIds: readonly string[] = LIVE_CITY_IDS): Coverage {
  const live = FIRST_CLASS.filter((city) => liveIds.includes(city.id));
  const coming = FIRST_CLASS.filter((city) => !liveIds.includes(city.id));
  return {
    live: live.map((city) => city.name),
    coming: coming.map((city) => city.name),
    unmeasured: live.filter((city) => city.id !== 'sf').map((city) => city.name),
    measured: 'San Francisco',
  };
}

export function coverageSummary(coverage: Coverage) {
  return `Available now: ${listed(coverage.live)}.`;
}

export function comingLine(coverage: Coverage) {
  if (coverage.coming.length === 0) {
    return null;
  }
  return `Coming, not available yet: ${listed(coverage.coming)}.`;
}

export function measuredLine(coverage: Coverage) {
  const base = `The photo model's accuracy is measured only in ${coverage.measured}.`;
  if (coverage.unmeasured.length === 0) {
    return base;
  }
  return `${base} ${coverage.unmeasured.map((name) => `${name}: not measured in this city.`).join(' ')}`;
}
