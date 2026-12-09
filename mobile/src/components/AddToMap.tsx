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

function problemText(problem: SaveProblem) {
  if (problem === 'busy') {
    return MAP_BUSY;
  }
  return problem === 'rejected' ? mapRejectedText() : mapSaveFailedText();
}

export function AddToMap({ draft, style }: { draft: NewReport; style?: StyleProp<ViewStyle> }) {
  const save = useMutation(saveReport);
  const connection = useConvexConnectionState();
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | SaveProblem>('idle');
  const [waiting, setWaiting] = useState(false);
  const button = useRef<HostInstance>(null);
  const note = useRef<ComponentRef<typeof NativeText>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state === 'saving' && !connection.isWebSocketConnected && !waiting) {
      setWaiting(true);
      announce(mapWaitingText());
    }
  }, [state, connection.isWebSocketConnected, waiting]);

  useEffect(() => {
    if (state === 'idle' || state === 'saving') {
      return;
    }
    if (state === 'busy' || state === 'failed') {
      announce(problemText(state));
      return;
    }
    const target = state === 'saved' ? button : note;
    timer.current = setTimeout(() => {
      const node = findNodeHandle(target.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
      if (state === 'saved') {
        timer.current = setTimeout(() => announce(mapSavedText()), SPEECH_AFTER_FOCUS_MS);
      }
    }, FOCUS_DELAY_MS);
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [state]);

  async function add() {
    setWaiting(false);
    setState('saving');
    try {
      await save(draft);
      setState('saved');
    } catch (error) {
      setState(saveProblem(error));
    }
  }

  if (state === 'saved') {
    return (
      <SecondaryButton
        ref={button}
        label="On the map · See it"
        selected
        onPress={() => router.navigate('/map')}
        style={style}
      />
    );
  }

  return (
    <View style={[styles.box, style]}>
      {state === 'rejected' ? null : (
        <SecondaryButton
          label={state === 'busy' || state === 'failed' ? 'Retry add to map' : 'Add to map'}
          onPress={add}
          loading={state === 'saving'}
        />
      )}
      {state === 'saving' && waiting ? <Text style={type.small}>{mapWaitingText()}</Text> : null}
      {state === 'busy' || state === 'failed' || state === 'rejected' ? (
        <Text ref={note} style={styles.error}>
          {problemText(state)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 4 },
  error: { ...type.small, color: colors.danger },
});
