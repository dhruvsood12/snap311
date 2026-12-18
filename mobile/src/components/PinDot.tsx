import { StyleSheet, View } from 'react-native';
import type { PinMark } from '../mapPlace';
import { PIN_LETTER } from '../textScale';
import { themed, useTheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

const GLYPH_SHARE = 0.6;

export function PinDot({ mark, diameter }: { mark: PinMark; diameter: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.dot, { width: diameter, height: diameter, borderRadius: diameter / 2, backgroundColor: colors[mark.tone] }]}>
      {mark.glyph ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Icon name={mark.glyph} size={Math.round(diameter * GLYPH_SHARE)} color={colors.onGroup} />
        </View>
      ) : (
        <Text style={styles.pinLetter} accessibilityElementsHidden importantForAccessibility="no">
          {mark.letter}
        </Text>
      )}
    </View>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
    dot: { borderWidth: 2, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
    pinLetter: { fontWeight: '600', fontSize: PIN_LETTER, lineHeight: PIN_LETTER + 2, color: colors.onAuthority, textAlign: 'center', includeFontPadding: false },
  }),
);
