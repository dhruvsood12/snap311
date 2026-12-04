import { AccessibilityInfo } from 'react-native';

export function announce(message: string) {
  if (typeof AccessibilityInfo.announceForAccessibilityWithOptions === 'function') {
    AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  } else {
    AccessibilityInfo.announceForAccessibility(message);
  }
}

export function announceUrgent(message: string) {
  AccessibilityInfo.announceForAccessibility(message);
}
