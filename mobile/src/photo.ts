import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { PreparedPhoto } from './api';

const MAX_SIDE = 1280;
const PREPARE_TIMEOUT_MS = 15_000;
const SWEPT_FOLDERS = ['ImagePicker', 'ImageManipulator'];
const SWEPT_NAME = /^[\w-]+\.(jpe?g|png|heic|heif|webp|gif)$/i;
const held = new Set<string>();
const finished = new Set<string>();
const JOURNAL_NAME = 'picked-photos.json';
const JOURNAL_CAP = 20;
const PICKED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpe?g|png|heic)$/i;
let journal: string[] | null = null;
let pending: Promise<void> = Promise.resolve();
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

function sharedPickerDir() {
  const cache = Paths.cache.uri;
  const at = cache.indexOf('/ExponentExperienceData/');
  if (at < 0) {
    return null;
  }
  const root = cache.slice(0, at + 1);
  return root.endsWith('/Library/Caches/') ? `${root}ImagePicker/` : null;
}

function journalable(uri: unknown): uri is string {
  const dir = sharedPickerDir();
  if (!dir || typeof uri !== 'string' || !uri.startsWith('file://') || /[?#%\\\0]/.test(uri) || !uri.startsWith(dir)) {
    return false;
  }
  return PICKED.test(uri.slice(dir.length));
}

export function loadJournal() {
  try {
    const parsed = JSON.parse(new File(Paths.document, JOURNAL_NAME).textSync());
    journal = Array.isArray(parsed) ? parsed.filter(journalable).slice(-JOURNAL_CAP) : [];
  } catch {
    journal = [];
  }
  return journal;
}

function entries() {
  return journal ?? loadJournal();
}

function persist(next: string[]) {
  journal = next;
  pending = pending.then(async () => {
    try {
      const temp = new File(Paths.document, `${JOURNAL_NAME}.tmp`);
      temp.writeSync(JSON.stringify(next));
      await temp.move(new File(Paths.document, JOURNAL_NAME), { overwrite: true });
    } catch {}
  });
}

export function flushJournal() {
  return pending;
}

export function recordPicked(uri: string | null | undefined) {
  if (!journalable(uri)) {
    return;
  }
  persist([...entries().filter((entry) => entry !== uri), uri].slice(-JOURNAL_CAP));
}

function journaled(uri: unknown) {
  return journalable(uri) && entries().includes(uri);
}

function dropEntry(uri: string) {
  if (entries().includes(uri)) {
    persist(entries().filter((entry) => entry !== uri));
  }
}

export function holdPhoto(uri: string | null | undefined) {
  if (uri) {
    held.add(uri);
  }
}

export function releasePhoto(uri: string | null | undefined) {
  if (uri) {
    held.delete(uri);
    finished.delete(uri);
  }
}

export function photoFinished(uri: string | null | undefined) {
  return !!uri && finished.has(uri);
}

export function endFlow(picked: string, resized: string | null, classified: boolean) {
  discardPhoto(resized);
  if (classified) {
    finished.add(picked);
    discardPhoto(picked);
  } else {
    held.delete(picked);
  }
}

export function discardPhoto(uri: string | null | undefined) {
  if (uri) {
    held.delete(uri);
  }
  if (!insideCache(uri) && !journaled(uri)) {
    return;
  }
  try {
    new File(uri as string).delete();
  } catch {}
  dropEntry(uri as string);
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
  holdPhoto(saved.uri);
  return { uri: saved.uri, base64: saved.base64 ?? '', key };
}

export function sweepPhotoCache(keep: string[] = []) {
  for (const entry of [...entries()]) {
    if (held.has(entry) || keep.includes(entry)) {
      continue;
    }
    try {
      if (new File(entry).exists) {
        discardPhoto(entry);
      } else {
        dropEntry(entry);
      }
    } catch {}
  }
  for (const folder of SWEPT_FOLDERS) {
    try {
      const directory = new Directory(Paths.cache, folder);
      if (!directory.exists) {
        continue;
      }
      for (const entry of directory.list()) {
        if (entry instanceof File && SWEPT_NAME.test(entry.name) && !held.has(entry.uri) && !keep.includes(entry.uri)) {
          discardPhoto(entry.uri);
        }
      }
    } catch {}
  }
}

export function preparePhoto(uri: string, key: string): Promise<PreparedPhoto> {
  return withTimeout(
    resize(uri, key),
    PREPARE_TIMEOUT_MS,
    'Preparing the photo took too long. Tap Retry, or go back and pick it again.',
  );
}
