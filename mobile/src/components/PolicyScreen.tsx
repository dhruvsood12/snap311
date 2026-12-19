import { Stack, router } from 'expo-router';
import { Linking, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OPERATOR, type PolicyBlock, type PolicyDocument, PRIVACY } from '../policyText';
import { useReduceMotion } from '../reduceMotion';
import { dashMark } from '../textScale';
import { hairline, space, themed, useTheme } from '../theme';
import { Text } from './Text';
import { GroupedList, SectionHead, TextLink, TitleBar } from './ui';

const MARKER = 32;

type Row = { key: string; kind: 'paragraph' | 'bullet'; text: string } | { key: string; kind: 'link'; label: string; url: string };

function rowsOf(body: readonly PolicyBlock[]): Row[] {
  return body.flatMap((block, index): Row[] => {
    if (typeof block === 'string') {
      return [{ key: `p${index}`, kind: 'paragraph', text: block }];
    }
    if ('bullets' in block) {
      return block.bullets.map((text, item) => ({ key: `b${index}-${item}`, kind: 'bullet', text }));
    }
    return block.links.map((link, item) => ({ key: `l${index}-${item}`, kind: 'link', label: link.label, url: link.url }));
  });
}

export const EXTERNAL_HINT = 'Opens in your browser.';

export function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.navigate('/about');
  }
}

function PolicyRow({ row, first }: { row: Row; first: boolean }) {
  const styles = useStyles();
  const { type } = useTheme();
  const { fontScale } = useWindowDimensions();
  if (row.kind === 'link') {
    const label = `${row.label} privacy policy`;
    return (
      <View style={styles.row}>
        {first ? null : <View style={styles.separator} />}
        <TextLink
          label={label}
          accessibilityLabel={label}
          accessibilityHint={EXTERNAL_HINT}
          accessibilityRole="link"
          onPress={() => Linking.openURL(row.url)}
        />
      </View>
    );
  }
  return (
    <View style={styles.row} accessible accessibilityLabel={row.text}>
      {first ? null : <View style={styles.separator} />}
      {row.kind === 'bullet' ? <View style={[styles.dash, dashMark(type.subhead.lineHeight, fontScale, MARKER)]} /> : null}
      <Text style={styles.rowText}>{row.text}</Text>
    </View>
  );
}

export function PolicyScreen({ document }: { document: PolicyDocument }) {
  const styles = useStyles();
  const { type } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const privacy = document === PRIVACY;
  const other = privacy ? { label: 'Read the Terms of Use', path: '/terms' as const } : { label: 'Read the Privacy Policy', path: '/privacy' as const };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ animation: reduceMotion ? 'fade' : 'default' }} />
      <TitleBar title={document.short} onBack={goBack} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.section }]}>
        <View style={styles.intro}>
          <Text style={type.largeTitle} accessibilityRole="header">
            {document.title}
          </Text>
          <Text style={styles.byline}>{OPERATOR}</Text>
          <Text style={styles.muted}>{document.updated}</Text>
          {document.intro.map((text) => (
            <Text key={text} style={type.body}>
              {text}
            </Text>
          ))}
        </View>

        {document.sections.map((section) => (
          <View key={section.id} style={styles.group}>
            <SectionHead left={section.heading} />
            <GroupedList>
              {rowsOf(section.body).map((row, index) => (
                <PolicyRow key={row.key} row={row} first={index === 0} />
              ))}
            </GroupedList>
          </View>
        ))}

        <View style={styles.footer}>
          <TextLink label={other.label} onPress={() => router.replace(other.path)} />
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.grouped },
    content: { paddingTop: space.sm, paddingHorizontal: space.margin, gap: space.section },
    intro: { gap: space.sm, paddingHorizontal: 4 },
    byline: { ...type.subhead, fontWeight: '600' },
    muted: { ...type.small, color: colors.textMuted },
    group: { gap: space.sm },
    row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space.md, paddingHorizontal: space.roomy },
    separator: { position: 'absolute', top: 0, left: space.roomy, right: 0, height: hairline, backgroundColor: colors.border },
    dash: { backgroundColor: colors.textFaint },
    rowText: { ...type.subhead, flex: 1 },
    footer: { paddingHorizontal: 4 },
  }),
);
