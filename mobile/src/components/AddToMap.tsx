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
import { OFFLINE_AFTER_MS } from '../mapStatus';
import { colors, type } from '../theme';
import { announce } from './announce';
import { Text } from './Text';
import { SecondaryButton } from './ui';

const FOCUS_DELAY_MS = 250;
const SPEECH_AFTER_FOCUS_MS = 500;
const WAIT_GRACE_MS = 1500;

export type SaveState = 'idle' | 'saving' | 'saved' | SaveProblem;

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
  state,
  heard,
  onState,
  onHeard,
  style,
}: {
  draft: NewReport;
  state: SaveState;
  heard: boolean;
  onState: (next: SaveState) => void;
  onHeard: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const save = useMutation(saveReport);
  const connection = useConvexConnectionState();
  const restored = useRef(heard);
  const remounted = useRef(state !== 'idle');
  const [waiting, setWaiting] = useState(state !== 'idle');
  const button = useRef<HostInstance>(null);
  const note = useRef<ComponentRef<typeof NativeText>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state !== 'saving' || waiting) {
      return;
    }
    const offline = connection.hasEverConnected && !connection.isWebSocketConnected;
    const grace = setTimeout(
      () => {
        setWaiting(true);
        announce(mapWaitingText());
      },
      offline ? WAIT_GRACE_MS : OFFLINE_AFTER_MS,
    );
    return () => clearTimeout(grace);
  }, [state, connection.isWebSocketConnected, connection.hasEverConnected, waiting]);

  useEffect(() => {
    if (state === 'idle' || state === 'saving' || restored.current) {
      return;
    }
    const speech = outcomeText(state);
    if (
      state === 'busy' ||
      state === 'failed' ||
      (state === 'saved' && waiting) ||
      (state === 'rejected' && remounted.current)
    ) {
      announce(speech);
      onHeard();
      return;
    }
    const target = state === 'saved' ? button : note;
    timer.current = setTimeout(() => {
      const node = findNodeHandle(target.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
      if (state === 'saved') {
        timer.current = setTimeout(() => {
          announce(speech);
          onHeard();
        }, SPEECH_AFTER_FOCUS_MS);
      } else {
        onHeard();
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
    restored.current = false;
    remounted.current = false;
    setWaiting(false);
    onState('saving');
    try {
      await save(draft);
      onState('saved');
    } catch (error) {
      onState(saveProblem(error));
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
      {state === 'saving' && waiting ? (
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
