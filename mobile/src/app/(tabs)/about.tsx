import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { aboutStatLabel, aboutStepLabel } from '../../a11yText';
import { ACCURACY, type Accuracy, count, percent } from '../../accuracy';
import { AUTHORITY_COUNT, CATEGORY_COUNT } from '../../categories';
import { BRAND, Label, SectionHead, Square, TextLink } from '../../components/ui';
import { figures, hairline, themed, useTheme } from '../../theme';

const NAME = BRAND.name;

const HEADLINE = 'Its top guess matches the category the 311 report was filed under.';

const DOES = [
  `Reads your photo and names the problem, one of ${CATEGORY_COUNT} categories, with a confidence score. When it isn't sure, it says so and shows its best guesses.`,
  "Names the agency that usually handles that kind of problem, from San Francisco's own 311 history.",
  'Checks for open city reports of the same kind within 75 m, and how long similar problems usually take to fix.',
  'Claude writes the report in your language, with an English copy for the city, and flags anything dangerous.',
  `Adds it to the live map if you choose. Pins are colored by agency, ${AUTHORITY_COUNT} groups.`,
];

const DOES_NOT = [
  'It never files for you. Copy the report into sf311.org or the SF311 app.',
  'It is not a City service. Agencies decide what gets fixed and when.',
  'It is not for emergencies. Call 911 if someone is in danger.',
  'Routing can be wrong. Every result lists the signals behind it.',
  "It doesn't save your photo. To suggest the problem and write the report, Fixline sends your photo, location and any note to its server and to Claude, Anthropic's AI. Your phone's map service, Apple or Google, finds the address, and Fixline's server asks DataSF, the city's open data, for similar reports nearby. The live map never stores the photo. It keeps the category, agency, location, the report's language, an English title and how the decision was made.",
];

function Row({ marker, text, muted }: { marker: string | null; text: string; muted?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.row} accessible accessibilityLabel={marker ? aboutStepLabel(Number(marker), text) : text}>
      {marker ? <Text style={styles.number}>{marker}</Text> : <View style={styles.dash} />}
      <Text style={[styles.rowText, muted && styles.mutedText]}>{text}</Text>
    </View>
  );
}

function Stat({ value, text }: { value: string; text: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row} accessible accessibilityLabel={aboutStatLabel(value, text)}>
      <Text style={styles.stat}>{value}</Text>
      <Text style={styles.rowText}>{text}</Text>
    </View>
  );
}

function Measured({ accuracy }: { accuracy: Accuracy }) {
  const styles = useStyles();
  const { type } = useTheme();
  const [low, high] = accuracy.top1_ci95;
  const perClass =
    accuracy.per_class_min === accuracy.per_class_max
      ? count(accuracy.per_class_min)
      : `${count(accuracy.per_class_min)} to ${count(accuracy.per_class_max)}`;
  return (
    <View>
      <View
        style={[styles.headline, styles.rule]}
        accessible
        accessibilityLabel={aboutStatLabel(percent(accuracy.top1), `${HEADLINE} 95% interval ${percent(low)} to ${percent(high)}`)}
      >
        <Text style={type.display}>{percent(accuracy.top1)}</Text>
        <View style={styles.headlineText}>
          <Text style={styles.rowText}>{HEADLINE}</Text>
          <Text style={[styles.rowText, styles.mutedText]}>
            95% interval {percent(low)} to {percent(high)}
          </Text>
        </View>
      </View>
      <Stat value={percent(accuracy.top3)} text="The filed category is among its top 3 guesses." />
      <Stat
        value={percent(accuracy.prior_weighted_top1)}
        text="Top guess, weighted to the mix of problems San Francisco residents actually report."
      />
      <Stat
        value={percent(accuracy.coverage)}
        text="Photos it answers on its own. For the rest it shows its best guesses and you choose."
      />
      <Stat value={percent(accuracy.selective_accuracy)} text="Matches the filed category when it answers on its own." />
      <Text style={[styles.rowText, styles.mutedText, styles.rule]}>
        Measured once on {count(accuracy.n_test)} San Francisco 311 photos kept out of training and tuning, {perClass} of
        each category. Filed categories are sometimes wrong, so these compare it with what was filed, not with a perfect
        answer. Read from {accuracy.source} ({accuracy.model_version}, {accuracy.run_on}).
      </Text>
    </View>
  );
}

export default function AboutScreen() {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const opening = useRef(false);
  useFocusEffect(
    useCallback(() => {
      opening.current = false;
    }, []),
  );

  function openWelcome() {
    if (opening.current) {
      return;
    }
    opening.current = true;
    router.push({ pathname: '/welcome', params: { from: 'about' } });
  }

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <View style={styles.kicker}>
            <Square />
            <Label color={colors.muted}>About</Label>
          </View>
          <Text style={type.heading} accessibilityRole="header">
            Photograph a street problem. {NAME} works out who usually handles it.
          </Text>
          <TextLink label={`How ${NAME} works`} onPress={openWelcome} />
        </View>

        <View>
          <SectionHead left="What it does" />
          {DOES.map((text, index) => (
            <Row key={text} marker={String(index + 1).padStart(2, '0')} text={text} />
          ))}
        </View>

        <View>
          <SectionHead left="What it does not do" />
          {DOES_NOT.map((text) => (
            <Row key={text} marker={null} text={text} muted />
          ))}
        </View>

        <View>
          <SectionHead left="How accurate is it?" right={ACCURACY ? 'Sealed test, one run' : undefined} />
          {ACCURACY ? (
            <Measured accuracy={ACCURACY} />
          ) : (
            <Text style={[styles.rowText, styles.mutedText, styles.rule]}>
              Results from a sealed test set will appear here. Every number is read from a committed results file, never
              typed in.
            </Text>
          )}
        </View>

        <Text style={styles.footer}>
          Data: DataSF 311 Cases. Grew out of Cal Hacks 13.0, Oct 2026. Not affiliated with the City of San Francisco.
          {Constants.expoConfig?.version ? ` v${Constants.expoConfig.version}` : ''}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: 16, paddingHorizontal: 20, paddingBottom: 14, gap: 18 },
  intro: { gap: 8 },
  kicker: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderTopWidth: hairline,
    borderTopColor: colors.rule,
  },
  number: { minWidth: 28, paddingRight: 8, fontWeight: '500', fontSize: 13, lineHeight: 18, color: colors.faint, fontVariant: figures },
  dash: { width: 10, height: 1, marginTop: 9, marginRight: 18, backgroundColor: colors.faint },
  rowText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.text },
  mutedText: { color: colors.muted },
  rule: { paddingTop: 6, borderTopWidth: hairline, borderTopColor: colors.rule },
  headline: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingBottom: 8 },
  headlineText: { flex: 1, gap: 2 },
  stat: { minWidth: 56, paddingRight: 8, fontWeight: '500', fontSize: 13, lineHeight: 18, color: colors.text, fontVariant: figures },
  footer: { ...type.small, color: colors.faint },
}),
);
