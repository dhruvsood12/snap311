import { useConvexConnectionState, useMutation } from 'convex/react';
import { router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  type HostInstance,
  Text as NativeText,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { mapRejectedText, mapSaveFailedText, mapSavedText, mapSavingText, mapWaitingText } from '../a11yText';
import { MAP_BUSY, NewReport, saveReport } from '../live';
import { type SaveProblem, saveProblem } from '../mapSave';
import { OFFLINE_AFTER_MS } from '../mapStatus';
import { themed, useTheme } from '../theme';
import { WAIT_SPEECH_MS, announce } from './announce';
import { Text } from './Text';
import { FOCUS_DELAY_MS, SecondaryButton, moveFocus } from './ui';

const SPEECH_AFTER_FOCUS_MS = 500;
const WAIT_GRACE_MS = 1500;

export type SaveState = 'idle' | 'saving' | 'saved' | SaveProblem;

export type SaveRun = { readonly started: number; settled: boolean; noted: boolean };

function outcomeText(outcome: 'saved' | SaveProblem, filingName?: string) {
  if (outcome === 'saved') {
    return mapSavedText();
  }
  if (outcome === 'busy') {
    return MAP_BUSY;
  }
  return outcome === 'rejected' ? mapRejectedText(filingName) : mapSaveFailedText(filingName);
}

function buttonLabel(state: SaveState) {
  if (state === 'saved') {
    return 'On the map, see it';
  }
  if (state === 'saving') {
    return 'Saving…';
  }
  return state === 'busy' || state === 'failed' ? 'Retry add to map' : 'Add to map';
}

export function AddToMap({
  draft,
  state,
  heard,
  run,
  onState,
  onHeard,
  say,
  filingName,
  style,
}: {
  draft: NewReport;
  state: SaveState;
  heard: boolean;
  run: SaveRun | null;
  onState: (next: SaveState, run: SaveRun) => void;
  onHeard: () => void;
  say: (text: string) => void;
  filingName?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { type } = useTheme();
  const save = useMutation(saveReport);
  const connection = useConvexConnectionState();
  const restored = useRef(heard);
  const remounted = useRef(state !== 'idle');
  const [waiting, setWaiting] = useState(state === 'saving' && run !== null && run.noted);
  const [mountedAt] = useState(() => Date.now());
  const button = useRef<HostInstance>(null);
  const note = useRef<ComponentRef<typeof NativeText>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state !== 'saving' || waiting || !run) {
      return;
    }
    const now = Date.now();
    const stalled = run.started + OFFLINE_AFTER_MS;
    const offline = connection.hasEverConnected && !connection.isWebSocketConnected;
    const soonest = offline ? Math.min(stalled, now + WAIT_GRACE_MS) : stalled;
    const due = remounted.current ? Math.max(soonest, mountedAt + WAIT_GRACE_MS) : soonest;
    const grace = setTimeout(() => {
      if (run.settled) {
        return;
      }
      run.noted = true;
      setWaiting(true);
      announce(mapWaitingText());
    }, Math.max(0, due - now));
    return () => clearTimeout(grace);
  }, [state, connection.isWebSocketConnected, connection.hasEverConnected, waiting, run, mountedAt]);

  useEffect(() => {
    const left = run ? run.started + WAIT_SPEECH_MS - Date.now() : 0;
    if (state !== 'saving' || waiting || !run || left <= 0) {
      return;
    }
    const wait = setTimeout(() => {
      if (!run.settled) {
        say(mapSavingText());
      }
    }, left);
    return () => clearTimeout(wait);
  }, [state, waiting, run]);

  useEffect(() => {
    if (state === 'idle' || state === 'saving' || restored.current) {
      return;
    }
    const speech = outcomeText(state, filingName);
    if (
      state === 'busy' ||
      state === 'failed' ||
      (state === 'saved' && (waiting || remounted.current)) ||
      (state === 'rejected' && remounted.current)
    ) {
      say(speech);
      onHeard();
      return;
    }
    const target = state === 'saved' ? button : note;
    timer.current = setTimeout(() => {
      moveFocus(target.current);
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
    const current: SaveRun = { started: Date.now(), settled: false, noted: false };
    setWaiting(false);
    onState('saving', current);
    let next: SaveState;
    try {
      await save(draft);
      next = 'saved';
    } catch (error) {
      next = saveProblem(error);
    }
    current.settled = true;
    onState(next, current);
  }

  return (
    <View style={[styles.box, style]}>
      {state === 'rejected' ? null : (
        <SecondaryButton
          ref={button}
          label={buttonLabel(state)}
          selected={state === 'saved'}
          loading={state === 'saving'}
          busy={false}
          onPress={state === 'saved' ? () => router.navigate('/map') : add}
        />
      )}
      {state === 'saving' && waiting ? (
        <Text style={type.small}>{mapWaitingText()}</Text>
      ) : null}
      {state === 'busy' || state === 'failed' || state === 'rejected' ? (
        <Text ref={note} style={styles.error}>
          {outcomeText(state, filingName)}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
  box: { gap: 4 },
  error: { ...type.small, color: colors.danger },
}),
);
