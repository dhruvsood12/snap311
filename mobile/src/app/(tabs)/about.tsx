import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { aboutStepLabel, inScreenOrder } from '../../a11yText';
import { ACCURACY, type Accuracy, count, percent } from '../../accuracy';
import { CATEGORY_COUNT } from '../../categories';
import { BRAND, GroupedList, SectionHead, StatRow, TextLink } from '../../components/ui';
import { coverageRows } from '../../coverage';
import { PIN_MARKS } from '../../mapPlace';
import { PLACE_CITIES } from '../../place';
import { PRIVACY, TERMS } from '../../policyText';
import { figures, hairline, space, themed, useTheme } from '../../theme';
import { dashMark, stackedButton } from '../../textScale';

const NAME = BRAND.name;

const PIN_GROUPS = `${PIN_MARKS.slice(0, -1).map((mark) => mark.name).join(', ')}, and ${PIN_MARKS[PIN_MARKS.length - 1].name}`;

const HEADLINE = 'Its top guess matches the category the 311 report was filed under.';

const MARKER = 32;

const DOES = [
  `Reads your photo and names the problem, one of ${CATEGORY_COUNT} categories, with a confidence score. When it isn't sure, it says so and shows its best guesses.`,
  "Names the agency that usually handles that kind of problem in San Francisco, from the city's own 311 history. In Los Angeles and San Diego, it names the category to pick in the city's own 311 service. Elsewhere in California, it names the city or county.",
  "Where the city's data allows, checks for open city reports of the same kind within 75\u00A0m, and how long similar problems usually take to fix.",
  "Where Fixline can, Claude writes the report in your language, with an English copy for the city, and flags anything dangerous. Where it can't yet, it says so.",
  `Adds it to the live map if you choose. Pins are colored by kind of work, ${PIN_MARKS.length} groups, each with its own symbol: ${PIN_GROUPS}.`,
];

const DOES_NOT = [
  "It never files for you. Copy the report or the details into your city's 311 service, such as SF311, MyLA311 or Get It Done.",
  'It is not a City service. Agencies decide what gets fixed and when.',
  'It is not for emergencies. Call 911 if someone is in danger.',
  'Routing can be wrong. Every result lists the signals behind it.',
  "It doesn't tell state highways and freeways apart from local streets. Caltrans usually looks after those.",
  "It doesn't save your photo. To suggest the problem and write the report, Fixline sends your photo, location, address and any note to its server and to Claude, Anthropic's AI. Your phone's map service, Apple or Google, finds the address. Fixline's server then checks the city's open data for similar reports nearby: DataSF in San Francisco and MyLA311 in Los Angeles. In San Diego it searches its own daily copy of the city's Get It Done data, so no location goes to the city for that check. Elsewhere in California, no city is asked. The live map never stores the photo. It keeps the category, agency and location, rounded to about 100 meters, and how the location was found: the photo, your phone or an address you typed. It also keeps the report's language, how the decision was made, how many open city reports were nearby, when it was added, how many times people said they saw it too and, if one was found, the name of the area near the location. Fixline doesn't send the address or the report's text to the live map. Reports on the map are hidden after 90 days and deleted within about a day after that. The demo reports, which Fixline made up, stay.",
];

function Row({ marker, text, muted, first }: { marker: string | null; text: string; muted?: boolean; first?: boolean }) {
  const styles = useStyles();
  const { type } = useTheme();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.row} accessible accessibilityLabel={marker ? aboutStepLabel(Number(marker), text) : text}>
      {first ? null : <View style={styles.separator} />}
      {marker ? <Text style={styles.number}>{marker}</Text> : <View style={[styles.dash, dashMark(type.subhead.lineHeight, fontScale, MARKER)]} />}
      <Text style={[styles.rowText, muted && styles.mutedText]}>{text}</Text>
    </View>
  );
}

function Note({ text, first }: { text: string; first?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.row} accessible accessibilityLabel={text}>
      {first ? null : <View style={styles.separator} />}
      <Text style={[styles.rowText, styles.mutedText]}>{text}</Text>
    </View>
  );
}

