import { cityList } from './place';

export type IdentifyGate = {
  hasPhoto: boolean;
  editing: boolean;
  locationKind: 'idle' | 'locating' | 'ready' | 'address' | 'denied' | 'failed' | 'outside';
};

export function identifyBlockedReason({ hasPhoto, editing, locationKind }: IdentifyGate): string | null {
  if (!hasPhoto) {
    return 'Take or choose a photo first.';
  }
  if (editing) {
    return 'Choose an address above or cancel the change first.';
  }
  if (locationKind === 'locating') {
    return 'Finding the location…';
  }
  if (locationKind === 'ready' || locationKind === 'address') {
    return null;
  }
  return locationKind === 'outside'
    ? `Needs a location in ${cityList('or')}. Enter an address above.`
    : 'Needs a location to route. Enter an address above.';
}
