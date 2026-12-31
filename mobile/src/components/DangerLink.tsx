import { Linking } from 'react-native';
import { noLatePress } from '../latePress';
import { TextLink } from './ui';

export function DangerLink({ minHeight }: { minHeight?: number }) {
  return (
    <TextLink
      label="In danger? Call 911"
      accessibilityRole="link"
      {...noLatePress(() => Linking.openURL('tel:911').catch(() => {}))}
      minHeight={minHeight}
    />
  );
}
