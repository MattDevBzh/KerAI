import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import path from 'node:path';
import type { ApplicationCommand } from './bridge';
import { canonicalDirectory } from './persistence';
import { canonicalExecutable } from './tools';

interface RunningCommand {
  name: string;
  directory: string;
  child: ChildProcess;
  closed: Promise<void>;
  stopping?: Promise<void>;
}

export class ApplicationCommands {
  private running = new Map<string, RunningCommand>();
  constructor(private log: (line: string) => void) {}

  get active() {
    return this.running.size > 0;
  }

  list() {
    return [...this.running].map(([id, run]) => ({ id, name: run.name, directory: run.directory }));
  }

  async start(command: ApplicationCommand, isTrusted: (root: string) => boolean) {
    const directory = canonicalDirectory(command.directory);
    const executable = await canonicalExecutable(command.executable);
    if (!isTrusted(directory)) throw new Error('Approuve ce projet avant de lancer sa commande.');
    if (this.list().some((run) => run.name === command.name && run.directory === directory))
      throw new Error('Cette commande est déjà en cours.');
    const id = randomUUID();
    const child = spawn(executable, command.arguments, {
      cwd: directory,
      windowsHide: true,
      shell: false,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // User-configured tools can be noisy. Keep bounded lines and rate-limit diagnostic samples.
    let sampleCount = 0;
    let sampleTime = Date.now();
    let suppressed = 0;
    const sample = (value: string) => {
      if (Date.now() - sampleTime > 5_000) {
        if (suppressed) this.log(`[${command.name}] ${suppressed} lignes supplémentaires.`);
        sampleCount = suppressed = 0;
        sampleTime = Date.now();
      }
      if (++sampleCount <= 40) this.log(`[${command.name}] ${value}`);
      else suppressed++;
    };
    const consume = (stream: NodeJS.ReadableStream) => {
      const decoder = new StringDecoder();
      let pending = '';
      stream.on('data', (chunk: Buffer) => {
        const parts = (pending + decoder.write(chunk)).split(/\r?\n/);
        pending = parts.pop()!.slice(-8_000);
        for (const part of parts) if (part) sample(part.slice(0, 8_000));
      });
      stream.once('end', () => {
        const final = pending + decoder.end();
        if (final) sample(final.slice(0, 8_000));
      });
    };
    consume(child.stdout);
    consume(child.stderr);
    const closed = new Promise<void>((resolve) => {
      child.once('close', (code, signal) => {
        this.running.delete(id);
        if (suppressed) this.log(`[${command.name}] ${suppressed} lignes supplémentaires.`);
        this.log(`[${command.name}] Arrêt (${code ?? signal ?? 'sans statut'}).`);
        resolve();
      });
    });
    this.running.set(id, { name: command.name, directory, child, closed });
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.on('error', (error) => {
        this.log(`[${command.name}] ${error.message}`);
        reject(error);
      });
    });
    this.log(`[${command.name}] Commande démarrée.`);
  }

  async stop(id: string) {
    const run = this.running.get(id);
    if (!run) return;
    run.stopping ??= this.stopProcess(run).finally(() => {
      run.stopping = undefined;
    });
    await run.stopping;
  }

  private async waitForClose(run: RunningCommand, timeout: number) {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        run.closed.then(() => true),
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), timeout);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async stopProcess(run: RunningCommand) {
    const pid = run.child.pid;
    if (!pid) {
      if (await this.waitForClose(run, 1_500)) return;
    } else if (process.platform === 'win32') {
      const taskkill = path.win32.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'taskkill.exe',
      );
      const terminated = await new Promise<boolean>((resolve) => {
        execFile(
          taskkill,
          ['/pid', String(pid), '/t', '/f'],
          {
            windowsHide: true,
            timeout: 1_500,
            maxBuffer: 128 * 1024,
          },
          (error) => resolve(!error),
        );
      });
      if (await this.waitForClose(run, terminated ? 2_000 : 500)) return;
      // Killing just the launcher can orphan a descendant keeping the application's pipes open.
    } else {
      const terminate = (signal: 'SIGTERM' | 'SIGKILL') => {
        try {
          process.kill(-pid, signal);
        } catch {
          // The entire process group may already be gone.
        }
      };
      terminate('SIGTERM');
      const closed = await this.waitForClose(run, 1_500);
      terminate('SIGKILL');
      if (closed || (await this.waitForClose(run, 2_000))) return;
    }
    throw new Error(
      `Impossible d’arrêter complètement « ${run.name} ». Termine ses processus depuis le gestionnaire du système, puis réessaie.`,
    );
  }

  async dispose() {
    const results = await Promise.allSettled([...this.running.keys()].map((id) => this.stop(id)));
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }
}
