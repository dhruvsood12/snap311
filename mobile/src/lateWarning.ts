import { Alert, AppState, type AppStateStatus, Keyboard, Linking, Platform, TextInput } from 'react-native';

const TYPING_MS = 2100;

let owed = false;
let beenAway = AppState.currentState !== 'active';
let latest = 0;
let watch: { remove: () => void } | undefined;
let heldUntil = 0;
let callHeld = false;

function typing() {
  try {
    return Keyboard.isVisible() || !!TextInput.State.currentlyFocusedInput();
  } catch {
    return false;
  }
}

function tooEarly() {
  return heldUntil > 0 && performance.now() < heldUntil;
}

function show() {
  if (AppState.currentState === 'background' || AppState.currentState === 'inactive') {
    return;
  }
  if (Platform.OS !== 'android') {
    watch?.remove();
  }
  latest += 1;
  const mine = latest;
  const again = () => {
    if (owed && mine === latest) {
      ask();
    }
  };
  Alert.alert(
    'Possible emergency',
    'What you sent earlier looks dangerous. If anyone is in danger, call 911.',
    [
      {
        text: 'Close',
        style: 'cancel',
        onPress: () => {
          if (tooEarly()) {
            again();
            return;
          }
          answered();
        },
      },
      {
        text: 'Call 911',
        isPreferred: true,
        onPress: () => {
          if (tooEarly() && !callHeld) {
            callHeld = true;
            again();
            return;
          }
          answered();
          Linking.openURL('tel:911').catch(() => warnAway(true));
        },
      },
    ],
    {
      cancelable: false,
      onDismiss: () => {
        if (mine === latest) {
          show();
        }
      },
    },
  );
}

function changed(state: AppStateStatus) {
  if (state !== 'active') {
    beenAway = true;
  }
  if (beenAway) {
    show();
  }
}

function ask() {
  watch?.remove();
  beenAway = AppState.currentState !== 'active';
  watch = AppState.addEventListener('change', changed);
  show();
}

function answered() {
  owed = false;
  watch?.remove();
}

export function warnAway(afterCall = false) {
  if (owed) {
    return;
  }
  owed = true;
  heldUntil = !afterCall && AppState.currentState === 'active' && typing() ? performance.now() + TYPING_MS : 0;
  callHeld = false;
  ask();
}
