import { Alert, AppState, Linking } from 'react-native';

let up = false;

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
    'What you sent earlier looks dangerous. If anyone is in danger, call 911.',
    [
      {
        text: 'Call 911',
        onPress: () => {
          up = false;
          Linking.openURL('tel:911').catch(warnAway);
        },
      },
      {
        text: 'Close',
        style: 'cancel',
        onPress: () => {
          up = false;
        },
      },
    ],
    { cancelable: false, onDismiss: show },
  );
}

export function warnAway() {
  if (!up) {
    up = true;
    show();
  }
}
