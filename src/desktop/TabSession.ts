import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { readdir, rm, mkdir, rename, copyFile } from 'node:fs/promises';
import { readJson, writeJson } from './persistence';
import type { ViewState } from './bridge';

export interface SavedTab {
  id: string;
  title: string;
  pinned: boolean;
  revision: number;
  state: ViewState;
}
export interface SavedTabWindow {
  id: string;
  activeId: string;
  tabs: SavedTab[];
  bounds?: { x: number; y: number; width: number; height: number };
}
export const tabLimit = 24;
export function validViewState(input: unknown): ViewState | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  try {
    const text = JSON.stringify(input);
    if (Buffer.byteLength(text) > Math.floor((64 * 1024 * 1024) / 3)) return;
    return JSON.parse(text) as ViewState;
  } catch {
    return;
  }
}
export function savedTab(state: ViewState = {}, title = 'Nouvel onglet'): SavedTab {
  return { id: randomUUID(), title, pinned: false, revision: 0, state };
}
export class TabSession {
  windows: SavedTabWindow[] = [];
  closed: SavedTab[] = [];
  private timer?: NodeJS.Timeout;
  private pending = Promise.resolve();
  private frozen = false;
  private readonly file: string;
  private readonly states: string;
  private written = new Map<string, ViewState>();
  constructor(
    root: string,
    private readonly report: (error: unknown) => void,
  ) {
    this.file = path.join(root, 'tabs.json');
    this.states = path.join(root, 'tab-views');
  }
  recovery?: { directory: string; index: boolean; lost: number; readOnly: boolean };

  private async preserve(index: boolean, file?: string) {
    const recovery = (this.recovery ??= {
      directory: path.join(path.dirname(this.file), 'tab-recovery', randomUUID()),
      index,
      lost: 0,
      readOnly: false,
    });
    if (!index) recovery.lost++;
    if (recovery.readOnly) return;
    try {
      await mkdir(recovery.directory, { recursive: true, mode: 0o700 });
      // Keep the mapping between view IDs and windows, even for an unreadable index.
      await copyFile(this.file, path.join(recovery.directory, 'tabs.json')).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        },
      );
      const source = index ? this.states : file;
      if (source)
        await rename(source, path.join(recovery.directory, path.basename(source))).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
          },
        );
    } catch (error) {
      // Never let a failed backup be followed by cleanup of the user's originals.
      recovery.readOnly = true;
      this.report(error);
    }
  }

  async load() {
    let data: Record<string, unknown>;
    try {
      data = await readJson(this.file, true);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        const views = await readdir(this.states).catch((e: NodeJS.ErrnoException) =>
          e.code === 'ENOENT' ? [] : ['?'],
        );
        if (!views.length) return;
      }
      await this.preserve(true);
      return;
    }
    if (
      ![1, 2].includes(data.version as number) ||
      !Array.isArray(data.windows) ||
      data.windows.some(
        (w) =>
          !w ||
          !Array.isArray(w.tabs) ||
          w.tabs.some(
            (item: SavedTab) =>
              !item || typeof item.id !== 'string' || !/^[\w-]{1,80}$/.test(item.id),
          ),
      )
    ) {
      await this.preserve(true);
      return;
    }
    const seen = new Set<string>();
    for (const raw of data.windows.slice(0, 8)) {
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tabs)) continue;
      const tabs: SavedTab[] = [];
      for (const item of raw.tabs) {
        if (seen.size >= tabLimit || !item || typeof item !== 'object') break;
        if (typeof item.id !== 'string' || !/^[\w-]{1,80}$/.test(item.id) || seen.has(item.id))
          continue;
        const file = data.version === 2 ? path.join(this.states, item.id + '.json') : undefined;
        let state: ViewState | undefined;
        try {
          state = validViewState(file ? await readJson(file, true) : item.state);
        } catch {
          /* Missing or torn view. Preserve it and continue with the other tabs. */
        }
        if (!state) {
          await this.preserve(false, file);
          continue;
        }
        if (data.version === 2) this.written.set(item.id, state);
        seen.add(item.id);
        tabs.push({
          id: item.id,
          title: typeof item.title === 'string' ? item.title.slice(0, 120) : 'KerAI',
          pinned: item.pinned === true,
          revision: 0,
          state,
        });
      }
      if (!tabs.length) continue;
      const b = raw.bounds;
      const bounds =
        b && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k]))
          ? {
              x: Math.round(b.x),
              y: Math.round(b.y),
              width: Math.round(Math.min(5000, Math.max(820, b.width))),
              height: Math.round(Math.min(3000, Math.max(560, b.height))),
            }
          : undefined;
      this.windows.push({
        id: randomUUID(),
        activeId: tabs.some((t) => t.id === raw.activeId) ? raw.activeId : tabs[0].id,
        tabs,
        bounds,
      });
    }
  }
  changed() {
    if (this.frozen) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 250);
  }
  private save() {
    clearTimeout(this.timer);
    if (this.recovery?.readOnly) return;
    this.timer = undefined;
    // Store large attachment drafts independently: several legal view states can exceed
    // the JSON file limit when combined. State objects are replaced, never mutated by IPC.
    const tabs = this.windows
      .flatMap((window) => window.tabs)
      .map((tab) => ({ id: tab.id, state: tab.state }));
    const snapshot = structuredClone({
      version: 2,
      windows: this.windows.map((window) => ({
        ...window,
        tabs: window.tabs.map(({ state: _state, ...tab }) => tab),
      })),
    });
    this.pending = this.pending
      .catch(() => undefined)
      .then(async () => {
        for (const tab of tabs) {
          if (this.written.get(tab.id) === tab.state) continue;
          await writeJson(path.join(this.states, tab.id + '.json'), tab.state);
          this.written.set(tab.id, tab.state);
        }
        await writeJson(this.file, snapshot);
        const active = new Set(tabs.map((tab) => tab.id + '.json'));
        for (const name of await readdir(this.states).catch(() => [] as string[])) {
          if (/^[\w-]{1,80}\.json$/.test(name) && !active.has(name)) {
            await rm(path.join(this.states, name), { force: true });
            this.written.delete(name.slice(0, -5));
          }
        }
      });
    void this.pending.catch(this.report);
  }
  async freeze() {
    this.save();
    this.frozen = true;
    try {
      await this.pending;
    } catch (error) {
      this.frozen = false;
      throw error;
    }
  }
  async flush() {
    if (this.timer) this.save();
    await this.pending;
  }
}
