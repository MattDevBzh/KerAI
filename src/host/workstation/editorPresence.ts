import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, rename, rm, realpath } from 'node:fs/promises';
import path from 'node:path';
import { presenceDirectory } from './system';
/** A heartbeat proves the workspace currently open in this extension host, not just a process name. */
export function trackEditorPresence(roots: () => readonly string[]) {
  const directory = presenceDirectory(),
    file = path.join(directory, `${process.pid}-${randomUUID()}.json`);
  let closed = false,
    writing: Promise<void> = Promise.resolve();
  const refresh = () => {
    writing = writing
      .catch(() => undefined)
      .then(async () => {
        if (closed) return;
        const canonical = await Promise.all(
          roots().map((root) => realpath(root).catch(() => root)),
        );
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const temporary = file + '.tmp';
        await writeFile(
          temporary,
          JSON.stringify({ at: Date.now(), pid: process.pid, roots: canonical }),
          { mode: 0o600 },
        );
        if (closed) await rm(temporary, { force: true });
        else await rename(temporary, file);
      });
    void writing.catch(() => undefined);
  };
  refresh();
  const timer = setInterval(refresh, 15000);
  timer.unref();
  return {
    refresh,
    dispose() {
      closed = true;
      clearInterval(timer);
      void writing.finally(() => rm(file, { force: true })).catch(() => undefined);
    },
  };
}
