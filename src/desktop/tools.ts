import { execFile, spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, realpath, stat } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { ApplicationCommand, EditorSettings, SetupSettings } from './bridge';
import { containsPath } from './security';

const localPath = z
  .string()
  .max(4096)
  .refine((value) => !/[\0\r\n]/.test(value), 'Chemin invalide.');
const args = z
  .array(
    z
      .string()
      .max(4096)
      .refine((arg) => !arg.includes('\0')),
  )
  .max(64);
const commandName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((name) => !/[\0\r\n]/.test(name));
const settingsSchema = z.strictObject({
  cliPath: localPath,
  editor: z.strictObject({
    executable: localPath,
    arguments: args,
    folderArguments: args,
    diffArguments: args,
  }),
  commands: z
    .array(
      z.strictObject({
        directory: localPath,
        name: commandName,
        executable: localPath,
        arguments: args,
      }),
    )
    .max(100),
});

export const defaultEditor: EditorSettings = {
  executable: '',
  arguments: ['{path}'],
  folderArguments: ['{root}'],
  diffArguments: [],
};

async function validateAbsolute(candidate: string) {
  if (!path.isAbsolute(candidate) || /[\0\r\n]/.test(candidate))
    throw new Error('Choisis un chemin absolu pour l’exécutable.');
  return realpath(candidate);
}

export async function canonicalExecutable(candidate: string, appBundle = false): Promise<string> {
  const file = await validateAbsolute(candidate);
  const stats = await stat(file);
  if (appBundle && process.platform === 'darwin' && stats.isDirectory() && file.endsWith('.app'))
    return file;
  if (!stats.isFile() || (process.platform === 'win32' && !/\.(exe|com)$/i.test(file)))
    throw new Error('Choisis un exécutable natif. Sur Windows, sélectionne un fichier .exe.');
  await access(file, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
  return file;
}

export async function validateSetup(input: unknown): Promise<SetupSettings> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) throw new Error('Vérifie les chemins, les arguments et les noms indiqués.');
  const { editor, commands, cliPath } = parsed.data;
  const configuredCli = cliPath.trim();
  if (configuredCli && configuredCli !== 'auto') {
    const cli = await validateAbsolute(configuredCli);
    if (!(await stat(cli)).isFile())
      throw new Error('Le chemin Copilot CLI doit désigner un fichier.');
  }
  if (editor.executable) editor.executable = await canonicalExecutable(editor.executable, true);
  const seen = new Set<string>();
  const validatedCommands: ApplicationCommand[] = [];
  for (const command of commands) {
    const directory = await validateAbsolute(command.directory);
    if (!(await stat(directory)).isDirectory())
      throw new Error('Choisis le dossier de projet de chaque commande.');
    const unique = directory + '\0' + command.name;
    if (seen.has(unique)) throw new Error('Deux commandes ont le même nom dans ce projet.');
    seen.add(unique);
    const executable = await canonicalExecutable(command.executable);
    validatedCommands.push({ ...command, directory, executable });
  }
  return { editor, commands: validatedCommands, cliPath: configuredCli || 'auto' };
}

const pathVariable = (env: NodeJS.ProcessEnv, platform = process.platform) =>
  platform === 'win32'
    ? (Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'Path')
    : 'PATH';

export function mergePath(current: string[], platform = process.platform): string[] {
  const flavor = platform === 'win32' ? path.win32 : path.posix;
  const unique = new Set<string>();
  return current.flatMap((part) => {
    const value = part.replace(/^"(.*)"$/, '$1');
    if (!flavor.isAbsolute(value) || /[\0\r\n]/.test(value)) return [];
    const normalized = flavor.normalize(value);
    const key = platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (unique.has(key)) return [];
    unique.add(key);
    return [normalized];
  });
}

async function loginPath() {
  const shell = userInfo().shell;
  if (!shell || !/^\/(?:bin|usr\/bin)\/(?:bash|zsh)$/.test(shell)) return [];
  const marker = 'KERAI_GUI_PATH=';
  return new Promise<string[]>((resolve) => {
    execFile(
      shell,
      ['-ilc', `printf '%s%s%s\\n' '${marker}' "$PATH" '${marker}'`],
      {
        cwd: homedir(),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 1_500,
        maxBuffer: 128 * 1024,
      },
      (error, stdout) => {
        if (error) return resolve([]);
        const start = stdout.lastIndexOf(marker, stdout.lastIndexOf(marker) - 1);
        resolve(
          start < 0
            ? []
            : stdout.slice(start + marker.length, stdout.lastIndexOf(marker)).split(':'),
        );
      },
    );
  });
}

