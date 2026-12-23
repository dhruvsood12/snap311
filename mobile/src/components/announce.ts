import { AccessibilityInfo } from 'react-native';

export const WAIT_SPEECH_MS = 2000;

export function announce(message: string) {
  if (typeof AccessibilityInfo.announceForAccessibilityWithOptions === 'function') {
    AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  } else {
    AccessibilityInfo.announceForAccessibility(message);
  }
}
