import { Alert, AppState, type AppStateStatus, Linking, Platform } from 'react-native';

let owed = false;
let beenAway = AppState.currentState !== 'active';
let latest = 0;
let watch: { remove: () => void } | undefined;

function show() {
  if (AppState.currentState === 'background' || AppState.currentState === 'inactive') {
    return;
  }
  if (Platform.OS !== 'android') {
    watch?.remove();
  }
  latest += 1;
  const mine = latest;
  Alert.alert(
    'Possible emergency',
    'What you sent earlier looks dangerous. If anyone is in danger, call 911.',
    [
      { text: 'Close', style: 'cancel', onPress: answered },
      {
        text: 'Call 911',
        isPreferred: true,
        onPress: () => {
          answered();
          Linking.openURL('tel:911').catch(warnAway);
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

function answered() {
  owed = false;
  watch?.remove();
}

export function warnAway() {
  if (owed) {
    return;
  }
  owed = true;
  beenAway = AppState.currentState !== 'active';
  watch = AppState.addEventListener('change', changed);
  show();
}
