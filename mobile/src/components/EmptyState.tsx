import { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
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
    <ScrollView style={styles.fill} contentContainerStyle={styles.container} alwaysBounceVertical={false}>
      <Icon name={icon} size={40} color={colors.faint} />
      <Text accessibilityRole="header" style={[type.heading, styles.center]}>{title}</Text>
      <Text style={[type.bodyMuted, styles.center]}>{message}</Text>
      {children}
    </ScrollView>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  container: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  center: { textAlign: 'center' },
}),
);
