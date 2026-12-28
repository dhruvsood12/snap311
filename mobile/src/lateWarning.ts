/**
 * The phone's own 911 alert, for a dangerous answer that arrives after the person has left the report's page. Each call
 * of `warnAway()` is one warning. The whole rule is in docs/DECISIONS.md, December 28, 2026 (#379).
 *
 * Two sentences stand above everything here:
 * 1. No warning is lost: each one stays open until somebody has answered an alert that stood for it.
 * 2. Somebody who wants to call is never held back, except once, in the first 2.1 seconds after an alert has shown them
 *    a warning for the first time while a keyboard was up. The time is set when the alert shows the warning; a keyboard
 *    that goes away doesn't end it.
 *
 * What follows from them:
 * - An answer, on Close or on Call 911, counts only for the warnings its alert stood for. A warning that lands later gets
 *   an alert of its own after the answer. An alert that goes away without an answer comes back.
 * - Call 911 makes the call on every alert, and the call goes out before anything that could fail, so that nothing here
 *   can stop it. The one press that is held only asks again, because a key could have done it. That happens at most once
 *   from one answer to the next.
 * - An early Close asks again, so that a finger that was typing or the second tap of a double tap can't close a warning
 *   unread.
 * - While Close is held, Call 911 answers only what an alert has shown before. A warning that is new on the alert comes
 *   again after the call.
 * - After Call 911 the next alert waits, so that nothing gets in the way of the call. If the call can't start, an alert
 *   comes at once, from the press that failed.
 *
 * Why the times are what they are:
 * - HOLD_MS: an iPhone tells the app of a press 0.5 to 0.6 seconds late, so 2.1 seconds leave about 1.5 at the finger.
 *   That was measured on the iPhone Simulator, and a real iPhone can differ. The time starts anew only for a warning that
 *   comes up for the first time or for the alert that follows a call, never for a press on Close, so Close always works
 *   in the end. performance.now() counts it, because the phone's own clock can be set.
 * - CALL_MS: the app hears when it goes to the background, and then the call is on. If it stays in front, nothing says
 *   whether a call is still to come. Nobody can measure how long a phone takes to open one, so ten seconds are generous
 *   on purpose.
 *
 * The look at AppState on load is more than a starting value: Android sends a false "active" after the first use of
 * AppState, and this way that is over before any report is sent.
 */
import { Alert, AppState, type AppStateStatus, Keyboard, Linking, Platform, TextInput } from 'react-native';

/** `shown`: an alert has had it before. `plain`: its alert says WORDS, as for the first warning and after a failed call. */
type Warning = { shown: boolean; plain: boolean };

const HOLD_MS = 2100;
const CALL_MS = 10000;
const WORDS = {
  title: 'Possible emergency',
  text: 'What you sent earlier looks dangerous. If anyone is in danger, call 911.',
};
export const LATER_WORDS = {
  title: 'Possible emergency',
  text: 'What you sent earlier looks dangerous. If anyone is in danger, call 911.',
};

let away = AppState.currentState !== 'active';
let watch: { remove: () => void } | undefined;
let first = true;
let open: Warning[] = [];
let latest: Warning[] = [];
let pressedAt = -Infinity;
let closeFrom = 0;
let callFrom = 0;
let callHeld = false;
let call: 'opening' | 'over' | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function typing() {
  try {
    return Keyboard.isVisible() || !!TextInput.State.currentlyFocusedInput();
  } catch {
    return false;
  }
}

function inFront() {
  return AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
}

function show() {
  const mine = [...open];
  const seen = mine.filter((warning) => warning.shown);
  const isNew = seen.length < mine.length;
  const now = performance.now();
  if (isNew && typing()) {
    closeFrom = now + HOLD_MS;
    callFrom = callHeld ? 0 : closeFrom;
  } else if (call === 'over' || (isNew && now < pressedAt + HOLD_MS)) {
    closeFrom = now + HOLD_MS;
  }
  call = undefined;
  latest = mine;
  for (const warning of mine) {
    warning.shown = true;
  }
  const gone = () => {
    if (latest === mine) {
      latest = [];
    }
  };
  const { title, text } = mine.some((warning) => warning.plain) ? WORDS : LATER_WORDS;
  Alert.alert(
    title,
    text,
    [
      {
        text: 'Close',
        style: 'cancel',
        onPress: () => {
          pressedAt = performance.now();
          gone();
          if (pressedAt >= closeFrom && stillOpen(mine)) {
            answer(mine);
          }
          next();
        },
      },
      {
        text: 'Call 911',
        isPreferred: true,
        onPress: () => {
          pressedAt = performance.now();
          gone();
          if (pressedAt < callFrom) {
            callFrom = 0;
            callHeld = true;
            next();
            return;
          }
          const calling = Linking.openURL('tel:911');
          answer(pressedAt < closeFrom ? seen : mine);
          call = 'opening';
          listen();
          follow();
          calling.catch(() => {
            for (const warning of mine) {
              warning.plain = true;
            }
            open = [...new Set([...open, ...mine])];
            listen();
            over();
          });
        },
      },
    ],
    {
      cancelable: false,
      onDismiss: () => {
        gone();
        next();
      },
    },
  );
}

function stillOpen(warnings: Warning[]) {
  return warnings.some((warning) => open.includes(warning));
}

function answer(warnings: Warning[]) {
  open = open.filter((warning) => !warnings.includes(warning));
  callHeld = false;
}

function next() {
  if (call === 'opening' || !inFront()) {
    return;
  }
  if (open.length === 0) {
    call = undefined;
    watch?.remove();
    watch = undefined;
    return;
  }
  if (!stillOpen(latest)) {
    show();
  }
}

/** The ten seconds count only while the app stays in front, and every change starts them anew. */
function follow() {
  clearTimeout(timer);
  if (call === 'opening' && inFront()) {
    timer = setTimeout(over, CALL_MS);
  }
}

function over() {
  clearTimeout(timer);
  call = 'over';
  next();
}

function listen() {
  if (!watch) {
    away = AppState.currentState !== 'active';
    watch = AppState.addEventListener('change', changed);
  }
}

/** On Android an alert can be dropped without a word while the app is away, so there each return asks again. */
function changed(state: AppStateStatus) {
  if (state === 'background') {
    away = true;
    call &&= 'over';
  } else if (away && Platform.OS === 'android') {
    latest = [];
  }
  follow();
  next();
}

export function warnAway() {
  open = [...open, { shown: false, plain: first }];
  first = false;
  listen();
  next();
}
