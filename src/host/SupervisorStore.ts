import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Mission, Phase, SupervisorState } from '../shared/supervisor';
export interface Ledger {
  format: 1;
  revision: number;
  capacity: 1 | 2;
  frozen: boolean;
  missions: Mission[];
  rights: Record<string, { read: boolean; model: boolean }>;
  read: Record<string, string>;
  replies: NonNullable<SupervisorState['replies']>;
}
export const now = () => new Date().toISOString();
export function transition(m: Mission, phase: Phase, reason: string, attempt?: string) {
  m.phase = phase;
  m.changed = now();
  m.reason = reason;
  m.version++;
  m.history.push({
    at: m.changed,
    phase,
    reason,
    attempt,
    version: m.version,
    generation: m.generation,
  });
}
/** A single writer under the cockpit lease. Never publish an intent until its rename succeeds. */
export class SupervisorStore {
  state: Ledger = {
    format: 1,
    capacity: 1,
    revision: 0,
    missions: [],
    rights: {},
    read: {},
    frozen: false,
    replies: [],
  };
  readOnly?: string;
  private tail = Promise.resolve();
  constructor(readonly folder: string) {}
  get file() {
    return join(this.folder, 'missions-v1.json');
  }
  async load() {
    try {
      const value = JSON.parse(await readFile(this.file, 'utf8')) as Ledger;
      if (
        value.format !== 1 ||
        !Array.isArray(value.missions) ||
        !value.rights ||
        !Array.isArray(value.replies) ||
        !value.read ||
        ![1, 2].includes(value.capacity) ||
        value.missions.some(
          (m) =>
            !m.id ||
            !Array.isArray(m.history) ||
            m.version !== m.history.length ||
            !m.history.every((e, i) => e.version === i + 1) ||
            m.history.at(-1)?.phase !== m.phase,
        )
      )
        throw Error();
      this.state = value;
      if (value.missions.some((m) => ['running', 'creating', 'queued'].includes(m.phase))) {
        await this.change((s) => {
          s.frozen = true;
          for (const m of s.missions) {
            if (m.phase === 'running' || m.phase === 'creating')
              transition(
                m,
                'uncertain',
                'Interruption · contrôler la copie et le reçu avant toute reprise',
              );
            else if (m.phase === 'queued')
              transition(m, 'paused', 'Redémarrage · nouvel accord requis');
          }
        });
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        this.readOnly = 'Journal inconnu ou illisible. Supervision en lecture seule.';
    }
  }
  change(fn: (s: Ledger) => void) {
    const operation = this.tail.then(async () => {
      if (this.readOnly) throw Error(this.readOnly);
      const next = structuredClone(this.state);
      next.replies = next.replies.filter((r) => Date.now() - Date.parse(r.at) < 86400000);
      fn(next);
      next.revision++;
      const file = this.file + '.' + randomUUID();
      try {
        await mkdir(this.folder, { recursive: true });
        await writeFile(file, JSON.stringify(next), { flag: 'wx', mode: 0o600, flush: true });
        await rename(file, this.file);
        this.state = next;
      } catch (e) {
        this.readOnly = 'Sauvegarde impossible. Départs suspendus.';
        throw e;
      }
    });
    this.tail = operation.catch(() => {});
    return operation;
  }
}
