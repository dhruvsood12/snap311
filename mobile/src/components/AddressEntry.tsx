import { ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { addressFoundLabel, addressFullText, addressLimitText, addressNotFoundLabel, addressSearchText, matchesText, textOnlyAskText, textOnlyRefusedText } from '../a11yText';
import { MAP_TEXT_LIMIT } from '../mapText';
import { LIMIT_SETTLE_MS, keyRefused, type TextSelection } from '../typingLimit';
import { WAIT_SPEECH_MS, announce } from './announce';
import { Text, TextInput } from './Text';
import { GeoFix, geocodeAddress } from '../location';
import { addressCityOnlyText, addressOutsideText, addressUnplacedText, cityAt, endsWithPlace, onlyCityName, placeOnlyText, trailingCity } from '../place';
import { hairline, radius, themed, useTheme } from '../theme';
import { FOCUS_DELAY_MS, Label, SecondaryButton, TextLink, moveFocus } from './ui';

type Props = {
  initial: string;
  onResolved: (fix: GeoFix) => void;
  onUseText: (address: string) => void;
  locationLinks: { label: string; onPress: () => void }[];
  onCancel?: () => void;
  autoFocus?: boolean;
};

type Search =
  | { kind: 'idle' }
  | { kind: 'searching'; query: string }
  | { kind: 'found'; query: string; fixes: GeoFix[] }
  | { kind: 'not_found'; query: string }
  | { kind: 'outside'; query: string }
  | { kind: 'place_only'; query: string }
  | { kind: 'unplaced'; query: string };

const SEARCH_DELAY_MS = 700;
const MIN_CHARS = 4;
const ADDRESS_LIMIT = MAP_TEXT_LIMIT;
const SPEECH_AFTER_FOCUS_MS = 500;

function offersTyped(query: string) {
  const other = trailingCity(query);
  return !onlyCityName(query) && (!other || other.id === 'sf');
}

function notFoundText(query: string) {
  const city = onlyCityName(query);
  return city ? addressCityOnlyText(city) : offersTyped(query) ? matchesText(0) : addressUnplacedText(query);
}

export function AddressEntry({ initial, onResolved, onUseText, locationLinks, onCancel, autoFocus }: Props) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const [text, setText] = useState(initial);
  const [focused, setFocused] = useState(false);
  const [search, setSearch] = useState<Search>({ kind: 'idle' });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const length = useRef(initial.length);
  const selection = useRef<TextSelection>({ start: 0, end: 0 });
  const fullTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const question = useRef<ComponentRef<typeof Text>>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const address = text.trim();

  useEffect(() => () => clearTimeout(fullTimer.current), []);

  async function find(query: string) {
    const id = ++request.current;
    setSearch({ kind: 'searching', query });
    const found = await geocodeAddress(query);
    if (id === request.current) {
      setSearch(
        typeof found === 'string' ? { kind: found, query } : found.length > 0 ? { kind: 'found', query, fixes: found } : { kind: 'not_found', query },
      );
    }
  }

  useEffect(() => {
    request.current += 1;
    setSearch({ kind: 'idle' });
    if (address.length < MIN_CHARS || address === initial.trim()) {
      return;
    }
    const pending = setTimeout(() => find(address), SEARCH_DELAY_MS);
    timer.current = pending;
    return () => clearTimeout(pending);
  }, [address]);

  function changeText(next: string) {
    if (next.length >= ADDRESS_LIMIT && text.length < ADDRESS_LIMIT) {
      announce(addressLimitText(ADDRESS_LIMIT));
    }
    if (next.length < ADDRESS_LIMIT) {
      clearTimeout(fullTimer.current);
    }
    length.current = next.length;
    setText(next);
  }

  function keyOnAddress(key: string) {
    if (!keyRefused(key, length.current, ADDRESS_LIMIT, selection.current)) {
      return;
    }
    clearTimeout(fullTimer.current);
    fullTimer.current = setTimeout(() => announce(addressFullText(ADDRESS_LIMIT)), LIMIT_SETTLE_MS);
  }

  function searchNow() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (address) find(address);
  }

  function askToSend(query: string) {
    setRefused(null);
    setConfirming(query);
  }

  function confirmText(query: string) {
    setConfirming(null);
    onUseText(query);
  }

  function refuseText(query: string) {
    setConfirming(null);
    setRefused(query);
  }

  useEffect(() => {
    setConfirming(null);
  }, [text]);

  useEffect(() => {
    if (confirming === null) {
      return;
    }
    const timer = setTimeout(() => moveFocus(question.current), FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [confirming]);

  useEffect(() => {
    if (refused === null) {
      return;
    }
    let spoken: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      field.current?.focus();
      moveFocus(field.current);
      spoken = setTimeout(() => announce(textOnlyRefusedText()), SPEECH_AFTER_FOCUS_MS);
    }, FOCUS_DELAY_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(spoken);
    };
  }, [refused]);

  useEffect(() => {
    if (Platform.OS === 'ios' && search.kind === 'found') {
      announce(matchesText(search.fixes.length));
    } else if (Platform.OS === 'ios' && search.kind === 'not_found') {
      announce(notFoundText(search.query));
    } else if (Platform.OS === 'ios' && search.kind === 'outside') {
      announce(addressOutsideText(search.query));
    } else if (Platform.OS === 'ios' && search.kind === 'unplaced') {
      announce(addressUnplacedText(search.query));
    } else if (Platform.OS === 'ios' && search.kind === 'place_only') {
      announce(placeOnlyText());
    }
  }, [search]);

  useEffect(() => {
    if (search.kind !== 'searching') {
      return;
    }
    const wait = setTimeout(() => announce(addressSearchText(search.query)), WAIT_SPEECH_MS);
    return () => clearTimeout(wait);
  }, [search]);

  const current = search.kind !== 'idle' && search.query === address ? search : null;
  const quiet = current?.kind === 'searching' || (current?.kind === 'not_found' && (confirming === current.query || refused === current.query));
  const typedOnly = current?.kind === 'not_found' && offersTyped(current.query);

  return (
    <View style={styles.box}>
      <Label nativeID="address-label">Street address</Label>
      <View>
        <TextInput
          ref={field}
          style={[styles.input, focused && styles.inputFocused]}
          value={text}
          autoFocus={autoFocus}
          onChangeText={changeText}
          onKeyPress={(event) => keyOnAddress(event.nativeEvent.key)}
          onSelectionChange={(event) => {
            selection.current = event.nativeEvent.selection;
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="e.g. 3601 Lyon St"
          placeholderTextColor={colors.faint}
          selectionColor={colors.accentText}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={searchNow}
          maxLength={ADDRESS_LIMIT}
          accessibilityLabel="Street address"
          accessibilityLabelledBy="address-label"
          accessibilityHint={`Up to ${ADDRESS_LIMIT} characters.`}
        />
        {text.length >= ADDRESS_LIMIT ? <Text style={type.small}>{addressLimitText(ADDRESS_LIMIT)}</Text> : null}
        {current ? (
          <View style={styles.results} accessibilityLiveRegion={quiet ? 'none' : 'polite'}>
            {current.kind === 'searching' ? (
              <View style={[styles.result, styles.resultRow]}>
                <ActivityIndicator size="small" color={colors.muted} />
                <Text style={type.bodyMuted}>Looking up {current.query}…</Text>
              </View>
            ) : null}
            {current.kind === 'found'
              ? current.fixes.map((fix) => {
                  const found = cityAt(fix.lat, fix.lng)?.name ?? fix.city ?? '';
                  const city = endsWithPlace(fix.address ?? '', found) ? '' : found;
                  return (
                    <Pressable
                      key={`${fix.lat},${fix.lng}`}
                      style={({ pressed }) => [styles.result, styles.resultTop, pressed && styles.resultPressed]}
                      onPress={() => onResolved(fix)}
                      accessibilityRole="button"
                      accessibilityLabel={addressFoundLabel(fix.address, city)}
                    >
                      <Text style={type.body}>
                        <Text style={styles.strong}>{fix.address}</Text>
                        {city ? <Text style={styles.muted}>, {city}</Text> : null}
                      </Text>
                    </Pressable>
                  );
                })
              : null}
            {typedOnly && confirming !== current.query ? (
              <Pressable
                style={({ pressed }) => [styles.result, pressed && styles.resultPressed]}
                onPress={() => askToSend(current.query)}
                accessibilityRole="button"
                accessibilityLabel={addressNotFoundLabel(current.query)}
              >
                <Text style={type.body}>
                  <Text style={styles.strong}>{current.query}</Text>
                  <Text style={styles.muted}>, not found, use as typed</Text>
                </Text>
              </Pressable>
            ) : null}
            {typedOnly && confirming === current.query ? (
              <View style={styles.confirm}>
                <Text ref={question} style={type.body}>{textOnlyAskText()}</Text>
                <SecondaryButton label="Yes, it's in San Francisco" onPress={() => confirmText(current.query)} />
                <SecondaryButton label="No, change the address" onPress={() => refuseText(current.query)} />
              </View>
            ) : null}
            {current.kind === 'outside' ? (
              <Text style={[type.body, styles.result]}>{addressOutsideText(current.query)}</Text>
            ) : null}
            {current.kind === 'place_only' ? <Text style={[type.body, styles.result]}>{placeOnlyText()}</Text> : null}
            {current.kind === 'unplaced' || (current.kind === 'not_found' && !typedOnly) ? (
              <Text style={[type.body, styles.result]}>{current.kind === 'unplaced' ? addressUnplacedText(current.query) : notFoundText(current.query)}</Text>
            ) : null}
            {current.kind === 'not_found' && refused === current.query ? (
              <Text style={[type.small, styles.refused]}>{textOnlyRefusedText()}</Text>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={styles.links}>
        <View style={styles.linkStack}>
          {locationLinks.map((link) => (
            <TextLink key={link.label} label={link.label} onPress={link.onPress} />
          ))}
        </View>
        {onCancel ? <TextLink label="Cancel" onPress={onCancel} style={styles.cancel} /> : null}
      </View>
    </View>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  box: { gap: 6 },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.bg,
    fontSize: 15,
    color: colors.text,
  },
  inputFocused: { borderColor: colors.accentBorder },
  results: {
    marginTop: 4,
    borderRadius: radius.md,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  result: { minHeight: 48, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 12 },
  confirm: { gap: 8, paddingVertical: 10, paddingHorizontal: 12 },
  refused: { paddingBottom: 10, paddingHorizontal: 12 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  resultTop: { backgroundColor: colors.raised },
  resultPressed: { backgroundColor: colors.pressed },
  strong: { fontWeight: '500', color: colors.text },
  muted: { color: colors.muted },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', columnGap: 16, rowGap: 4, paddingTop: 4 },
  linkStack: { gap: 10, flexShrink: 1 },
  cancel: { color: colors.muted },
}),
);
