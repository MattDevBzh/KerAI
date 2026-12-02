import type { Surface } from '../HostServices';

interface ViewStorage {
  update(key: string, value: unknown): PromiseLike<void>;
}
export const viewMigrationKey = (surface: Surface) => 'desktopMigration.views.' + surface;
const maxBytes = 5 * 1024 * 1024;

function isPlainObject(input: unknown): input is Record<string, unknown> {
  if (!input || typeof input !== 'object') return false;
  const proto = Object.getPrototypeOf(input);
  return proto === null || proto === Object.prototype;
}
function validView(view: unknown): boolean {
  if (!isPlainObject(view)) return false;
  try {
    let characters = 0;
    const serialized = JSON.stringify(view, (key, value: unknown) => {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error();
      const scalar =
        value === null ||
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value));
      if (!scalar && !Array.isArray(value) && !isPlainObject(value)) throw Error();
      characters += key.length + (typeof value === 'string' ? value.length : 1);
      if (characters > maxBytes) throw Error();
      return value;
    });
    return Buffer.byteLength(serialized, 'utf8') <= maxBytes;
  } catch {
    return false;
  }
}
interface Writer {
  pending?: object;
  writing?: Promise<void>;
}
const writers = new WeakMap<ViewStorage, Map<Surface, Writer>>();

/** Webview-local state can only be read by the renderer. Mirror the newest snapshot for manual export. */
export function handleViewMirror(raw: unknown, surface: Surface, storage: ViewStorage): boolean {
  if (!isPlainObject(raw) || raw.type !== 'persistViewForMigration') return false;
  if (Object.keys(raw).length !== 2 || !validView(raw.state)) return true;
  let views = writers.get(storage);
  if (!views) {
    views = new Map();
    writers.set(storage, views);
  }
  let writer = views.get(surface);
  if (!writer) {
    writer = {};
    views.set(surface, writer);
  }
  const current = writer;
  current.pending = raw.state as object;
  if (!current.writing) {
    current.writing = (async () => {
      try {
        while (current.pending) {
          const value = current.pending;
          current.pending = undefined;
          await storage.update(viewMigrationKey(surface), value);
        }
      } finally {
        current.writing = undefined;
      }
    })();
    // A mirror failure must not interfere with the cockpit or create an unhandled rejection.
    void current.writing.catch(() => undefined);
  }
  return true;
}
export async function flushViewMirrors(storage: ViewStorage): Promise<void> {
  const views = writers.get(storage);
  if (views) await Promise.all([...views.values()].map((writer) => writer.writing));
}