function Measured({ accuracy }: { accuracy: Accuracy }) {
  const styles = useStyles();
  const { type } = useTheme();
  const { fontScale } = useWindowDimensions();
  const stacked = stackedButton(fontScale);
  const [low, high] = accuracy.top1_ci95;
  const perClass =
    accuracy.per_class_min === accuracy.per_class_max
      ? count(accuracy.per_class_min)
      : `${count(accuracy.per_class_min)} to ${count(accuracy.per_class_max)}`;
  const interval = `95% interval ${percent(low)} to ${percent(high)}`;
  return (
    <GroupedList>
      <View style={[styles.headline, stacked && styles.headlineStacked]} accessible accessibilityLabel={inScreenOrder(percent(accuracy.top1), HEADLINE, interval)}>
        <Text style={type.count}>{percent(accuracy.top1)}</Text>
        <View style={stacked ? styles.headlineTextStacked : styles.headlineText}>
          <Text style={styles.rowText}>{HEADLINE}</Text>
          <Text style={[styles.rowText, styles.mutedText]}>{interval}</Text>
        </View>
      </View>
      <StatRow value={percent(accuracy.top3)} label="The filed category is among its top 3 guesses." />
      <StatRow value={percent(accuracy.prior_weighted_top1)} label="Top guess, weighted to the mix of problems San Francisco residents actually report." />
      <StatRow value={percent(accuracy.coverage)} label="Photos it answers on its own." />
      <StatRow value={percent(accuracy.selective_accuracy)} label="Matches the filed category when it answers on its own." />
      <Note
        text={`Measured once on ${count(accuracy.n_test)} San Francisco 311 photos kept out of training and tuning, ${perClass} of each category. Filed categories are sometimes wrong, so these compare it with what was filed, not with a perfect answer. Read from ${accuracy.source} (${accuracy.model_version}, ${accuracy.run_on}). Accuracy hasn't been measured outside San Francisco.`}
      />
    </GroupedList>
  );
}

export default function AboutScreen() {
  const styles = useStyles();
  const { type } = useTheme();
  const opening = useRef(false);
  const rows = coverageRows(PLACE_CITIES.map((city) => city.id));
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

  function openPolicy(path: '/privacy' | '/terms') {
    if (opening.current) {
      return;
    }
    opening.current = true;
    router.push(path);
  }

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <Text style={type.largeTitle} accessibilityRole="header">
            About
          </Text>
          <Text style={type.bodyLarge}>Photograph a street problem. {NAME} works out where to report it.</Text>
          <TextLink label={`How ${NAME} works`} onPress={openWelcome} />
        </View>

        <View style={styles.group}>
          <SectionHead left="Where it works" />
          <GroupedList>
            {rows.map((text, index) => (
              <Note key={text} first={index === 0} text={text} />
            ))}
          </GroupedList>
        </View>

        <View style={styles.group}>
          <SectionHead left="What it does" />
          <GroupedList>
            {DOES.map((text, index) => (
              <Row key={text} first={index === 0} marker={String(index + 1).padStart(2, '0')} text={text} />
            ))}
          </GroupedList>
        </View>

        <View style={styles.group}>
          <SectionHead left="What it does not do" />
          <GroupedList>
            {DOES_NOT.map((text, index) => (
              <Row key={text} first={index === 0} marker={null} text={text} muted />
            ))}
          </GroupedList>
        </View>

        <View style={styles.group}>
          <SectionHead left="How accurate is it?" right={ACCURACY ? 'Sealed test, one run' : undefined} />
          {ACCURACY ? (
            <Measured accuracy={ACCURACY} />
          ) : (
            <GroupedList>
              <Note
                first
                text="Results from a sealed test set will appear here. Every number is read from a committed results file, never typed in."
              />
            </GroupedList>
          )}
        </View>

        <View style={styles.policies}>
          <TextLink label={PRIVACY.title} accessibilityLabel={PRIVACY.title} onPress={() => openPolicy('/privacy')} />
          <TextLink label={TERMS.title} accessibilityLabel={TERMS.title} onPress={() => openPolicy('/terms')} />
        </View>

        <Text style={styles.footer}>
          Data: DataSF 311 Cases, MyLA311 Cases and San Diego's Get It Done requests. Grew out of Cal Hacks 13.0, Oct 2026. Not affiliated with any city or 311 service.
          {Constants.expoConfig?.version ? ` v${Constants.expoConfig.version}` : ''}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.grouped },
    content: { paddingTop: space.margin, paddingHorizontal: space.margin, paddingBottom: space.section, gap: space.section },
    intro: { gap: space.sm, paddingHorizontal: 4 },
    group: { gap: space.sm },
    row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space.md, paddingHorizontal: space.roomy },
    separator: { position: 'absolute', top: 0, left: space.roomy, right: 0, height: hairline, backgroundColor: colors.border },
    number: { ...type.subhead, minWidth: MARKER, paddingRight: 8, fontWeight: '600', color: colors.accentText, fontVariant: figures },
    dash: { backgroundColor: colors.textFaint },
    rowText: { ...type.subhead, flex: 1 },
    mutedText: { color: colors.textMuted },
    headline: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: space.margin, paddingHorizontal: space.roomy },
    headlineStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 },
    headlineText: { flex: 1, gap: 2 },
    headlineTextStacked: { alignSelf: 'stretch', gap: 2 },
    policies: { paddingHorizontal: 4 },
    footer: { ...type.small, color: colors.textMuted, paddingHorizontal: 4 },
  }),
);
