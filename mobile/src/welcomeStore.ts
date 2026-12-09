import { File, Paths } from 'expo-file-system';
import { welcomeGate } from './welcome';

function flag() {
  return new File(Paths.document, 'welcome-seen');
}

export const welcome = welcomeGate({
  seen: () => flag().exists,
  markSeen: () => flag().create({ overwrite: true }),
});
