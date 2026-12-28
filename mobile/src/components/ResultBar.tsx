import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { textScale } from '../textScale';
import { control, space, themed, useTheme } from '../theme';
import { DangerLink } from './DangerLink';
import { Icon } from './Icon';
import { CHROME_FONT_SCALE, Text } from './Text';

const TITLE = 'Result';
const ROOM_FOR_TITLE = 300;
const ARROW = 36;
const BACK_SLOP = { top: 12, left: 12, right: 12, bottom: 0 };
const AREA = Platform.select({ ios: { link: 44, lower: 8, row: 0 }, default: { link: 48, lower: 0, row: 8 } });

export function ResultBar({ onBack }: { onBack: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const titled = width >= ROOM_FOR_TITLE * textScale(fontScale, CHROME_FONT_SCALE);
  return (
    <View style={styles.bar}>
      <Pressable onPress={onBack} hitSlop={BACK_SLOP} accessibilityRole="button" accessibilityLabel={`Back. ${TITLE}`} style={styles.back}>
        <View style={styles.arrow}>
          <Icon name="back" size={22} color={colors.accentText} strokeWidth={2.4} />
        </View>
        {titled ? (
          <Text style={styles.title} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
            {TITLE}
          </Text>
        ) : null}
      </Pressable>
      <View style={styles.danger}>
        <DangerLink minHeight={AREA.link} />
      </View>
    </View>
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      columnGap: space.section,
      rowGap: AREA.row,
      paddingVertical: space.xs,
      paddingLeft: space.md,
      paddingRight: space.margin,
    },
    back: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      minHeight: control.target,
      minWidth: control.target,
      paddingTop: 2 * AREA.lower + AREA.link - control.target,
    },
    arrow: { width: ARROW, height: ARROW, borderRadius: ARROW / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised },
    title: { ...type.headline, marginVertical: -4 },
    danger: { marginLeft: 'auto', paddingTop: AREA.lower },
  }),
);
