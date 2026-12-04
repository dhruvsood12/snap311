import { useMutation } from 'convex/react';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { mapErrorText, mapSavedText } from '../a11yText';
import { announce } from './announce';
import { Text } from './Text';
import { MAP_BUSY, NewReport, isRateLimited, saveReport } from '../live';
import { colors, type } from '../theme';
import { SecondaryButton } from './ui';

export function AddToMap({ draft, style }: { draft: NewReport; style?: StyleProp<ViewStyle> }) {
  const save = useMutation(saveReport);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'busy'>('idle');

  useEffect(() => {
    if (state === 'saved') {
      announce(mapSavedText());
    } else if (state === 'error') {
      announce(mapErrorText());
    } else if (state === 'busy') {
      announce(MAP_BUSY);
    }
  }, [state]);

  async function add() {
    setState('saving');
    try {
      await save(draft);
      setState('saved');
    } catch (error) {
      setState(isRateLimited(error) ? 'busy' : 'error');
    }
  }

  if (state === 'saved') {
    return (
      <SecondaryButton label="On the map · See it" selected onPress={() => router.navigate('/map')} style={style} />
    );
  }

  return (
    <View style={[styles.box, style]}>
      <SecondaryButton
        label={state === 'error' || state === 'busy' ? 'Retry add to map' : 'Add to map'}
        onPress={add}
        loading={state === 'saving'}
      />
      {state === 'error' ? <Text style={styles.error}>Couldn't reach the live map.</Text> : null}
      {state === 'busy' ? <Text style={styles.error}>{MAP_BUSY}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 4 },
  error: { ...type.small, color: colors.danger },
});
