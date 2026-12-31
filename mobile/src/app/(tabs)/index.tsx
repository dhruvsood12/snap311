import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { CHROME_FONT_SCALE, Text, TextInput } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NOTE_LIMIT } from '../../api/types';
import { locationFailedText, locationFoundText, noteFullText, noteLimitText, photoAddedText, shownMeters } from '../../a11yText';
import { AddressEntry } from '../../components/AddressEntry';
import { DangerLink } from '../../components/DangerLink';
import { announce } from '../../components/announce';
import { discardPhoto, photoFinished, recordPicked, releasePhoto, sweepPhotoCache } from '../../photo';
import { Icon } from '../../components/Icon';
import { BrandBar, FOCUS_DELAY_MS, GroupedList, Label, PrimaryButton, SecondaryButton, SectionHead, TextLink, moveFocus } from '../../components/ui';
import { IdentifyRequest, handOff } from '../../handoff';
import { LANGUAGES, deviceLanguage, languageName } from '../../languages';
import { GeoFix, SOURCE_LABEL, locateHere, photoLocation } from '../../location';
import { LIMIT_SETTLE_MS, TextSelection, keyRefused } from '../../typingLimit';
import { OUTSIDE_LABEL, elsewhereInCalifornia, elsewhereNote, noLocationNote, outsideNote, phoneForPhotoNote, placedNote, placeFix } from '../../place';
import { identifyBlockedReason } from '../../blockedReason';
import { compactHeader, rowMetrics } from '../../reportLayout';
import { hairline, radius, themed, useTheme } from '../../theme';

type LocationState =
  | { kind: 'idle' }
  | { kind: 'locating' }
  | { kind: 'denied'; chosenPhoto: boolean }
  | { kind: 'failed'; chosenPhoto: boolean }
  | { kind: 'ready'; fix: GeoFix; phoneForPhoto?: boolean }
  | { kind: 'outside'; fix: GeoFix; phoneForPhoto: boolean }
  | { kind: 'address'; address: string };

const CAMERA_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9 };
const LIBRARY_OPTIONS: ImagePicker.ImagePickerOptions = { ...CAMERA_OPTIONS, exif: true };
const SOURCE_TAG = { photo: 'EXIF', gps: 'Phone', typed: 'Address' };
const SPEECH_AFTER_FOCUS_MS = 500;

type FocusTarget = 'language' | 'location' | 'locating' | 'warning';

function coordinate(value: number) {
  return `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(4)}`;
}

