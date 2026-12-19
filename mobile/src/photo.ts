import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { PreparedPhoto } from './api';

const MAX_SIDE = 1280;
const PREPARE_TIMEOUT_MS = 15_000;
const FOLDERS = ['ImagePicker', 'ImageManipulator'];
const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpe?g|png|heic|webp|gif|bmp|tiff|avif)$/i;
const JOURNAL_NAME = 'picked-photos.json';
const JOURNAL_CAP = 20;
const held = new Set<string>();
const finished = new Set<string>();
let journal: string[] | null = null;
let pending: Promise<void> = Promise.resolve();

function plain(uri: unknown): uri is string {
  return typeof uri === 'string' && uri.startsWith('file://');
}

function leaf(uri: string) {
  return uri.slice(uri.lastIndexOf('/') + 1);
}

function bareName(entry: unknown) {
  if (typeof entry !== 'string') {
    return null;
  }
  const at = entry.lastIndexOf('/');
  const name = entry.slice(at + 1);
  if (!NAME.test(name)) {
    return null;
  }
  if (at < 0) {
    return name;
  }
  const parent = entry.slice(0, at + 1);
  return entry.startsWith('file://') && parent.endsWith('/Library/Caches/ImagePicker/') && !entry.split('/').includes('..') ? name : null;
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
    if (!Array.isArray(parsed)) {
      return null;
    }
    const names = parsed.map(bareName).filter((name): name is string => name !== null);
    return [...new Set(names)].slice(-JOURNAL_CAP);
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
  const name = leaf(uri);
  persist([...entries().filter((entry) => entry !== name), name].slice(-JOURNAL_CAP));
}

function journaled(uri: unknown) {
  return sharedPicker(uri) && entries().includes(leaf(uri));
}

function dropEntry(uri: string) {
  const name = leaf(uri);
  if (entries().includes(name)) {
    persist(entries().filter((entry) => entry !== name));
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
  if (typeof uri !== 'string' || (!scoped(uri) && !journaled(uri))) {
    return;
  }
  let removed = false;
  try {
    const target = new File(uri);
    if (scoped(target.uri) || journaled(target.uri)) {
      target.delete();
      removed = true;
    }
  } catch {
    try {
      removed = !new File(uri).exists;
    } catch {}
  }
  if (removed) {
    dropEntry(uri);
  }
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
  const heldNames = new Set([...held].map(leaf));
  const keepNames = new Set(keep.map(leaf));
  const dir = sharedPickerDir();
  for (const name of dir ? [...entries()] : []) {
    if (heldNames.has(name) || keepNames.has(name)) {
      continue;
    }
    try {
      if (new File(`${dir}${name}`).exists) {
        discardPhoto(`${dir}${name}`);
      } else {
        dropEntry(name);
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
        if (!heldNames.has(entry.name) && !keepNames.has(entry.name)) {
          discardPhoto(new File(directory, entry.name).uri);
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
