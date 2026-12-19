import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { PreparedPhoto } from './api';

const MAX_SIDE = 1280;
const PREPARE_TIMEOUT_MS = 15_000;
const TRAVERSAL = /%2e|%2f|%5c|%00|\\|\0/i;

function insideCache(uri: unknown) {
  if (typeof uri !== 'string' || !uri.startsWith('file://') || TRAVERSAL.test(uri)) {
    return false;
  }
  const root = Paths.cache.uri.endsWith('/') ? Paths.cache.uri : `${Paths.cache.uri}/`;
  const rest = uri.slice(root.length);
  return (
    uri.startsWith(root) &&
    rest.length > 0 &&
    !rest.endsWith('/') &&
    !rest.split('/').some((part) => part === '' || part === '.' || part === '..')
  );
}

export function discardPhoto(uri: string | null | undefined) {
  if (!insideCache(uri)) {
    return;
  }
  try {
    new File(uri as string).delete();
  } catch {}
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function render(uri: string) {
  return ImageManipulator.manipulate(uri, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).renderAsync();
}

async function resize(uri: string, key: string): Promise<PreparedPhoto> {
  const image = await render(uri).catch((error) => {
    if (Platform.OS !== 'android' || !uri.startsWith('file://') || !uri.includes('%')) {
      throw error;
    }
    return render(uri.replace(/%/g, '%25')).catch(() => {
      throw error;
    });
  });
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
  return { uri: saved.uri, base64: saved.base64 ?? '', key };
}

export function preparePhoto(uri: string, key: string): Promise<PreparedPhoto> {
  return withTimeout(
    resize(uri, key),
    PREPARE_TIMEOUT_MS,
    'Preparing the photo took too long. Tap Retry, or go back and pick it again.',
  );
}
