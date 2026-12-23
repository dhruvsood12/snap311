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
import {
  mapBusyText,
  mapNeedsServerText,
  mapRejectedText,
  mapSaveFailedText,
  mapSaveLimitedText,
  mapSavedText,
  mapSavingText,
  mapWaitingText,
} from '../a11yText';
import { api, usingMock } from '../api';
import { NewReport } from '../live';
import { type SaveProblem, offersRetry, saveProblem, waitWords, writeWait } from '../mapSave';
import { draftKey, newRequestId, saveBody } from '../mapWrite';
import { themed, useTheme } from '../theme';
import { WAIT_SPEECH_MS, announce } from './announce';
import { Text } from './Text';
import { FOCUS_DELAY_MS, SecondaryButton, moveFocus } from './ui';

const SPEECH_AFTER_FOCUS_MS = 500;
const WAIT_GRACE_MS = 1500;
const WAIT_NOTE_MS = 2000;

export type SaveState = 'idle' | 'saving' | 'saved' | SaveProblem;

export type SaveRun = {
  readonly started: number;
  settled: boolean;
  noted: boolean;
  readonly key: string;
  readonly requestId: string;
  wait: string;
};

function outcomeText(outcome: 'saved' | SaveProblem, filingName?: string, wait: string = waitWords(null)) {
  if (outcome === 'saved') {
    return mapSavedText();
  }
  if (outcome === 'busy') {
    return mapBusyText(wait);
  }
  if (outcome === 'limited') {
    return mapSaveLimitedText(wait, filingName);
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
  return offersRetry(state) ? 'Retry add to map' : 'Add to map';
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
  const restored = useRef(heard);
  const remounted = useRef(state !== 'idle');
  const [waiting, setWaiting] = useState(state === 'saving' && run !== null && run.noted);
  const [mountedAt] = useState(() => Date.now());
  const button = useRef<HostInstance>(null);
  const note = useRef<ComponentRef<typeof NativeText>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (state !== 'saving' || waiting || !run) {
      return;
    }
    const now = Date.now();
    const stalled = run.started + WAIT_NOTE_MS;
    const due = remounted.current ? Math.max(stalled, mountedAt + WAIT_GRACE_MS) : stalled;
    const grace = setTimeout(() => {
      if (run.settled) {
        return;
      }
      run.noted = true;
      setWaiting(true);
      announce(mapWaitingText());
    }, Math.max(0, due - now));
    return () => clearTimeout(grace);
  }, [state, waiting, run, mountedAt]);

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
    const speech = outcomeText(state, filingName, run?.wait);
    if (
      offersRetry(state) ||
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
    if (sending.current) {
      return;
    }
    sending.current = true;
    try {
      const key = draftKey(draft);
      const requestId = run !== null && run.key === key && offersRetry(state) ? run.requestId : newRequestId();
      restored.current = false;
      remounted.current = false;
      const current: SaveRun = { started: Date.now(), settled: false, noted: false, key, requestId, wait: waitWords(null) };
      setWaiting(false);
      onState('saving', current);
      let next: SaveState;
      try {
        await api.mapSave(saveBody(draft, requestId));
        next = 'saved';
      } catch (error) {
        next = saveProblem(error);
        current.wait = writeWait(error);
      }
      current.settled = true;
      onState(next, current);
    } finally {
      sending.current = false;
    }
  }

  return (
    <View style={[styles.box, style]}>
      {usingMock ? (
        <Text style={type.small}>{mapNeedsServerText()}</Text>
      ) : state === 'rejected' ? null : (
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
      {state === 'busy' || state === 'failed' || state === 'rejected' || state === 'limited' ? (
        <Text ref={note} style={styles.error}>
          {outcomeText(state, filingName, run?.wait)}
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
