import { randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { HostSettings } from '../platform/HostServices';
import type { DesktopView, ViewState } from './bridge';

const jsonLimit = 64 * 1024 * 1024;
type Data = Record<string, unknown>;
const isRecord = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const record = (value: unknown): Data => (isRecord(value) ? value : {});

export async function readJson(file: string, required = false): Promise<Data> {
  try {
    if ((await stat(file)).size > jsonLimit) throw new Error('Données locales trop volumineuses.');
    const data: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (!isRecord(data)) throw new Error('Données locales invalides.');
    return data;
  } catch (error) {
    if (!required && (error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  const contents = JSON.stringify(value);
  if (Buffer.byteLength(contents) > jsonLimit)
    throw new Error('Données locales trop volumineuses.');
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents + '\n', { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

class AtomicRecord {
  private data: Data = {};
  private pending: Promise<void> = Promise.resolve();

  constructor(private file: string) {}

  async load() {
    const data = await readJson(this.file);
    if (Object.keys(data).length && data.version !== 1)
      throw new Error('Version des données locales non prise en charge.');
    this.data = data;
  }

  get(key: string) {
    return Object.hasOwn(this.data, key) ? this.data[key] : undefined;
  }

  update(mutate: (data: Data) => Data) {
    const write = this.pending.then(async () => {
      const next = { ...mutate(this.data), version: 1 };
      await writeJson(this.file, next);
      this.data = next;
    });
    this.pending = write.catch(() => undefined);
    return write;
  }

  flush() {
    return this.pending;
  }
}

export class DesktopPreferences {
  private stored: AtomicRecord;
  private imported: Data = {};
  private listeners = new Set<(key: string) => void>();

  constructor(
    storageRoot: string,
    readonly dataDirectory: string,
  ) {
    this.stored = new AtomicRecord(path.join(storageRoot, 'settings.json'));
  }

  async load() {
    await this.stored.load();
    await this.reloadImported();
  }

  async reloadImported() {
    const data = await readJson(path.join(this.dataDirectory, 'imported-preferences.json'));
    this.imported = data.version === 1 ? data : {};
  }

  private namespace(group: 'settings' | 'globalState'): HostSettings {
    return {
      get: <T>(key: string, fallback?: T): T | undefined => {
        const local = record(this.stored.get(group));
        if (Object.hasOwn(local, key)) return local[key] as T;
        const imported = record(this.imported[group]);
        return Object.hasOwn(imported, key) ? (imported[key] as T) : fallback;
      },
      update: (key, value) => this.update(group, { [key]: value }),
    } as HostSettings;
  }

  readonly settings = this.namespace('settings');
  readonly globalState = this.namespace('globalState');

  async update(group: 'settings' | 'globalState', values: Data) {
    await this.stored.update((state) => ({
      ...state,
      [group]: { ...record(state[group]), ...values },
    }));
    if (group === 'settings')
      for (const key of Object.keys(values)) for (const listener of this.listeners) listener(key);
  }

  onSettingsChanged(listener: (key: string) => void) {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      },
    };
  }

  importedView(view: DesktopView): ViewState | undefined {
    const state = record(this.imported.views)[view];
    return isRecord(state) ? state : undefined;
  }

  flush() {
    return this.stored.flush();
  }
}

export class DesktopViews {
  private stored: AtomicRecord;
  private revisions: Partial<Record<DesktopView, { revision: number; state: ViewState }>> = {};
  private delayed = new Map<DesktopView, NodeJS.Timeout>();
  constructor(
    root: string,
    private readonly preferences: DesktopPreferences,
    private readonly onError: (error: unknown) => void,
  ) {
    this.stored = new AtomicRecord(path.join(root, 'views.json'));
  }

  async load() {
    await this.stored.load();
    for (const view of ['cockpit', 'dashboard'] as const) {
      const entry = record(this.stored.get(view));
      if (
        typeof entry.revision === 'number' &&
        Number.isSafeInteger(entry.revision) &&
        isRecord(entry.state)
      ) {
        this.revisions[view] = { revision: entry.revision, state: entry.state };
      }
    }
  }

  get(view: DesktopView) {
    return this.revisions[view] ?? { revision: 0, state: this.preferences.importedView(view) };
  }

  set(view: DesktopView, input: unknown): boolean {
    if (!isRecord(input)) return false;
    const { revision, state } = input;
    const current = this.get(view).revision;
    if (
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision <= current ||
      !isRecord(state)
    )
      return false;
    let copy: unknown;
    try {
      const json = JSON.stringify(state);
      if (Buffer.byteLength(json) > jsonLimit / 3) return false;
      copy = JSON.parse(json);
    } catch {
      return false;
    }
    if (!isRecord(copy)) return false;
    this.revisions[view] = { revision, state: copy };
    const timer = this.delayed.get(view);
    if (timer) clearTimeout(timer);
    this.delayed.set(
      view,
      setTimeout(() => this.save(view), 250),
    );
    return true;
  }

  private save(view: DesktopView) {
    const timer = this.delayed.get(view);
    if (timer) clearTimeout(timer);
    this.delayed.delete(view);
    const data = this.revisions[view];
    if (data) void this.stored.update((state) => ({ ...state, [view]: data })).catch(this.onError);
  }

  async flush() {
    for (const view of this.delayed.keys()) this.save(view);
    await this.stored.flush();
  }
}

export function canonicalDirectory(directory: string): string {
  if (!path.isAbsolute(directory) || /[\0\r\n]/.test(directory))
    throw new Error('Dossier local invalide.');
  const root = realpathSync.native(directory);
  if (!statSync(root).isDirectory()) throw new Error('Le chemin ne désigne pas un dossier.');
  return root;
}

export class DesktopTrust {
  private stored: AtomicRecord;
  private listeners = new Set<() => void>();
  constructor(root: string) {
    this.stored = new AtomicRecord(path.join(root, 'trust.json'));
  }

  load() {
    return this.stored.load();
  }

  list(): string[] {
    const roots = this.stored.get('projects');
    return Array.isArray(roots)
      ? roots.filter((root): root is string => typeof root === 'string')
      : [];
  }

  has(directory?: string) {
    if (directory === undefined) return this.stored.get('personal') === true;
    try {
      return this.list().includes(canonicalDirectory(directory));
    } catch {
      return false;
    }
  }

  async change(allowed: boolean, directory?: string) {
    const root =
      directory === undefined ? undefined : allowed ? canonicalDirectory(directory) : directory;
    await this.stored.update((data) => {
      if (root === undefined) return { ...data, personal: allowed };
      const existing = Array.isArray(data.projects) ? data.projects : [];
      const projects = allowed
        ? [...new Set([...existing, root])]
        : existing.filter((p) => p !== root);
      return { ...data, projects };
    });
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      },
    };
  }

  flush() {
    return this.stored.flush();
  }
}
