import { execFile, spawn } from 'node:child_process';
import { access, readFile, readdir, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import os from 'node:os';
import { canonicalExecutable, executableOnPath, launchExternal } from '../../desktop/tools';
import type { DevTool, DevContainer } from '../../shared/workstation';
export { launchExternal };
export const run = (
  exe: string,
  args: string[],
  cwd?: string,
  env = process.env,
  timeout = 8000,
  includeStderr = false,
): Promise<string> =>
  new Promise((resolve, reject) =>
    execFile(
      exe,
      args,
      { cwd, env, timeout, maxBuffer: 2 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
      (error, out, err) =>
        error
          ? reject(Error((err || error.message).slice(0, 1000)))
          : resolve(includeStderr ? out + err : out),
    ),
  );
export async function resolveTool(tool: DevTool, configured = ''): Promise<string | undefined> {
  if (tool === 'visualStudio' && process.platform !== 'win32') return undefined;
  if (configured)
    return canonicalExecutable(configured.trim().replace(/^"(.*)"$/, '$1'), true).catch(
      () => undefined,
    );
  const names =
    tool === 'code'
      ? ['code', 'code-insiders']
      : tool === 'visualStudio'
        ? ['devenv']
        : ['GitExtensions', 'gitextensions'];
  for (const name of names) {
    const found = await executableOnPath(name);
    if (found) return found;
  }
  const dirs: string[] = [];
  if (process.platform === 'darwin' && tool === 'code')
    dirs.push(
      '/Applications/Visual Studio Code.app',
      '/Applications/Visual Studio Code - Insiders.app',
    );
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    if (tool === 'code')
      dirs.push(
        path.join(process.env.LOCALAPPDATA || '', 'Programs/Microsoft VS Code/Code.exe'),
        path.join(pf, 'Microsoft VS Code/Code.exe'),
      );
    if (tool === 'gitExtensions')
      dirs.push(
        path.join(pf, 'GitExtensions/GitExtensions.exe'),
        path.join(pf86, 'GitExtensions/GitExtensions.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs/GitExtensions/GitExtensions.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'GitExtensions/GitExtensions.exe'),
      );
    if (tool === 'visualStudio') {
      const vswhere = path.join(pf86, 'Microsoft Visual Studio/Installer/vswhere.exe');
      try {
        const found = (
          await run(vswhere, ['-latest', '-products', '*', '-property', 'productPath'])
        ).trim();
        if (found) dirs.push(found);
      } catch {
        /* Optional installation. */
      }
    }
  }
  for (const candidate of dirs) {
    const found = await canonicalExecutable(candidate, true).catch(() => undefined);
    if (found) return found;
  }
}
export async function commandInvocation(
  exe: string,
  args: string[],
): Promise<{ exe: string; args: string[] }> {
  // Windows .cmd shims cannot be passed to execFile safely. npm has a real JS entry point.
  if (process.platform === 'win32' && /^(npm|npm\.cmd)$/i.test(exe)) {
    const node = await executableOnPath('node');
    if (node) {
      const entry = path.join(path.dirname(node), 'node_modules/npm/bin/npm-cli.js');
      await access(entry);
      return { exe: node, args: [entry, ...args] };
    }
  }
  const found = path.isAbsolute(exe) ? await canonicalExecutable(exe) : await executableOnPath(exe);
  if (!found)
    throw Error(
      `Exécutable introuvable : ${exe}. Installe-le ou indique son chemin absolu dans le service.`,
    );
  return { exe: found, args };
}
export async function projectChild(root: string, relative: string, directory = false) {
  if (relative && path.isAbsolute(relative)) throw Error('Indique un chemin relatif au projet.');
  const canonicalRoot = await realpath(root),
    target = await realpath(path.resolve(root, relative || '.'));
  const rel = path.relative(canonicalRoot, target);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel))
    throw Error('Le chemin doit rester dans le projet.');
  if (directory && !(await stat(target)).isDirectory())
    throw Error('Ce chemin n’est pas un dossier.');
  return target;
}
export function portOpen(port?: number): Promise<'open' | 'closed' | 'unknown'> {
  if (!port) return Promise.resolve('unknown');
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = (value: 'open' | 'closed') => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(700);
    socket.once('connect', () => done('open'));
    socket.once('timeout', () => done('closed'));
    socket.once('error', () => done('closed'));
  });
}
export function localHealthUrl(value: string) {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw Error('La sonde doit viser localhost, 127.0.0.1 ou [::1], sans identifiants.');
  return url;
}
export function health(url: string): Promise<'healthy' | 'unhealthy' | 'unchecked'> {
  if (!url) return Promise.resolve('unchecked');
  const target = localHealthUrl(url);
  return new Promise((resolve) => {
    const request = (target.protocol === 'https:' ? https : http).get(
      target,
      { timeout: 1500 },
      (response) => {
        const ok = (response.statusCode || 0) >= 200 && (response.statusCode || 0) < 300;
        response.destroy();
        resolve(ok ? 'healthy' : 'unhealthy');
      },
    );
    request.once('timeout', () => request.destroy());
    request.once('error', () => resolve('unhealthy'));
  });
}
export async function gitSummary(root: string) {
  try {
    const result = await run(
      'git',
      [
        '--no-optional-locks',
        '-c',
        'core.fsmonitor=false',
        'status',
        '--porcelain=v1',
        '--branch',
        '--untracked-files=normal',
      ],
      root,
    );
    const lines = result.trimEnd().split('\n');
    return {
      branch: lines[0]?.replace(/^## /, '').split('...')[0],
      changes: Math.max(0, lines.length - 1),
    };
  } catch {
    return {};
  }
}
export function dockerEnvironment() {
  const env = { ...process.env };
  delete env.DOCKER_HOST;
  delete env.DOCKER_CONTEXT;
  delete env.DOCKER_TLS_VERIFY;
  delete env.DOCKER_CERT_PATH;
  return env;
}
export async function dockerSnapshot() {
  const fallback = {
    available: false,
    context: '',
    local: false,
    containers: [] as DevContainer[],
  };
  try {
    // Resolve the effective user choice, including DOCKER_HOST, before pinning every operation.
    if (process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT)
      return {
        ...fallback,
        error:
          'DOCKER_HOST est défini. Choisis un contexte Docker local explicite pour piloter les conteneurs.',
      };
    const context = process.env.DOCKER_CONTEXT || (await run('docker', ['context', 'show'])).trim();
    const env = dockerEnvironment();
    const endpoint = (
      await run(
        'docker',
        ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'],
        undefined,
        env,
      )
    ).trim();
    const local = /^(unix|npipe):\/\//.test(endpoint);
    if (!local)
      return {
        ...fallback,
        context,
        error: 'Contexte distant : pilotage désactivé dans le Poste de dev local.',
      };
    const output = await run(
      'docker',
      ['--context', context, 'ps', '-a', '--no-trunc', '--format', '{{json .}}'],
      undefined,
      env,
    );
    const containers = output
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const row = JSON.parse(line) as Record<string, string>;
        const labels = Object.fromEntries(
          (row.Labels || '').split(',').map((p) => {
            const i = p.indexOf('=');
            return [p.slice(0, i), p.slice(i + 1)];
          }),
        );
        return {
          id: row.ID,
          name: row.Names,
          image: row.Image,
          state: row.State,
          status: row.Status,
          ports: row.Ports,
          composeProject: labels['com.docker.compose.project'] || '',
          composeService: labels['com.docker.compose.service'] || '',
        };
      });
    return { available: true, context, local, containers };
  } catch (error) {
    return {
      ...fallback,
      error: `Docker indisponible : ${String((error as Error).message).slice(0, 400)}`,
    };
  }
}
export async function openTerminal(root: string) {
  if (process.platform === 'darwin')
    return launchExternal('/System/Applications/Utilities/Terminal.app', [root]);
  const exe = await executableOnPath(process.platform === 'win32' ? 'wt' : 'x-terminal-emulator');
  if (!exe)
    throw Error(
      'Terminal introuvable. Installe Windows Terminal ou configure un terminal système.',
    );
  const child = spawn(exe, process.platform === 'win32' ? ['-d', root] : [], {
    cwd: root,
    detached: true,
    stdio: 'ignore',
    shell: false,
  });
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
export const presenceDirectory = () =>
  process.env.KERAI_EDITOR_PRESENCE_DIR || path.join(os.homedir(), '.kerai', 'editor-presence');
export async function openCodeProjects(): Promise<Set<string>> {
  const roots = new Set<string>(),
    dir = presenceDirectory();
  for (const file of (await readdir(dir).catch(() => [])).slice(0, 500)) {
    if (!/^[\w-]+\.json$/.test(file)) continue;
    try {
      const info = await stat(path.join(dir, file));
      if (info.size > 64 * 1024) continue;
      const record = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
      if (
        Date.now() - record.at > 45000 ||
        Date.now() - record.at < -5000 ||
        !Number.isInteger(record.pid) ||
        record.pid <= 0
      )
        continue;
      process.kill(record.pid, 0);
      for (const root of record.roots || [])
        if (typeof root === 'string')
          roots.add(process.platform === 'win32' ? root.toLowerCase() : root);
    } catch {
      /* Closed editor, stale heartbeat or unavailable folder. */
    }
  }
  return roots;
}
