import {
  containerEnvironment,
  containerSnapshot,
  probeContainers,
  sameContainerTarget,
  containerLabel,
} from './workstation/containers';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { HostServices } from '../platform/HostServices';
import type { ProjectCatalog } from './ProjectCatalog';
import { WorkspaceLease } from './WorkspaceLease';
import { workstationConfigSchema } from '../core/workstationSchemas';
import {
  defaultDevProject,
  emptyWorkstationConfig,
  type WorkstationConfig,
  type WorkstationSnapshot,
  type WorkstationMessage,
  type WorkstationResult,
  type WorkstationCommand,
  type LocalServiceConfig,
  type LocalServiceState,
  type DevDiscovery,
  type DevTool,
} from '../shared/workstation';
import {
  commandInvocation,
  gitSummary,
  health,
  launchExternal,
  localHealthUrl,
  openCodeProjects,
  openTerminal,
  portOpen,
  projectChild,
  resolveTool,
  run,
} from './workstation/system';
interface ManagedService {
  child: ChildProcess;
  startedAt: string;
  owners: Set<string>;
  log: string;
  exitCode?: number | null;
  error?: string;
  ended: boolean;
  stopped?: boolean;
}
const MAX_LOG = 2 * 1024 * 1024;
export class WorkstationService {
  private config: WorkstationConfig = structuredClone(emptyWorkstationConfig);
  private processes = new Map<string, ManagedService>();
  private opened = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;
  private loaded = false;
  private file: string;
  constructor(
    private host: HostServices,
    private catalog: ProjectCatalog,
    private send: (result: WorkstationResult) => void,
  ) {
    this.file = path.join(catalog.directory, 'workstation.json');
  }
  get active() {
    return [...this.processes.values()].some((p) => !p.ended);
  }
  private async load() {
    if (this.loaded) return;
    try {
      this.config = workstationConfigSchema.parse(JSON.parse(await readFile(this.file, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw Error('Réglages du Poste de dev illisibles. Le fichier existant est conservé.');
    }
    this.loaded = true;
  }
  private project(id: string) {
    return this.catalog.resolve([id])[0];
  }
  private trusted(id: string) {
    const project = this.project(id);
    if (!this.host.isTrusted(project.path))
      throw Error(
        `Approuve le projet « ${project.name} » avant de lancer une commande ou un outil.`,
      );
    return project;
  }
  private service(id: string) {
    const service = this.config.services.find((s) => s.id === id);
    if (!service) throw Error('Service inconnu.');
    return service;
  }
  async handle(message: WorkstationMessage) {
    const task = this.queue
      .catch(() => undefined)
      .then(async () => {
        if (this.closed) return;
        try {
          await this.load();
          const result = await this.execute(message.command);
          this.send({ type: 'workstationResult', requestId: message.requestId, ...result });
        } catch (error) {
          this.send({
            type: 'workstationResult',
            requestId: message.requestId,
            error: (error as Error).message,
          });
        }
      });
    this.queue = task;
    await task;
  }
  async snapshot(): Promise<WorkstationSnapshot> {
    await this.load();
    const [presence, docker, tools] = await Promise.all([
      openCodeProjects(),
      containerSnapshot(this.config.containerEngine),
      Promise.all(
        (['code', 'visualStudio', 'gitExtensions'] as DevTool[]).map(async (id) => {
          const executable = await resolveTool(id, this.config.tools[id]);
          return {
            id,
            path: executable,
            available: Boolean(executable),
            detail:
              executable ||
              (id === 'visualStudio' && process.platform !== 'win32'
                ? 'Visual Studio est disponible sur Windows.'
                : 'Non détecté · renseigne son chemin dans Outils.'),
          };
        }),
      ),
    ]);
    const projects: WorkstationSnapshot['projects'] = [];
    const catalogProjects = this.catalog.state.projects.filter((p) => !p.hidden);
    for (let i = 0; i < catalogProjects.length; i += 6)
      projects.push(
        ...(await Promise.all(
          catalogProjects.slice(i, i + 6).map(async (project) => {
            const available = await stat(project.path)
              .then((s) => s.isDirectory())
              .catch(() => false);
            const trusted = this.host.isTrusted(project.path);
            const confirmed =
              presence.has(
                process.platform === 'win32' ? project.path.toLowerCase() : project.path,
              ) || Boolean(this.host.editorWorkspaceFolders?.includes(project.path));
            const requested = Date.now() - (this.opened.get(project.id) || 0) < 120000;
            return {
              id: project.id,
              name: project.name,
              path: project.path,
              available,
              trusted,
              ...(available && trusted ? await gitSummary(project.path) : {}),
              editorState: confirmed
                ? ('confirmed' as const)
                : requested
                  ? ('requested' as const)
                  : ('unknown' as const),
              editorDetail: confirmed
                ? 'Ce projet est ouvert dans VS Code, confirmé par l’extension KerAI.'
                : requested
                  ? 'Ouverture demandée. La fenêtre exacte n’est pas encore confirmée.'
                  : 'Présence non confirmée. L’extension KerAI dans VS Code permet de la confirmer ; Visual Studio ne fournit pas de signal ici.',
              settings: this.config.projects[project.id] || structuredClone(defaultDevProject),
            };
          }),
        )),
      );
    const services = await Promise.all(
      this.config.services.map(async (s) => {
        const p = this.processes.get(s.id);
        return {
          id: s.id,
          status: !p
            ? 'stopped'
            : !p.ended
              ? 'running'
              : p.stopped
                ? 'stopped'
                : p.error || p.exitCode
                  ? 'failed'
                  : 'exited',
          pid: !p?.ended ? p?.child.pid : undefined,
          startedAt: p?.startedAt,
          exitCode: p?.exitCode,
          portState: await portOpen(s.port),
          health: await health(s.healthUrl).catch(() => 'unhealthy' as const),
          owners: [...(p?.owners || [])],
        } as LocalServiceState;
      }),
    );
    return {
      config: structuredClone(this.config),
      projects,
      services,
      tools,
      docker,
      refreshedAt: new Date().toISOString(),
    };
  }
  private async save(config: WorkstationConfig) {
    const next = workstationConfigSchema.parse(config);
    for (const service of next.services) {
      this.project(service.projectId);
      if (service.healthUrl) localHealthUrl(service.healthUrl);
    }
    for (const [id, process] of this.processes)
      if (
        !process.ended &&
        JSON.stringify(this.config.services.find((s) => s.id === id)) !==
          JSON.stringify(next.services.find((s) => s.id === id))
      )
        throw Error('Arrête le service avant de modifier sa commande ou de le supprimer.');
    // Active profile ownership is kept stable until its services are stopped.
    if (this.active && JSON.stringify(next.profiles) !== JSON.stringify(this.config.profiles))
      throw Error('Arrête les services en cours avant de modifier les profils.');
    await mkdir(path.dirname(this.file), { recursive: true });
    const lease = new WorkspaceLease(this.file);
    await lease.acquire();
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    try {
      const current = await readFile(this.file, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      });
      if (
        current &&
        JSON.stringify(workstationConfigSchema.parse(JSON.parse(current))) !==
          JSON.stringify(this.config)
      ) {
        this.loaded = false;
        throw Error(
          'Les réglages ont changé dans une autre fenêtre. Actualise puis réapplique tes modifications.',
        );
      }
      await writeFile(temporary, JSON.stringify(next, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      await rename(temporary, this.file);
      this.config = next;
    } finally {
      await rm(temporary, { force: true });
      await lease.release();
    }
  }
  private async start(id: string, owner: string, acquired: string[]) {
    if (this.closed) throw Error('Le Poste de dev est fermé.');
    const service = this.service(id),
      project = this.trusted(service.projectId);
    for (const dep of service.dependencies) await this.start(dep, owner, acquired);
    const previous = this.processes.get(id);
    if (previous && !previous.ended) {
      if (!previous.owners.has(owner)) {
        previous.owners.add(owner);
        acquired.push(id);
      }
      return;
    }
    if (service.port && (await portOpen(service.port)) === 'open')
      throw Error(
        `Le port ${service.port} de « ${service.name} » est déjà occupé par un processus extérieur à KerAI.`,
      );
    const cwd = await projectChild(project.path, service.directory, true);
    const invocation = await commandInvocation(service.executable, service.args);
    const child = spawn(invocation.exe, invocation.args, {
      cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const managed: ManagedService = {
      child,
      startedAt: new Date().toISOString(),
      owners: new Set([owner]),
      log: '',
      ended: false,
    };
    this.processes.set(id, managed);
    acquired.push(id);
    const append = (data: Buffer) => {
      managed.log = (managed.log + data.toString('utf8')).slice(-MAX_LOG);
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    child.once('error', (error) => {
      managed.error = error.message;
      managed.ended = true;
      managed.log += '\n' + error.message;
    });
    child.once('exit', (code) => {
      managed.exitCode = code;
      managed.ended = true;
    });
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    // A configured readiness URL is an explicit dependency gate. Redirects and remote probes are not followed.
    if (service.healthUrl) {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (this.closed || managed.ended)
          throw Error(`« ${service.name} » s’est arrêté avant d’être prêt. Consulte ses logs.`);
        if ((await health(service.healthUrl)) === 'healthy') return;
        await delay(500);
      }
      throw Error(
        `« ${service.name} » ne répond pas à sa sonde. Le lancement du profil a été annulé ; consulte ses logs.`,
      );
    }
    await delay(150);
    if (managed.ended) throw Error(`Échec au démarrage de « ${service.name} ». Consulte ses logs.`);
  }
  private async stop(id: string) {
    const p = this.processes.get(id);
    if (!p || p.ended) return;
    const pid = p.child.pid;
    if (!pid) return;
    if (process.platform === 'win32')
      await run('taskkill', ['/PID', String(pid), '/T', '/F']).catch((error) => {
        if (!p.ended) throw error;
      });
    else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      }
      for (let i = 0; i < 30 && !p.ended; i++) await delay(100);
      if (!p.ended)
        try {
          process.kill(-pid, 'SIGKILL');
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
        }
    }
    for (let i = 0; i < 20 && !p.ended; i++) await delay(100);
    if (!p.ended) throw Error('Le processus n’a pas confirmé son arrêt. Réessaie.');
    p.stopped = true;
    p.owners.clear();
  }
  private async release(owner: string, ids?: string[]) {
    const ordered = ids || [...this.processes.keys()];
    for (const id of [...ordered].reverse()) {
      const p = this.processes.get(id);
      if (!p?.owners.has(owner)) continue;
      p.owners.delete(owner);
      if (!p.owners.size) {
        try {
          await this.stop(id);
        } catch (error) {
          p.owners.add(owner);
          throw error;
        }
      }
    }
  }
  private async launch(ids: string[], owner: string) {
    const acquired: string[] = [];
    try {
      for (const id of ids) await this.start(id, owner, acquired);
    } catch (error) {
      await this.release(owner, acquired);
      throw error;
    }
  }
  private async discover(projectId: string): Promise<DevDiscovery> {
    const project = this.project(projectId),
      targets: string[] = [],
      suggestions: LocalServiceConfig[] = [],
      notes: string[] = [];
    let scanned = 0,
      directories = 0;
    const walk = async (directory: string, depth: number) => {
      if (++directories > 60 || scanned >= 2000) return;
      for (const entry of (
        await readdir(path.join(project.path, directory), { withFileTypes: true })
      ).slice(0, 200)) {
        if (++scanned > 2000) break;
        const relative = path.join(directory, entry.name);
        if (entry.isFile() && /\.(slnx?|code-workspace)$/i.test(entry.name)) targets.push(relative);
        if (
          entry.isDirectory() &&
          depth < 2 &&
          !/^(\.|node_modules$|vendor$|bin$|obj$|dist$|releases$)/.test(entry.name)
        )
          await walk(relative, depth + 1);
      }
    };
    await walk('', 0);
    if (scanned >= 2000 || directories > 60)
      notes.push(
        'Découverte limitée aux premiers dossiers. Tu peux saisir une commande ou une solution manuellement.',
      );
    try {
      const file = path.join(project.path, 'package.json');
      if ((await stat(file)).size > 1024 * 1024) throw Error('package.json trop volumineux');
      const pkg = JSON.parse(await readFile(file, 'utf8'));
      for (const script of ['dev', 'start', 'serve'])
        if (typeof pkg.scripts?.[script] === 'string')
          suggestions.push({
            id: randomUUID(),
            projectId,
            name: `${project.name} · ${script}`,
            executable: 'npm',
            args: ['run', script],
            directory: '',
            healthUrl: '',
            dependencies: [],
          });
      if (pkg.engines?.node) notes.push(`Node attendu : ${String(pkg.engines.node).slice(0, 100)}`);
    } catch {
      /* Optional npm manifest. */
    }
    const files = await readdir(project.path);
    for (const file of files.filter((f) => /\.csproj$/i.test(f)))
      suggestions.push({
        id: randomUUID(),
        projectId,
        name: `${project.name} · .NET`,
        executable: 'dotnet',
        args: ['run', '--project', file],
        directory: '',
        healthUrl: '',
        dependencies: [],
      });
    if (files.some((f) => /^(docker-)?compose.*\.ya?ml$/i.test(f)))
      notes.push(
        'Fichier Compose détecté. Les conteneurs existants sont regroupés par projet dans Conteneurs (Docker ou Podman).',
      );
    return { targets: targets.slice(0, 100), suggestions, notes };
  }
  private async open(command: Extract<WorkstationCommand, { action: 'open' }>) {
    const project = this.trusted(command.projectId),
      settings = this.config.projects[project.id] || defaultDevProject;
    if (command.target === 'url' || command.target === 'swagger') {
      const url = new URL(settings[command.target]);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw Error('URL HTTP(S) sans identifiants requise.');
      if (!this.host.openExternal) throw Error('Ouverture du navigateur indisponible.');
      await this.host.openExternal(url.href);
      return;
    }
    if (command.target === 'terminal') {
      if (this.host.openTerminal) await this.host.openTerminal(project.path);
      else await openTerminal(project.path);
      return;
    }
    if (command.target === 'folder') {
      if (!this.host.revealFolder) throw Error('Explorateur système indisponible.');
      await this.host.revealFolder(project.path);
      return;
    }
    const tool = command.target === 'editor' ? settings.editor : command.target;
    if (tool === 'default') {
      await this.host.openFolder(project.path);
      this.opened.set(project.id, Date.now());
      return;
    }
    const executable = await resolveTool(tool, this.config.tools[tool]);
    if (!executable)
      throw Error(
        `${tool === 'gitExtensions' ? 'Git Extensions' : tool} introuvable. Dans Poste de dev → Outils, indique le chemin complet de l’exécutable${tool === 'gitExtensions' ? ' GitExtensions.exe' : ''}.`,
      );
    if (tool === 'gitExtensions') {
      try {
        await launchExternal(executable, ['browse', project.path], {
          cwd: project.path,
          visible: true,
          observeMs: 2000,
        });
      } catch (error) {
        throw Error(
          'Impossible de lancer Git Extensions pour ' +
            project.name +
            ' : ' +
            (error as Error).message +
            ' Vérifie son chemin dans Outils et essaie de lancer cet exécutable directement.',
        );
      }
      return (
        'Ouverture demandée à Git Extensions pour « ' +
        project.name +
        ' ». Si aucune fenêtre n’apparaît, vérifie Git Extensions dans Outils.'
      );
    }
    const target = settings.target
      ? await projectChild(project.path, settings.target)
      : project.path;
    if (tool === 'visualStudio' && !/\.(slnx?|csproj|vbproj|fsproj)$/i.test(target))
      throw Error(
        'Choisis une solution .sln/.slnx ou un projet .csproj dans les réglages du projet.',
      );
    await launchExternal(executable, [target]);
    this.opened.set(project.id, Date.now());
  }
  private async execute(command: WorkstationCommand): Promise<Partial<WorkstationResult>> {
    if (command.action === 'snapshot') return { snapshot: await this.snapshot() };
    if (command.action === 'save') await this.save(command.config);
    else if (command.action === 'addProjects') {
      const paths = await this.host.showOpenDialog({
        title: 'Ajouter des projets au Poste de dev',
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: true,
      });
      if (paths?.length) await this.catalog.add(paths);
    } else if (command.action === 'trust')
      await this.host.manageTrust(this.project(command.projectId).path);
    else if (command.action === 'discover')
      return { discovery: await this.discover(command.projectId) };
    else if (command.action === 'open') {
      const notice = await this.open(command);
      if (notice) return { notice };
    } else if (command.action === 'profile') {
      const profile = this.config.profiles.find((p) => p.id === command.id);
      if (!profile) throw Error('Profil inconnu.');
      const owner = 'profile:' + profile.id;
      if (command.operation === 'start') await this.launch(profile.serviceIds, owner);
      else await this.release(owner);
    } else if (command.action === 'service') {
      this.service(command.id);
      const owner = 'service:' + command.id,
        p = this.processes.get(command.id);
      if (command.operation !== 'start') {
        if (p && [...p.owners].some((o) => o !== owner))
          throw Error(
            'Ce service est utilisé par un profil ou une dépendance. Arrête les profils concernés pour le libérer.',
          );
        await this.release(owner);
      }
      if (command.operation !== 'stop') await this.launch([command.id], owner);
    } else if (command.action === 'container') {
      const probe = await probeContainers(this.config.containerEngine);
      const docker = probe.snapshot;
      const container = docker.containers.find((c) => c.id === command.id);
      if (!sameContainerTarget(docker, command) || !container)
        throw Error(
          'Le moteur, son contexte ou le conteneur a changé. Actualise avant de réessayer.',
        );
      const approved = await this.host.showWarningMessage(
        `${command.operation === 'stop' ? 'Arrêter' : command.operation === 'restart' ? 'Redémarrer' : 'Démarrer'} le conteneur « ${container.name} » ?`,
        {
          modal: true,
          detail: `Moteur ${containerLabel(docker.engine)} · contexte local : ${docker.context}. Ce conteneur peut être partagé avec des outils extérieurs à KerAI.`,
        },
        'Confirmer',
      );
      if (approved !== 'Confirmer') return { notice: 'Action annulée.' };
      const current = await containerSnapshot(this.config.containerEngine);
      if (
        !sameContainerTarget(current, docker) ||
        !current.containers.some((c) => c.id === command.id)
      )
        throw Error('Le moteur ou son contexte a changé pendant la confirmation.');
      await run(
        probe.executable,
        [...probe.args, command.operation, command.id],
        undefined,
        containerEnvironment(),
        30000,
      );
    } else if (command.action === 'logs') {
      let logs: string;
      if (command.container) {
        const probe = await probeContainers(this.config.containerEngine);
        const docker = probe.snapshot;
        if (
          !sameContainerTarget(docker, command) ||
          !docker.containers.some((c) => c.id === command.id)
        )
          throw Error('Contexte local ou conteneur indisponible. Actualise la liste.');
        logs = await run(
          probe.executable,
          [...probe.args, 'logs', '--tail', '1500', '--timestamps', command.id],
          undefined,
          containerEnvironment(),
          8000,
          true,
        );
      } else {
        this.service(command.id);
        logs =
          this.processes.get(command.id)?.log ||
          'Aucun log capturé. Lance ce service depuis KerAI.';
      }
      if (command.diagnostic) {
        const directory = path.join(this.host.storagePath, 'workstation-logs');
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const target = path.join(directory, command.id + '-' + randomUUID() + '.log'),
          temp = target + '.tmp';
        await writeFile(temp, logs, { mode: 0o600 });
        await rename(temp, target);
        return { logPath: target, notice: 'Instantané des logs prêt pour Diagnostic.' };
      }
      return { logs };
    }
    return { snapshot: await this.snapshot() };
  }
  async dispose() {
    this.closed = true;
    await this.queue.catch(() => undefined);
    await Promise.allSettled([...this.processes.keys()].map((id) => this.stop(id)));
  }
}
