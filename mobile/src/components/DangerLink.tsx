import { Linking, StyleSheet } from 'react-native';
import { TextLink } from './ui';

export function DangerLink({ centered }: { centered?: boolean }) {
  return (
    <TextLink
      label="In danger? Call 911"
      accessibilityRole="link"
      onPress={() => Linking.openURL('tel:911').catch(() => {})}
      style={centered ? styles.centered : undefined}
    />
  );
}

const styles = StyleSheet.create({ centered: { textAlign: 'center' } });
