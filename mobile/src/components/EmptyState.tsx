import { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { themed, useTheme } from '../theme';
import { Icon, IconName } from './Icon';

type Props = {
  icon: IconName;
  title: string;
  message: string;
  children?: ReactNode;
};

export function EmptyState({ icon, title, message, children }: Props) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  return (
    <View style={styles.container}>
      <Icon name={icon} size={40} color={colors.faint} />
      <Text accessibilityRole="header" style={[type.heading, styles.center]}>{title}</Text>
      <Text style={[type.bodyMuted, styles.center]}>{message}</Text>
      {children}
    </View>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
    backgroundColor: colors.background,
  },
  center: { textAlign: 'center' },
}),
);
