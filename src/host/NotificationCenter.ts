import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  centerFile,
  centerPreferences,
  changeEntry,
  type CenterCommand,
  type CenterEntry,
  type CenterFile,
  type CenterSource,
  type CenterState,
  type CenterSync,
  type SourceCursor,
} from '../core/notificationCenter';
import { AttentionNotifications } from '../shared/attentionNotifications';
import type { StudioState } from '../shared/types';
import { AzureNotifications, type NotificationReader } from './AzureNotifications';
import { sha256 } from './PolicyEngine';
import type { HostServices } from '../platform/HostServices';

interface Options {
  directory: string;
  readers: (signal: AbortSignal) => NotificationReader[];
  publish: (state: CenterState) => void;
  progress?: (state: CenterSync) => void;
  notify: HostServices['notifyAttention'];
  activate: (id?: string) => void;
  focused: (featureId: string) => boolean;
}
const defaultFile = (): CenterFile => ({
  version: 1,
  entries: [],
  preferences: centerPreferences.parse({}),
  cursors: {},
});
const eventId = (key: string) => sha256('kerai:' + key);

export class NotificationCenter {
  private file: CenterFile = defaultFile();
  private entries = new Map<string, CenterEntry>();
  private pendingInternal = new Map<string, CenterEntry>();
  private tracker = new AttentionNotifications();
  private azure = new AzureNotifications();
  private sources: CenterSource[] = [];
  private running?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private writes = Promise.resolve();
  private writeVersion = 0;
  private started = false;
  private active = false;
  private error?: string;
  private path: string;
  private failures = 0;
  private banners = new Map<string, () => void>();
  constructor(private options: Options) {
    this.path = join(options.directory, 'notifications.json');
  }
  snapshot(): CenterState {
    return {
      entries: [...this.entries.values()],
      preferences: this.file.preferences,
      sources: this.sources,
      syncing: !!this.running,
      error: this.error,
    };
  }
  private publish() {
    this.options.publish(this.snapshot());
  }
  private progress() {
    if (this.options.progress)
      this.options.progress({ syncing: !!this.running, sources: this.sources });
    else this.publish();
  }
  async initialize() {
    if (this.started) return;
    try {
      this.file = centerFile.parse(JSON.parse(await readFile(this.path, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.error = 'Historique des notifications illisible. Le fichier local a été conservé.';
        this.publish();
        return;
      }
      this.file = defaultFile();
    }
    this.entries.clear();
    this.pendingInternal.clear();
    for (const item of this.file.entries) this.put(item);
    this.file.entries = [];
    this.started = true;
    this.error = undefined;
    this.publish();
  }
  // Session updates are frequent. Keep their reconciliation independent of the history size.
  private put(item: CenterEntry) {
    this.entries.set(item.id, item);
    if (item.source === 'kerai' && item.status === 'pending')
      this.pendingInternal.set(item.id, item);
    else this.pendingInternal.delete(item.id);
  }
  private save(changedEntries = true) {
    if (changedEntries) this.publish();
    else this.progress();
    const version = ++this.writeVersion;
    this.writes = this.writes
      .then(async () => {
        if (version !== this.writeVersion) return;
        const snapshot = { ...this.file, entries: [...this.entries.values()] };
        const temp = this.path + '.' + randomUUID() + '.tmp';
        await mkdir(this.options.directory, { recursive: true });
        try {
          await writeFile(temp, JSON.stringify(snapshot), { mode: 0o600, flag: 'wx' });
          await rename(temp, this.path);
          if (this.error) {
            this.error = undefined;
            this.publish();
          }
        } finally {
          await rm(temp, { force: true }).catch(() => {});
        }
      })
      .catch(() => {
        this.error = 'Enregistrement local impossible. Les changements restent en mémoire.';
        this.publish();
      });
  }
  private dismiss(id: string) {
    try {
      this.banners.get(id)?.();
    } catch {
      // The OS may already have closed the banner.
    }
    this.banners.delete(id);
  }
  private announce(items: CenterEntry[]) {
    if (!this.file.preferences.desktop || !items.length || !this.options.notify) return;
    const one = items.length === 1 ? items[0] : undefined;
    const key = one?.id ?? 'batch';
    this.dismiss(key);
    try {
      const handle = this.options.notify({
        title: one
          ? one.source === 'kerai'
            ? one.title
            : one.reference +
              ' · ' +
              (one.kind === 'review'
                ? 'Relecture demandée'
                : one.kind === 'assigned'
                  ? 'Affectation'
                  : 'Mention')
          : items.length + ' nouvelles notifications',
        body: one
          ? one.source === 'kerai'
            ? one.detail
            : [one.project, one.via].filter(Boolean).join(' · ')
          : 'Ouvre la cloche pour les consulter.',
        onActivate: () => this.options.activate(one?.id),
      });
      if (handle) {
        this.banners.set(key, () => handle.dispose());
        if (this.banners.size > 10) this.dismiss(this.banners.keys().next().value!);
      }
    } catch {
      /* Desktop alerts can be unavailable. The persistent inbox remains usable. */
    }
  }
  private resolve(item: CenterEntry, at: string) {
    this.put({
      ...item,
      status: 'validated',
      automatic: true,
      resolvedAt: at,
      seenAt: item.seenAt ?? at,
    });
    this.dismiss(item.id);
  }
  focus(featureId: string) {
    let changed = false;
    for (const item of this.pendingInternal.values()) {
      if (item.kind === 'session' && item.featureId === featureId) {
        this.resolve(item, new Date().toISOString());
        changed = true;
      }
    }
    if (changed) this.save();
  }
  observe(state: StudioState) {
    if (!this.started) return;
    const incoming = new Set(this.tracker.update(state).map((n) => n.id));
    const active = new Set<string>(),
      alerts: CenterEntry[] = [];
    const now = new Date().toISOString();
    let changed = false;
    const pendingCompletions = new Set(
      [...this.pendingInternal.values()]
        .filter((item) => item.kind === 'session')
        .map((item) => item.featureId),
    );
    for (const n of this.tracker.current) {
      if (n.completed && !incoming.has(n.id) && !pendingCompletions.has(n.featureId)) continue;
      const id = eventId(n.id);
      active.add(id);
      if (this.entries.has(id) || (!incoming.has(n.id) && n.completed)) continue;
      const focused = this.options.focused(n.featureId);
      const item: CenterEntry = {
        id,
        source: 'kerai',
        kind: n.completed ? 'session' : 'decision',
        featureId: n.featureId,
        stepId: n.stepId,
        project: n.project?.slice(0, 300),
        title: n.title,
        detail: n.body.slice(0, 2400),
        at: n.at && Number.isFinite(Date.parse(n.at)) ? new Date(n.at).toISOString() : now,
        status: 'pending',
      };
      if (focused && n.completed) this.resolve(item, now);
      else this.put(item);
      if (incoming.has(n.id) && !focused) alerts.push(item);
      changed = true;
    }
    const available = state.projectCatalog?.partial
      ? new Set(state.features.map((f) => f.id))
      : undefined;
    for (const item of this.pendingInternal.values()) {
      if (item.automatic === false || active.has(item.id)) continue;
      if (available && !available.has(item.featureId!)) continue;
      this.resolve(item, now);
      changed = true;
    }
    if (changed) this.save();
    this.announce(alerts);
  }
  async handle(command: CenterCommand) {
    if (!this.started) throw Error(this.error || 'Chargement des notifications en cours.');
    if (command.action === 'focus') return;
    if (command.action === 'sync') return this.sync(true);
    if (command.action === 'settings') {
      const changed =
        this.file.preferences.azure !== command.preferences.azure ||
        this.file.preferences.groups !== command.preferences.groups;
      this.file.preferences = command.preferences;
      if (!command.preferences.desktop) for (const id of this.banners.keys()) this.dismiss(id);
      if (changed) {
        this.running?.abort();
        this.running = undefined;
        this.sources = [];
        this.azure.clear();
      }
      this.save();
      this.schedule(changed ? 100 : undefined);
      return;
    }
    const now = new Date().toISOString();
    if (command.action === 'create') {
      const id = randomUUID();
      this.put({
        id,
        source: 'personal',
        kind: 'task',
        title: command.title,
        detail: '',
        taskTitle: command.title,
        section: command.section,
        note: command.note,
        status: 'todo',
        at: now,
        seenAt: now,
      });
    } else {
      const item = this.entries.get(command.id);
      if (!item) throw Error('Notification introuvable.');
      const updated = changeEntry(item, command, now);
      if (updated === item) return;
      this.put(updated);
      this.dismiss(item.id);
    }
    this.save();
  }
  start() {
    if (this.started && !this.active) {
      this.active = true;
      this.schedule(1500);
    }
  }
  private schedule(delay?: number) {
    clearTimeout(this.timer);
    if (!this.active || !this.file.preferences.azure) return;
    const interval = this.file.preferences.interval * 60000;
    this.timer = setTimeout(
      () => void this.sync(),
      delay ?? Math.min(1800000, interval * 2 ** this.failures),
    );
    this.timer.unref();
  }
  async sync(manual = false) {
    if (this.running || !this.started || !this.file.preferences.azure) return;
    clearTimeout(this.timer);
    const controller = new AbortController();
    this.running = controller;
    const sources: CenterSource[] = [],
      alerts: CenterEntry[] = [];
    let failed = false,
      dirty = false,
      added = false,
      visible = manual || this.sources.length > 0;
    try {
      const unique = new Set<string>();
      const ticketProjects = new Map<string, SourceCursor>();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]);
      const allowed = () => this.options.readers(signal);
      const key = (r: NotificationReader) =>
        r.ops.base + '/' + encodeURIComponent(r.ops.config.repository);
      const readers = allowed();
      visible ||= readers.length > 0;
      if (visible) this.progress();
      for (const source of readers) {
        if (unique.has(key(source))) continue;
        unique.add(key(source));
        if (controller.signal.aborted) return;
        try {
          const result = await this.azure.collect(
            source,
            this.file.preferences,
            this.file.cursors,
            new Date(),
            manual,
            ticketProjects,
          );
          if (controller.signal.aborted) return;
          if (!allowed().some((r) => key(r) === key(source))) continue;
          sources.push(result.state);
          if (!result.state.syncedAt || result.throttled) failed = true;
          if (JSON.stringify(this.file.cursors[result.scope]) !== JSON.stringify(result.cursor)) {
            this.file.cursors[result.scope] = result.cursor;
            dirty = true;
          }
          for (const item of result.entries) {
            if (this.entries.has(item.id)) continue;
            this.put(item);
            added = true;
            if (!result.initial && item.at >= result.cursor.alertSince) alerts.push(item);
          }
          if (result.throttled) break;
        } catch {
          failed = true;
          sources.push({
            name: source.ops.config.project,
            notices: ['Connexion Azure indisponible. Vérifie le jeton et les droits du projet.'],
            groups: [],
            subscriptions: [],
          });
        }
      }
    } catch {
      failed = true;
      sources.push({
        name: 'Azure DevOps',
        notices: ['Impossible de lire les projets connectés.'],
        groups: [],
        subscriptions: [],
      });
    } finally {
      if (this.running === controller) {
        this.running = undefined;
        this.sources = sources;
        this.failures = failed ? Math.min(this.failures + 1, 4) : 0;
        if (dirty || added) this.save(added);
        else if (visible || failed) this.progress();
        this.announce(alerts);
        this.schedule();
      }
    }
  }
  async stop() {
    this.started = this.active = false;
    this.running?.abort();
    this.running = undefined;
    clearTimeout(this.timer);
    this.tracker = new AttentionNotifications();
    this.azure.clear();
    for (const id of this.banners.keys()) this.dismiss(id);
    await this.writes;
  }
}