/** GUI launches omit user tool paths on macOS and may predate installers on Windows. */
export async function augmentGuiPath() {
  const key = pathVariable(process.env);
  const current = (process.env[key] ?? '').split(path.delimiter);
  const home = homedir();
  const windows = process.platform === 'win32';
  const standard: string[] = [];
  const add = (root: string | undefined, ...segments: string[]) => {
    if (root && path.isAbsolute(root)) standard.push(path.join(root, ...segments));
  };
  if (windows) {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
      add(root, 'Git', 'cmd');
      add(root, 'GitHub CLI');
      add(root, 'nodejs');
    }
    add(process.env.APPDATA, 'npm');
    add(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links');
    add(process.env.LOCALAPPDATA, 'Programs', 'Git', 'cmd');
  } else if (process.platform === 'darwin') {
    current.push(...(await loginPath().catch(() => [])));
    standard.push(
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/opt/local/bin',
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    );
    add(home, '.local', 'bin');
    add(home, '.volta', 'bin');
    add(home, '.npm-global', 'bin');
    add(home, 'Library', 'pnpm');
  }
  process.env[key] = mergePath([...current, ...standard]).join(path.delimiter);
}

export async function executableOnPath(name: string) {
  const dirs = (process.env[pathVariable(process.env)] ?? '').split(path.delimiter);
  const filename = process.platform === 'win32' ? name + '.exe' : name;
  for (const directory of mergePath(dirs)) {
    try {
      return await canonicalExecutable(path.join(directory, filename));
    } catch {
      /* Fall through to the next directory. */
    }
  }
}

export async function editorInvocation(executable: string, argv: string[]) {
  const command = await canonicalExecutable(executable, true);
  if (process.platform !== 'darwin' || !command.endsWith('.app'))
    return { command, argv, launchServices: false };
  if (argv.every((arg) => path.isAbsolute(arg))) {
    return { command: '/usr/bin/open', argv: ['-a', command, ...argv], launchServices: true };
  }
  // Launch Services sends files to an open app, but editor options need its CLI entry point.
  for (const name of ['code', 'code-insiders', 'cursor', 'codium']) {
    const candidate = path.join(command, 'Contents', 'Resources', 'app', 'bin', name);
    const cli = await canonicalExecutable(candidate).catch(() => undefined);
    if (cli && containsPath(command, cli)) return { command: cli, argv, launchServices: false };
  }
  throw new Error(
    'Choisis l’exécutable de ligne de commande de cet éditeur pour utiliser des options.',
  );
}

export async function launchExternal(
  executable: string,
  argv: string[],
  options: { cwd?: string; visible?: boolean; observeMs?: number } = {},
) {
  const launch = await editorInvocation(executable, argv);
  await new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false,
      details = '';
    const child = spawn(launch.command, launch.argv, {
      cwd: options.cwd ?? homedir(),
      shell: false,
      windowsHide: !options.visible,
      detached: true,
      stdio: options.observeMs ? ['ignore', 'ignore', 'pipe'] : 'ignore',
    });
    child.stderr?.on('data', (chunk) => {
      details = (details + String(chunk)).slice(-2000);
    });
    const done = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.unref();
      (child.stderr as (NodeJS.ReadableStream & { unref?: () => void }) | null)?.unref?.();
      if (error) reject(error);
      else resolve();
    };
    child.once('error', (error) => done(error));
    child.once('exit', (code, signal) => {
      if (code === 0)
        done(); // Single-instance applications may hand off to an existing window.
      else
        done(
          new Error(
            `Le programme s’est arrêté au démarrage (code ${code ?? signal}). ${details.trim()}`,
          ),
        );
    });
    child.once('spawn', () => {
      if (launch.launchServices) return;
      if (options.observeMs) timer = setTimeout(() => done(), options.observeMs);
      else done();
    });
  });
}

export function fillArguments(template: string[], values: Record<string, string>) {
  return template.map((item) =>
    item.replace(
      /\{(path|line|column|root|before|after)\}/g,
      (original, key: string) => values[key] ?? original,
    ),
  );
}
