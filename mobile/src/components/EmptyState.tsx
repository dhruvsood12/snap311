import { StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors, type } from '../theme';
import { Icon, IconName } from './Icon';

type Props = {
  icon: IconName;
  title: string;
  message: string;
};

export function EmptyState({ icon, title, message }: Props) {
  return (
    <View style={styles.container}>
      <Icon name={icon} size={40} color={colors.faint} />
      <Text accessibilityRole="header" style={[type.heading, styles.center]}>{title}</Text>
      <Text style={[type.bodyMuted, styles.center]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
    backgroundColor: colors.background,
  },
  center: { textAlign: 'center' },
});
