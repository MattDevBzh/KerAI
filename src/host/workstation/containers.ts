import { createHash } from 'node:crypto';
import path from 'node:path';
import { canonicalExecutable, executableOnPath } from '../../desktop/tools';
import type {
  ContainerEngine,
  ContainerPreference,
  DevContainer,
  WorkstationSnapshot,
} from '../../shared/workstation';
import { run } from './system';

type Snapshot = WorkstationSnapshot['docker'];
export interface ContainerProbe {
  snapshot: Snapshot;
  executable: string;
  args: string[];
}
export const containerLabel = (engine?: ContainerEngine) =>
  engine === 'podman' ? 'Podman' : 'Docker';
export function containerEnvironment(source = process.env) {
  const env = { ...source };
  for (const key of [
    'DOCKER_HOST',
    'DOCKER_CONTEXT',
    'DOCKER_TLS_VERIFY',
    'DOCKER_CERT_PATH',
    'CONTAINER_HOST',
    'CONTAINER_CONNECTION',
    'CONTAINER_SSHKEY',
  ])
    delete env[key];
  return env;
}
async function executable(engine: ContainerEngine) {
  const found = await executableOnPath(engine);
  if (found) return found;
  const candidates =
    process.platform === 'win32'
      ? engine === 'podman'
        ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'RedHat/Podman/podman.exe')]
        : [
            path.join(
              process.env.ProgramFiles || 'C:\\Program Files',
              'Docker/Docker/resources/bin/docker.exe',
            ),
          ]
      : engine === 'podman'
        ? ['/opt/podman/bin/podman', '/opt/homebrew/bin/podman', '/usr/local/bin/podman']
        : ['/usr/local/bin/docker', '/opt/homebrew/bin/docker'];
  for (const candidate of candidates) {
    const resolved = await canonicalExecutable(candidate).catch(() => undefined);
    if (resolved) return resolved;
  }
}
const text = (value: unknown) => (typeof value === 'string' ? value : String(value ?? ''));
export function parseContainers(output: string): DevContainer[] {
  const clean = output.trim();
  if (!clean) return [];
  const rows: Record<string, unknown>[] = clean.startsWith('[')
    ? JSON.parse(clean)
    : clean
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
  return rows
    .map((raw) => {
      const row = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), v]));
      const labels =
        typeof row.labels === 'string'
          ? Object.fromEntries(
              row.labels
                .split(',')
                .filter((v) => v.includes('='))
                .map((v) => {
                  const i = v.indexOf('=');
                  return [v.slice(0, i), v.slice(i + 1)];
                }),
            )
          : row.labels && typeof row.labels === 'object'
            ? (row.labels as Record<string, unknown>)
            : {};
      const ports = Array.isArray(row.ports)
        ? row.ports
            .map((p: Record<string, unknown>) => {
              const port = Object.fromEntries(
                Object.entries(p).map(([k, v]) => [k.replaceAll('_', '').toLowerCase(), v]),
              );
              const host = port.hostip || '0.0.0.0';
              return `${port.hostport ? host + ':' + port.hostport + '→' : ''}${port.containerport || ''}/${port.protocol || 'tcp'}`;
            })
            .join(', ')
        : text(row.ports);
      return {
        id: text(row.id),
        name: Array.isArray(row.names) ? row.names.map(text).join(', ') : text(row.names),
        image: text(row.image || row.imagename),
        state: text(row.state).toLowerCase(),
        status: text(row.status),
        ports,
        composeProject: text(
          labels['com.docker.compose.project'] || labels['io.podman.compose.project'],
        ),
        composeService: text(
          labels['com.docker.compose.service'] || labels['io.podman.compose.service'],
        ),
      };
    })
    .filter((c) => /^[a-f0-9]{64}$/.test(c.id));
}
interface Dependencies {
  run: typeof run;
  executable: typeof executable;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
}
export async function inspectContainerEngine(
  engine: ContainerEngine,
  options: Partial<Dependencies> = {},
): Promise<ContainerProbe> {
  const deps: Dependencies = {
    run,
    executable,
    env: process.env,
    platform: process.platform,
    ...options,
  };
  const fallback: ContainerProbe = {
    snapshot: { engine, available: false, context: '', local: false, containers: [] },
    executable: '',
    args: [],
  };
  try {
    const exe = await deps.executable(engine);
    if (!exe)
      throw Error(
        `${containerLabel(engine)} introuvable. Installe son outil de ligne de commande.`,
      );
    const env = containerEnvironment(deps.env);
    const call = (args: string[]) => deps.run(exe, args, undefined, env);
    let context = '',
      endpoint = '',
      args: string[] = [];
    if (engine === 'docker') {
      if (deps.env.DOCKER_HOST && !deps.env.DOCKER_CONTEXT)
        throw Error('DOCKER_HOST est défini. Choisis un contexte Docker local explicite.');
      context = deps.env.DOCKER_CONTEXT || (await call(['context', 'show'])).trim();
      endpoint = (
        await call(['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'])
      ).trim();
      if (!/^(unix|npipe):\/\//.test(endpoint))
        throw Error('Contexte distant : pilotage désactivé dans le Poste de dev local.');
      args = ['--context', context];
    } else if (
      deps.platform === 'linux' &&
      !deps.env.CONTAINER_CONNECTION &&
      !deps.env.CONTAINER_HOST
    ) {
      context = 'local';
      endpoint = 'local';
      args = ['--remote=false'];
    } else {
      const connections = JSON.parse(
        await call(['system', 'connection', 'list', '--format', 'json']),
      ) as {
        Name: string;
        URI: string;
        Identity?: string;
        Default?: boolean;
        IsMachine?: boolean;
      }[];
      const connection = deps.env.CONTAINER_CONNECTION
        ? connections.find((c) => c.Name === deps.env.CONTAINER_CONNECTION)
        : deps.env.CONTAINER_HOST
          ? connections.find((c) => c.URI === deps.env.CONTAINER_HOST)
          : connections.find((c) => c.Default);
      endpoint =
        deps.env.CONTAINER_HOST && !deps.env.CONTAINER_CONNECTION
          ? deps.env.CONTAINER_HOST
          : connection?.URI || '';
      context = connection?.Name || (endpoint ? 'socket local' : '');
      if (!endpoint)
        throw Error(
          'Aucune connexion Podman. Démarre ta machine dans Podman Desktop, puis actualise.',
        );
      const uri = new URL(endpoint);
      let local = uri.protocol === 'unix:' && !uri.hostname && uri.pathname.startsWith('/');
      if (
        uri.protocol === 'ssh:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname) &&
        connection
      ) {
        local = connection.IsMachine === true;
        if (!local) {
          // Older Podman releases do not expose IsMachine. Match the VM SSH port instead.
          const machines = JSON.parse(await call(['machine', 'list', '--format', 'json'])) as {
            Name: string;
          }[];
          const machine = machines.find(
            (m) => connection.Name === m.Name || connection.Name === m.Name + '-root',
          );
          if (machine) {
            const inspected = JSON.parse(await call(['machine', 'inspect', machine.Name])) as {
              SSHConfig?: { Port?: number; IdentityPath?: string };
            }[];
            local = String(inspected[0]?.SSHConfig?.Port) === uri.port && Boolean(uri.port);
          }
        }
      }
      if (!local) throw Error('Connexion Podman distante : sélectionne une machine Podman locale.');
      args = ['--url', endpoint];
      const identity = deps.env.CONTAINER_SSHKEY || connection?.Identity;
      if (identity) args.push('--identity', identity);
    }
    const output = await call([
      ...args,
      'ps',
      '-a',
      '--no-trunc',
      '--format',
      engine === 'podman' ? 'json' : '{{json .}}',
    ]);
    const target = createHash('sha256')
      .update(JSON.stringify([engine, exe, endpoint, args]))
      .digest('hex');
    return {
      executable: exe,
      args,
      snapshot: {
        engine,
        target,
        available: true,
        context,
        local: true,
        containers: parseContainers(output),
      },
    };
  } catch (error) {
    fallback.snapshot.error = `${containerLabel(engine)} indisponible : ${String((error as Error).message).slice(0, 500)}`;
    return fallback;
  }
}
export function selectContainerProbe(preference: ContainerPreference, probes: ContainerProbe[]) {
  if (preference !== 'auto') return probes.find((p) => p.snapshot.engine === preference)!;
  return (
    probes.find((p) => p.snapshot.engine === 'podman' && p.snapshot.available) ||
    probes.find((p) => p.snapshot.available) || {
      ...probes[0],
      snapshot: {
        ...probes[0].snapshot,
        error: probes
          .map((p) => p.snapshot.error)
          .filter(Boolean)
          .join('\n'),
      },
    }
  );
}
export async function probeContainers(preference: ContainerPreference = 'auto') {
  const engines: ContainerEngine[] = preference === 'auto' ? ['podman', 'docker'] : [preference];
  return selectContainerProbe(
    preference,
    await Promise.all(engines.map((engine) => inspectContainerEngine(engine))),
  );
}
export async function containerSnapshot(preference?: ContainerPreference) {
  return (await probeContainers(preference)).snapshot;
}
export function sameContainerTarget(
  snapshot: Snapshot,
  command: { context?: string; engine?: ContainerEngine; target?: string },
) {
  return (
    snapshot.available &&
    snapshot.local &&
    snapshot.context === command.context &&
    (snapshot.engine || 'docker') === (command.engine || 'docker') &&
    (command.target !== undefined
      ? snapshot.target === command.target
      : snapshot.engine !== 'podman')
  );
}
