import type { CityId } from './place';

const FIRST_CLASS: readonly { id: CityId; name: string }[] = [
  { id: 'sf', name: 'San Francisco' },
  { id: 'la', name: 'Los Angeles' },
  { id: 'sd', name: 'San Diego' },
];

const MEASURED_ID: CityId = 'sf';

export function coverageRows(liveIds: readonly CityId[]) {
  return FIRST_CLASS.map((city) => {
    const live = liveIds.includes(city.id);
    const status = live ? 'available' : 'not available in this version';
    const accuracy =
      city.id === MEASURED_ID ? 'Photo accuracy is measured in this city.' : 'Photo accuracy is not measured in this city.';
    return `${city.name}: ${status}. ${accuracy}`;
  });
}
