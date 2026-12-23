import { Alert, AppState, Linking } from 'react-native';

let waiting = 0;

function away(state: unknown) {
  return state === 'background' || state === 'inactive';
}

function show() {
  if (away(AppState.currentState)) {
    const back = AppState.addEventListener('change', (state) => {
      if (!away(state)) {
        back.remove();
        show();
      }
    });
    return;
  }
  Alert.alert(
    'Possible emergency',
    'What you sent a moment ago looks dangerous. If anyone is in danger, call 911.',
    [
      { text: 'Call 911', onPress: () => Linking.openURL('tel:911').then(next, show) },
      { text: 'Close', style: 'cancel', onPress: next },
    ],
    { cancelable: false, onDismiss: show },
  );
}

function next() {
  waiting -= 1;
  if (waiting > 0) {
    show();
  }
}

export function warnAway() {
  waiting += 1;
  if (waiting === 1) {
    show();
  }
}
