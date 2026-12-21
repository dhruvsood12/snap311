import type { WorkGroup } from './api/types';
import type { IconName } from './components/Icon';
import type { Colors } from './tokens';

export type GroupTone = keyof Colors & `group${string}`;

export type GroupMark = { glyph: IconName; tone: GroupTone };

export const GROUP_MARKS: Record<WorkGroup, GroupMark> = {
  streets: { glyph: 'groupStreets', tone: 'groupStreets' },
  traffic: { glyph: 'groupTraffic', tone: 'groupTraffic' },
  water_sewer: { glyph: 'groupWater', tone: 'groupWater' },
  cleanliness: { glyph: 'groupCleanliness', tone: 'groupCleanliness' },
  other: { glyph: 'groupOther', tone: 'groupOther' },
};
