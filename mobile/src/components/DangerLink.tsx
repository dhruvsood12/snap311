import { noLatePress } from '../latePress';
import { call911 } from '../lateWarning';
import { TextLink } from './ui';

export function DangerLink({ minHeight }: { minHeight?: number }) {
  return (
    <TextLink
      label="In danger? Call 911"
      accessibilityRole="link"
      {...noLatePress(call911)}
      minHeight={minHeight}
    />
  );
}
