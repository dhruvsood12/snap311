import type { CityId } from './place';

const FIRST_CLASS: readonly { id: CityId; name: string; does: string }[] = [
  { id: 'sf', name: 'San Francisco', does: 'Fixline suggests the problem, checks for open city reports nearby, writes the report and links to SF311.' },
  { id: 'la', name: 'Los Angeles', does: 'Fixline suggests the problem, checks for open city reports nearby for most problems and links to MyLA311.' },
  { id: 'sd', name: 'San Diego', does: 'Fixline suggests the problem, checks for open city reports nearby for most problems and links to Get It Done.' },
];

const MEASURED_ID: CityId = 'sf';

export function coverageRows(liveIds: readonly CityId[]) {
  return FIRST_CLASS.map((city) => {
    const status = liveIds.includes(city.id) ? city.does : 'not available in this version.';
    const accuracy =
      city.id === MEASURED_ID ? 'Photo accuracy is measured in this city.' : 'Photo accuracy is not measured in this city.';
    return `${city.name}: ${status} ${accuracy}`;
  });
}
