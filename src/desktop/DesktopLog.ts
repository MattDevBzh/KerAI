import { appendFile, mkdir, open, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { redact } from '../host/process';
import type { DesktopSecretStore } from './SecretStore';

export class DesktopLog {
  private buffer: string[] = [];
  private pending = Promise.resolve();
  private readonly file: string;

  constructor(
    root: string,
    private readonly secrets: DesktopSecretStore,
  ) {
    this.file = path.join(root, 'logs', 'kerai.log');
  }

  async load() {
    try {
      const handle = await open(this.file, 'r');
      try {
        const { size } = await handle.stat();
        const length = Math.min(size, 512 * 1024);
        const tail = Buffer.alloc(length);
        const { bytesRead } = await handle.read(tail, 0, length, size - length);
        const lines = tail.subarray(0, bytesRead).toString('utf8').split('\n').filter(Boolean);
        this.buffer = lines.slice(Math.max(size > length ? 1 : 0, lines.length - 500));
      } finally {
        await handle.close();
      }
    } catch {
      // The first launch has no log and read errors leave new diagnostics available.
    }
  }

  filter(input: string) {
    let text = this.secrets.redact(input);
    for (const [key, value] of Object.entries(process.env)) {
      if (value && /token|secret|password|api[-_]?key|authorization/i.test(key))
        text = text.split(value).join('[secret masqué]');
    }
    return redact(text)
      .replace(/(https?:\/\/)[^/@\s]+@/gi, '$1[identifiant masqué]@')
      .replace(
        /([?&](?:[^&#\s=]*(?:token|secret|password|api[-_]?key|signature)|sig|code)=)[^&\s#]*/gi,
        '$1[secret masqué]',
      )
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
  }

  appendLine(input: string) {
    const line = `[${new Date().toISOString()}] ${this.filter(input).slice(0, 8_000)}`;
    this.buffer.push(line);
    if (this.buffer.length > 500) this.buffer.shift();
    this.pending = this.pending
      .then(async () => {
        await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
        if (((await stat(this.file).catch(() => undefined))?.size ?? 0) > 2 * 1024 * 1024) {
          await rm(this.file + '.previous', { force: true });
          await rename(this.file, this.file + '.previous');
        }
        await appendFile(this.file, line + '\n', { mode: 0o600 });
      })
      .catch(() => {
        // I/O failures must leave the session and the in-memory diagnostics available.
      });
  }

  lines() {
    return this.buffer.map((line) => this.filter(line));
  }

  flush() {
    return this.pending;
  }
}
