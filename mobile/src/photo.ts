import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { PreparedPhoto } from './api';

const MAX_SIDE = 1280;
const PREPARE_TIMEOUT_MS = 15_000;
const FOLDERS = ['ImagePicker', 'ImageManipulator'];
const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpe?g|png|heic|webp|gif|bmp|tiff|avif)$/i;
const UNSAFE = /[\u0000-\u001f\u007f%\\?#]/;
const JOURNAL_NAME = 'picked-photos.json';
const JOURNAL_CAP = 20;
const held = new Set<string>();
const finished = new Set<string>();
let journal: string[] | null = null;
let pending: Promise<void> = Promise.resolve();

function plain(uri: unknown): uri is string {
  return typeof uri === 'string' && uri.startsWith('file://') && !UNSAFE.test(uri);
}

function inFolder(uri: string, folder: string) {
  return uri.startsWith(folder) && NAME.test(uri.slice(folder.length));
}

function cacheRoot() {
  return Paths.cache.uri.endsWith('/') ? Paths.cache.uri : `${Paths.cache.uri}/`;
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

function scoped(uri: unknown) {
  return plain(uri) && FOLDERS.some((folder) => inFolder(uri, `${cacheRoot()}${folder}/`));
}

function sharedPicker(uri: unknown): uri is string {
  const dir = sharedPickerDir();
  return plain(uri) && dir !== null && inFolder(uri, dir);
}

function readJournal(file: File) {
  try {
    const parsed = JSON.parse(file.textSync());
    return Array.isArray(parsed) ? parsed.filter(sharedPicker).slice(-JOURNAL_CAP) : null;
  } catch {
    return null;
  }
}

export function loadJournal() {
  const recovered = readJournal(new File(Paths.document, `${JOURNAL_NAME}.tmp`));
  journal = recovered ?? readJournal(new File(Paths.document, JOURNAL_NAME)) ?? [];
  if (recovered) {
    persist(recovered);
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
  if (!sharedPicker(uri)) {
    return;
  }
  persist([...entries().filter((entry) => entry !== uri), uri].slice(-JOURNAL_CAP));
}

function journaled(uri: unknown) {
  return sharedPicker(uri) && entries().includes(uri);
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

export function finishPhoto(uri: string) {
  finished.add(uri);
}

export function endFlow(picked: string, resized: string | null, classified: boolean) {
  discardPhoto(resized);
  if (classified) {
    discardPhoto(picked);
  } else {
    held.delete(picked);
  }
}

export function discardPhoto(uri: string | null | undefined) {
  if (uri) {
    held.delete(uri);
  }
  if (typeof uri !== 'string') {
    return;
  }
  if (!scoped(uri) && !journaled(uri)) {
    dropEntry(uri);
    return;
  }
  try {
    const target = new File(uri);
    if (scoped(target.uri) || journaled(target.uri)) {
      target.delete();
    }
  } catch {
    try {
      if (new File(uri).exists) {
        return;
      }
    } catch {
      return;
    }
  }
  dropEntry(uri);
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
  for (const folder of FOLDERS) {
    try {
      const directory = new Directory(Paths.cache, folder);
      if (!directory.exists) {
        continue;
      }
      for (const entry of directory.list()) {
        if (!(entry instanceof File) || !NAME.test(entry.name)) {
          continue;
        }
        const uri = new File(directory, entry.name).uri;
        if (!held.has(uri) && !keep.includes(uri)) {
          discardPhoto(uri);
        }
      }
    } catch {}
  }
}

export function preparePhoto(uri: string, key: string): Promise<PreparedPhoto> {
  const work = resize(uri, key);
  let late = false;
  work.then(
    (prepared) => {
      if (late) {
        discardPhoto(prepared.uri);
      }
    },
    () => {},
  );
  return withTimeout(
    work,
    PREPARE_TIMEOUT_MS,
    'Preparing the photo took too long. Tap Retry, or go back and pick it again.',
  ).catch((error) => {
    late = true;
    throw error;
  });
}
