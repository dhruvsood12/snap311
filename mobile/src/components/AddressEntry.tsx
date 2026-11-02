import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { GeoFix, geocodeAddress } from '../location';
import { colors, fonts, type } from '../theme';
import { Label, TextLink } from './ui';

type Props = {
  initial: string;
  onResolved: (fix: GeoFix) => void;
  onUseText: (address: string) => void;
  onUseLocation: () => void;
  onCancel?: () => void;
};

type Search = { kind: 'idle' } | { kind: 'searching' } | { kind: 'found'; fix: GeoFix } | { kind: 'not_found' };

const SEARCH_DELAY_MS = 700;
const MIN_CHARS = 4;

export function AddressEntry({ initial, onResolved, onUseText, onUseLocation, onCancel }: Props) {
  const [text, setText] = useState(initial);
  const [focused, setFocused] = useState(false);
  const [search, setSearch] = useState<Search>({ kind: 'idle' });
  const request = useRef(0);
  const address = text.trim();

  async function find(query: string) {
    const id = ++request.current;
    setSearch({ kind: 'searching' });
    const fix = await geocodeAddress(query);
    if (id === request.current) {
      setSearch(fix ? { kind: 'found', fix } : { kind: 'not_found' });
    }
  }

  useEffect(() => {
    if (address.length < MIN_CHARS || address === initial.trim()) {
      request.current += 1;
      setSearch({ kind: 'idle' });
      return;
    }
    const timer = setTimeout(() => find(address), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [address]);

  return (
    <View style={styles.box}>
      <Label>Street address</Label>
      <View>
        <TextInput
          style={[styles.input, focused && styles.inputFocused]}
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="e.g. 3601 Lyon St"
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => address && find(address)}
          accessibilityLabel="Street address"
        />
        {search.kind !== 'idle' ? (
          <View style={styles.results}>
            {search.kind === 'searching' ? (
              <View style={[styles.result, styles.resultRow]}>
                <ActivityIndicator size="small" color={colors.muted} />
                <Text style={type.bodyMuted}>Looking up {address}…</Text>
              </View>
            ) : null}
            {search.kind === 'found' ? (
              <Pressable
                style={({ pressed }) => [styles.result, styles.resultTop, pressed && styles.resultPressed]}
                onPress={() => onResolved(search.fix)}
                accessibilityRole="button"
                accessibilityLabel={`Use ${search.fix.address}, San Francisco`}
              >
                <Text style={type.body}>
                  <Text style={styles.strong}>{search.fix.address}</Text>
                  <Text style={styles.muted}> · San Francisco</Text>
                </Text>
              </Pressable>
            ) : null}
            {search.kind === 'not_found' ? (
              <Pressable
                style={({ pressed }) => [styles.result, pressed && styles.resultPressed]}
                onPress={() => onUseText(address)}
                accessibilityRole="button"
                accessibilityLabel={`Not found on the map. Send ${address} as text`}
              >
                <Text style={type.body}>
                  <Text style={styles.strong}>{address}</Text>
                  <Text style={styles.muted}> · not found in SF, send as text</Text>
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={styles.links}>
        <TextLink label="Use my location instead" onPress={onUseLocation} />
        {onCancel ? <TextLink label="Cancel" onPress={onCancel} style={styles.cancel} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 6 },
  input: {
    height: 44,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    fontFamily: fonts.body,
    fontSize: 15,
    color: colors.text,
  },
  inputFocused: { borderColor: colors.accent },
  results: { borderWidth: 1, borderTopWidth: 0, borderColor: colors.border },
  result: { paddingVertical: 10, paddingHorizontal: 11 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  resultTop: { backgroundColor: colors.fill },
  resultPressed: { backgroundColor: colors.border },
  strong: { fontFamily: fonts.bodyMedium, color: colors.text },
  muted: { color: colors.muted },
  links: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 },
  cancel: { color: colors.muted },
});
