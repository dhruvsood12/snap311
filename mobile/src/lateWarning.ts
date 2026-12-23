import { Alert, AppState, Linking, Platform } from 'react-native';

let owed = false;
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

function answered() {
  owed = false;
  watch?.remove();
}

export function warnAway() {
  if (owed) {
    return;
  }
  owed = true;
  watch = AppState.addEventListener('change', show);
  show();
}
