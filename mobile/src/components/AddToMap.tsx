import { useConvexConnectionState, useMutation } from 'convex/react';
import { router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  type HostInstance,
  Text as NativeText,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
  findNodeHandle,
} from 'react-native';
import { mapRejectedText, mapSaveFailedText, mapSavedText, mapWaitingText } from '../a11yText';
import { MAP_BUSY, NewReport, saveReport } from '../live';
import { type SaveProblem, saveProblem } from '../mapSave';
import { colors, type } from '../theme';
import { announce } from './announce';
import { Text } from './Text';
import { SecondaryButton } from './ui';

const FOCUS_DELAY_MS = 250;
const SPEECH_AFTER_FOCUS_MS = 500;
const WAIT_GRACE_MS = 1500;

type SaveState = 'idle' | 'saving' | 'saved' | SaveProblem;

function outcomeText(outcome: 'saved' | SaveProblem) {
  if (outcome === 'saved') {
    return mapSavedText();
  }
  if (outcome === 'busy') {
    return MAP_BUSY;
  }
  return outcome === 'rejected' ? mapRejectedText() : mapSaveFailedText();
}

function buttonLabel(state: SaveState) {
  if (state === 'saved') {
    return 'On the map · See it';
  }
  return state === 'busy' || state === 'failed' ? 'Retry add to map' : 'Add to map';
}

export function AddToMap({
  draft,
  saved = false,
  onSaved,
  style,
}: {
  draft: NewReport;
  saved?: boolean;
  onSaved?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const save = useMutation(saveReport);
  const connection = useConvexConnectionState();
  const [state, setState] = useState<SaveState>(saved ? 'saved' : 'idle');
  const restored = useRef(saved);
  const [waiting, setWaiting] = useState(false);
  const button = useRef<HostInstance>(null);
  const note = useRef<ComponentRef<typeof NativeText>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state !== 'saving' || connection.isWebSocketConnected || waiting) {
      return;
    }
    const grace = setTimeout(() => {
      setWaiting(true);
      announce(mapWaitingText());
    }, WAIT_GRACE_MS);
    return () => clearTimeout(grace);
  }, [state, connection.isWebSocketConnected, waiting]);

  useEffect(() => {
    if (state === 'idle' || state === 'saving' || restored.current) {
      return;
    }
    const speech = outcomeText(state);
    if (state === 'busy' || state === 'failed' || (state === 'saved' && waiting)) {
      announce(speech);
      return;
    }
    const target = state === 'saved' ? button : note;
    timer.current = setTimeout(() => {
      const node = findNodeHandle(target.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
      if (state === 'saved') {
        timer.current = setTimeout(() => announce(speech), SPEECH_AFTER_FOCUS_MS);
      }
    }, FOCUS_DELAY_MS);
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [state, waiting]);

  async function add() {
    setWaiting(false);
    setState('saving');
    try {
      await save(draft);
      setState('saved');
      onSaved?.();
    } catch (error) {
      setState(saveProblem(error));
    }
  }

  return (
    <View style={[styles.box, style]}>
      {state === 'rejected' ? null : (
        <SecondaryButton
          ref={button}
          label={buttonLabel(state)}
          selected={state === 'saved'}
          loading={state === 'saving'}
          onPress={state === 'saved' ? () => router.navigate('/map') : add}
        />
      )}
      {state === 'saving' && waiting && !connection.isWebSocketConnected ? (
        <Text style={type.small}>{mapWaitingText()}</Text>
      ) : null}
      {state === 'busy' || state === 'failed' || state === 'rejected' ? (
        <Text ref={note} style={styles.error}>
          {outcomeText(state)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 4 },
  error: { ...type.small, color: colors.danger },
});