function capitalized(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function photoTime(exif: Record<string, unknown> | null | undefined) {
  const stamp = exif?.DateTimeOriginal ?? exif?.DateTime;
  const match = typeof stamp === 'string' ? stamp.match(/\s(\d{2}):(\d{2})/) : null;
  return match ? `${match[1]}:${match[2]}` : null;
}

export default function CaptureScreen() {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [location, setLocation] = useState<LocationState>({ kind: 'idle' });
  const [language, setLanguage] = useState(deviceLanguage);
  const { fontScale } = useWindowDimensions();
  const scale = Math.round(fontScale * 100) / 100;
  const rowFit = rowMetrics(type.body.lineHeight, fontScale);
  const chipWidth = scale >= 1.75 ? styles.languageChipFull : null;
  const [note, setNote] = useState('');
  const noteLength = useRef(0);
  const noteSelection = useRef<TextSelection>({ start: 0, end: 0 });
  const noteFullTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(noteFullTimer.current), []);
  const [noteFocused, setNoteFocused] = useState(false);
  const [editing, setEditingState] = useState(false);
  const editingRef = useRef(false);
  function setEditing(next: boolean) {
    editingRef.current = next;
    setEditingState(next);
  }
  const [languageOpen, setLanguageOpen] = useState(false);
  const [focusAfter, setFocusAfter] = useState<{ target: FocusTarget; move: number } | null>(null);
  const unsaid = useRef<{ text: string; move: number }[]>([]);
  const moves = useRef(0);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const userMoved = useRef(0);
  const languageSummary = useRef<ComponentRef<typeof Text>>(null);
  const locationSummary = useRef<ComponentRef<typeof Text>>(null);
  const locatingSummary = useRef<ComponentRef<typeof Text>>(null);
  const warningHead = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (!focusAfter) {
      return;
    }
    const target = {
      language: languageSummary,
      location: locationSummary,
      locating: locatingSummary,
      warning: warningHead,
    }[focusAfter.target];
    focusTimer.current = setTimeout(() => {
      moveFocus(target.current);
      focusTimer.current = setTimeout(() => {
        const said = unsaid.current.filter((line) => line.move <= focusAfter.move);
        unsaid.current = unsaid.current.filter((line) => line.move > focusAfter.move);
        for (const line of said) {
          announce(line.text);
        }
        setFocusAfter((current) => (current === focusAfter ? null : current));
      }, unsaid.current.some((line) => line.move <= focusAfter.move) ? SPEECH_AFTER_FOCUS_MS : 0);
    }, FOCUS_DELAY_MS);
    return () => clearTimeout(focusTimer.current);
  }, [focusAfter]);
  const picking = useRef(false);
  const submitted = useRef(false);
  const [opening, setOpening] = useState<'camera' | 'library' | null>(null);
  const locateRequest = useRef(0);

  function focusNext(target: FocusTarget) {
    clearTimeout(focusTimer.current);
    moves.current += 1;
    setFocusAfter({ target, move: moves.current });
    return moves.current;
  }

  function tell(takeFocus: boolean, spoken: string, target: 'location' | 'warning', speak: boolean) {
    if (takeFocus) {
      const move = focusNext(target);
      if (speak) {
        unsaid.current = [...unsaid.current, { text: spoken, move }];
      }
      return;
    }
    const said = [...unsaid.current.map((line) => line.text), spoken];
    unsaid.current = [];
    for (const line of said) {
      announce(line);
    }
  }

  async function locate(asset: ImagePicker.ImagePickerAsset | null, takeFocus = false, said?: string) {
    const id = ++locateRequest.current;
    const moved = userMoved.current;
    const follows = () => takeFocus && userMoved.current === moved;
    setEditing(false);
    setLocation({ kind: 'locating' });
    if (takeFocus) {
      const move = focusNext('locating');
      unsaid.current = said ? [{ text: said, move }] : [];
    }
    try {
      const fromPhoto = asset ? await photoLocation(asset.exif) : null;
      const fix = fromPhoto ?? (await locateHere());
      if (id !== locateRequest.current) {
        return;
      }
      if (fix === 'denied') {
        setLocation({ kind: 'denied', chosenPhoto: asset !== null });
        tell(follows(), locationFailedText(true), 'warning', true);
        return;
      }
      const placed = placeFix(fix, asset !== null);
      setLocation(placed);
      const note = placedNote(placed);
      if (placed.kind === 'ready') {
        tell(follows(), note ?? locationFoundText(), 'location', note !== null);
      } else {
        tell(follows(), note ?? locationFoundText(), 'warning', true);
      }
    } catch {
      if (id !== locateRequest.current) {
        return;
      }
      setLocation({ kind: 'failed', chosenPhoto: asset !== null });
      tell(follows(), locationFailedText(false), 'warning', true);
    }
  }

  async function takePhoto() {
    if (picking.current) {
      return;
    }
    picking.current = true;
    setOpening('camera');
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera access is off', 'Turn it on in Settings, or choose a photo from your library.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync(CAMERA_OPTIONS);
      if (!result.canceled) {
        recordPicked(result.assets[0].uri);
        discardPhoto(photo?.uri);
        sweepPhotoCache([result.assets[0].uri]);
        setPhoto(result.assets[0]);
        locate(null, true, photoAddedText());
      }
    } catch {
      Alert.alert('Camera unavailable', 'Choose a photo from your library instead.');
    } finally {
      picking.current = false;
      setOpening(null);
    }
  }

  async function choosePhoto() {
    if (picking.current) {
      return;
    }
    picking.current = true;
    setOpening('library');
    try {
      const result = await ImagePicker.launchImageLibraryAsync(LIBRARY_OPTIONS);
      if (!result.canceled) {
        recordPicked(result.assets[0].uri);
        discardPhoto(photo?.uri);
        sweepPhotoCache([result.assets[0].uri]);
        setPhoto(result.assets[0]);
        locate(result.assets[0], true, photoAddedText());
      }
    } catch {
      Alert.alert('Photo library unavailable', 'Try again, or take a photo instead.');
    } finally {
      picking.current = false;
      setOpening(null);
    }
  }

  function retake() {
    const take = { text: 'Take photo', onPress: takePhoto };
    const choose = { text: 'Choose photo', onPress: choosePhoto };
    const cancel = { text: 'Cancel', style: 'cancel' as const };
    Alert.alert('Replace the photo', undefined, Platform.OS === 'android' ? [cancel, choose, take] : [take, choose, cancel]);
  }

  function changeNote(text: string) {
    if (text.length >= NOTE_LIMIT && note.length < NOTE_LIMIT) {
      announce(noteLimitText(NOTE_LIMIT));
    }
    if (text.length < NOTE_LIMIT) {
      clearTimeout(noteFullTimer.current);
    }
    noteLength.current = text.length;
    setNote(text);
  }

  function keyOnNote(key: string) {
    if (!keyRefused(key, noteLength.current, NOTE_LIMIT, noteSelection.current)) {
      return;
    }
    clearTimeout(noteFullTimer.current);
    noteFullTimer.current = setTimeout(() => announce(noteFullText(NOTE_LIMIT)), LIMIT_SETTLE_MS);
  }

  function resetCapture() {
    setPhoto(null);
    locateRequest.current += 1;
    setLocation({ kind: 'idle' });
    setNote('');
    noteLength.current = 0;
    setEditing(false);
    setLanguageOpen(false);
  }

  useFocusEffect(
    useCallback(() => {
      submitted.current = false;
      if (photo && photoFinished(photo.uri)) {
        releasePhoto(photo.uri);
        resetCapture();
      }
    }, [photo]),
  );

  function identify() {
    if (!photo || blockedReason || editingRef.current || submitted.current) {
      return;
    }
    const fix = location.kind === 'ready' ? location.fix : null;
    const typedOnly = location.kind === 'address' ? location.address : null;
    const request: IdentifyRequest = {
      uri: photo.uri,
      key: photo.assetId ?? photo.fileName ?? photo.uri,
      language,
      note: note.trim(),
    };
    if (fix) {
      request.lat = fix.lat;
      request.lng = fix.lng;
      request.address = fix.address ?? '';
      request.source = fix.source;
      if (fix.accuracy) {
        request.accuracy = Math.round(fix.accuracy);
      }
    }
    if (typedOnly) {
      request.address = typedOnly;
      request.source = 'typed';
    }
    router.navigate({ pathname: '/result', params: { handoff: handOff(request) } });
    submitted.current = true;
  }

  const located = location.kind === 'ready' || location.kind === 'address';
  const blockedReason = identifyBlockedReason({ hasPhoto: !!photo, editing, locationKind: location.kind });
  const noLocation = location.kind === 'denied' || location.kind === 'failed' || location.kind === 'outside';
  const showAddressEntry = editing || noLocation;
  const currentAddress =
    location.kind === 'ready' ? location.fix.address ?? '' : location.kind === 'address' ? location.address : '';
  const fix = location.kind === 'ready' ? location.fix : null;
  const time = fix?.source === 'photo' ? photoTime(photo?.exif) : null;

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      {compactHeader(scale) ? <BrandBar /> : <BrandBar right={'Step 1\u00A0of\u00A02'} />}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View style={styles.titleBlock}>
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={type.largeTitle} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
              Report
            </Text>
            <DangerLink />
          </View>
          {compactHeader(scale) ? (
            <Text style={type.label} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
              {'Step 1\u00A0of\u00A02'}
            </Text>
          ) : null}
        </View>
        <View style={[styles.photo, showAddressEntry && styles.photoShort]}>
          {photo ? (
            <>
              <Image
                source={{ uri: photo.uri }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                accessible
                accessibilityRole="image"
                accessibilityLabel="Your photo"
              />
              {fix ? (
                <View style={styles.chipWrap} pointerEvents="none">
                  <View style={styles.chip}>
                    <Text style={styles.chipText}>
                      <Text style={styles.chipTag}>{SOURCE_TAG[fix.source]}</Text>
                      {`  ${coordinate(fix.lat)}, ${coordinate(fix.lng)}${time ? `  ${time}` : ''}`}
                    </Text>
                  </View>
                </View>
              ) : null}
              <SecondaryButton label="Retake" onPress={retake} loading={opening !== null} style={styles.retake} />
            </>
          ) : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Icon name="camera" size={22} color={colors.textMuted} />
              </View>
              <Text accessibilityRole="header" style={[type.heading, styles.center]}>Photograph a street problem</Text>
              <Text style={[type.note, styles.center]}>
                The location comes from the photo itself or your phone.
              </Text>
              <View style={styles.pickRow}>
                <SecondaryButton
                  label="Take photo"
                  icon="camera"
                  onPress={takePhoto}
                  loading={opening === 'camera'}
                  disabled={opening === 'library'}
                  style={styles.pick}
                />
                <SecondaryButton
                  label="Choose photo"
                  icon="image"
                  onPress={choosePhoto}
                  loading={opening === 'library'}
                  disabled={opening === 'camera'}
                  style={styles.pick}
                />
              </View>
            </View>
          )}
        </View>

        <View style={styles.body}>
          {location.kind === 'locating' ? (
            <View style={styles.row}>
              <ActivityIndicator size="small" color={colors.muted} />
              <Text ref={locatingSummary} style={[type.bodyMuted, styles.grow]}>Finding the location…</Text>
            </View>
          ) : null}

          {(location.kind === 'ready' || location.kind === 'address') && !editing ? (
            <GroupedList>
            <View style={[styles.listRow, { paddingTop: 4 + rowFit.pad }]}>
              <View style={[styles.iconSlot, { height: rowFit.slot }]}>
                <Icon name="pin" size={18} />
              </View>
              <Text ref={locationSummary} style={[type.body, styles.grow, { paddingTop: rowFit.textInset }]}>
                <Text style={styles.strong}>
                  {fix ? fix.address ?? `${coordinate(fix.lat)}, ${coordinate(fix.lng)}` : currentAddress}
                </Text>
                {' \n'}
                <Text style={styles.muted}>
                  {capitalized(`${fix?.accuracy ? `±${shownMeters(Math.round(fix.accuracy))}, ` : ''}${SOURCE_LABEL[fix ? fix.source : 'typed']}`)}
                </Text>
              </Text>
              <View style={{ marginTop: -rowFit.pad }}>
                <TextLink label="Change" onPress={() => setEditing(true)} accessibilityLabel="Change the location" />
              </View>
            </View>
            </GroupedList>
          ) : null}

          {location.kind === 'ready' && location.phoneForPhoto && !editing ? (
            <Text style={type.note}>{phoneForPhotoNote()}</Text>
          ) : null}

          {location.kind === 'ready' && !editing && elsewhereInCalifornia(location.fix.lat, location.fix.lng) ? (
            <Text style={type.note}>{elsewhereNote()}</Text>
          ) : null}

          {noLocation ? (
            <View style={styles.warning}>
              <View ref={warningHead} style={styles.kicker} accessible accessibilityRole="header">
                <Icon name="pin" size={16} color={colors.accentText} />
                <Label color={colors.accentText}>{location.kind === 'outside' ? OUTSIDE_LABEL : 'No location yet'}</Label>
              </View>
              <Text style={type.note}>
                {location.kind === 'outside'
                  ? outsideNote(location.fix.source, location.phoneForPhoto)
                  : location.kind === 'denied' || location.kind === 'failed'
                    ? noLocationNote(location.kind === 'denied', location.chosenPhoto)
                    : null}
              </Text>
            </View>
          ) : null}

          {showAddressEntry ? (
            <AddressEntry
              key={currentAddress}
              initial={currentAddress}
              autoFocus={editing}
              onResolved={(resolved) => {
                setLocation({ kind: 'ready', fix: resolved });
                setEditing(false);
                focusNext('location');
              }}
              onUseText={(address) => {
                setLocation({ kind: 'address', address });
                setEditing(false);
                focusNext('location');
              }}
              locationLinks={[
                { label: 'Use my location instead', onPress: () => locate(null, true) },
                ...(location.kind === 'denied'
                  ? [{ label: 'Allow location in Settings', onPress: () => Linking.openSettings() }]
                  : []),
              ]}
              onCancel={
                editing && located
                  ? () => {
                      setEditing(false);
                      focusNext('location');
                    }
                  : undefined
              }
            />
          ) : null}

          {photo ? (
            <GroupedList style={styles.languageBox}>
              <View style={[styles.listRow, { paddingTop: 4 + rowFit.pad }]}>
                <View style={[styles.iconSlot, { height: rowFit.slot }]}>
                  <Icon name="language" size={18} />
                </View>
                <Text ref={languageSummary} style={[type.body, styles.grow, { paddingTop: rowFit.textInset }]}>
                  <Text style={styles.muted}>Report in </Text>
                  <Text style={styles.strong}>{languageName(language)}</Text>
                </Text>
                <View style={{ marginTop: -rowFit.pad }}>
                <TextLink
                  label={languageOpen ? 'Done' : 'Change'}
                  onPress={() => {
                    userMoved.current += 1;
                    setLanguageOpen((open) => !open);
                  }}
                  accessibilityLabel={languageOpen ? 'Done, close the language list' : 'Change the report language'}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: languageOpen }}
                />
                </View>
              </View>
              {languageOpen ? (
                <View style={styles.languages}>
                  {LANGUAGES.map((option) => (
                    <SecondaryButton
                      key={option.tag}
                      label={option.label}
                      selected={option.tag === language}
                      accessibilityRole="radio"
                      accessibilityLanguage={option.tag}
                      onPress={() => {
                        userMoved.current += 1;
                        setLanguage(option.tag);
                        setLanguageOpen(false);
                        focusNext('language');
                      }}
                      style={[styles.languageChip, chipWidth]}
                    />
                  ))}
                </View>
              ) : null}
            </GroupedList>
          ) : null}

          {photo ? (
            <View>
              <SectionHead
                nativeID="note-label"
                left="Note (optional)"
                right={
                  <Text style={[styles.count, note.length >= NOTE_LIMIT && styles.full]}>
                    {note.length}/{NOTE_LIMIT}
                  </Text>
                }
              />
              <TextInput
                style={[styles.note, noteFocused && styles.noteFocused]}
                value={note}
                onChangeText={changeNote}
                onKeyPress={(event) => keyOnNote(event.nativeEvent.key)}
                onSelectionChange={(event) => {
                  noteSelection.current = event.nativeEvent.selection;
                }}
                onFocus={() => {
                  userMoved.current += 1;
                  setNoteFocused(true);
                }}
                onBlur={() => setNoteFocused(false)}
                placeholder="e.g. Deep pothole in the right lane, cars swerving into the bike lane."
                placeholderTextColor={colors.faint}
                selectionColor={colors.accentText}
                maxLength={NOTE_LIMIT}
                multiline
                accessibilityLabel="Note, optional"
                accessibilityHint={`Up to ${NOTE_LIMIT} characters.`}
                accessibilityLabelledBy="note-label"
              />
            </View>
          ) : null}

          <View style={styles.footer}>
            <PrimaryButton
              label="Identify"
              height={52}
              onPress={identify}
              disabled={!!blockedReason}
              accessibilityHint={blockedReason ?? undefined}
            />
            <Text style={[type.small, styles.center]}>{blockedReason ?? 'Photo and location ready'}</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    scroll: { flex: 1 },
    content: { flexGrow: 1 },
    photo: {
      minHeight: 340,
      marginHorizontal: 16,
      marginTop: 4,
      borderRadius: radius.lg,
      borderWidth: hairline,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    photoShort: { minHeight: 220 },
    chipWrap: { position: 'absolute', left: 12, right: 12, bottom: 12, alignItems: 'flex-start' },
    chip: {
      maxWidth: '100%',
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: radius.sm,
      backgroundColor: colors.scrim,
    },
    chipTag: { fontWeight: '600', color: colors.text },
    chipText: { ...type.small, flexShrink: 1, color: colors.textMuted, fontVariant: ['tabular-nums'] },
    retake: { position: 'absolute', right: 12, top: 12, paddingHorizontal: 4, backgroundColor: colors.scrim },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24, paddingVertical: 24 },
    emptyIcon: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.raised,
      marginBottom: 4,
    },
    center: { textAlign: 'center' },
    pickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, alignSelf: 'stretch' },
    pick: { flexGrow: 1, flexBasis: 140 },
    body: { flex: 1, paddingTop: 16, paddingHorizontal: 16, gap: 14 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 56, paddingVertical: 4, paddingHorizontal: 16 },
    iconSlot: { justifyContent: 'center' },
    titleBlock: { paddingHorizontal: 16, paddingBottom: 8, gap: 2 },
    titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
    grow: { flex: 1 },
    strong: { fontWeight: '600', color: colors.text },
    muted: { color: colors.textMuted },
    warning: {
      gap: 4,
      padding: 12,
      borderRadius: radius.md,
      borderWidth: hairline,
      borderColor: colors.accentBorder,
      backgroundColor: colors.accentSoft,
    },
    kicker: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    languageBox: { gap: 0 },
    languages: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingBottom: 12 },
    languageChip: { flexGrow: 1, width: '45%' },
    languageChipFull: { width: '100%' },
    count: { ...type.small, fontVariant: ['tabular-nums'] },
    full: { color: colors.danger },
    note: {
      minHeight: 80,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      ...type.body,
      textAlignVertical: 'top',
    },
    noteFocused: { borderColor: colors.accentBorder },
    footer: { marginTop: 'auto', paddingTop: 12, paddingBottom: 12, gap: 8 },
  }),
);
