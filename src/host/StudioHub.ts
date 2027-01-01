import { startupDiagnostics } from './StartupDiagnostics';
import type { ProjectCatalogState } from '../shared/projects';
import { allFeatures } from '../shared/subplans';
import { EventEmitter } from 'node:events';
import type { StudioState } from '../shared/types';
import { immutableSnapshot } from '../shared/stateSnapshots';
import type { ProjectCatalog, StoredProject } from './ProjectCatalog';
import type { StudioService } from './StudioService';
import type { DevOpsController } from './DevOpsController';

export interface HubEntry {
  project?: StoredProject;
  service: StudioService;
  devops: DevOpsController;
}

/** One visible cockpit; each primary project retains its settings and existing session store. */
export class StudioHub extends EventEmitter {
  readonly entries = new Map<string, HubEntry>();
  private loading = new Map<string, Promise<HubEntry>>();
  private activeId = 'empty';
  private errors: string[] = [];
  private statuses: NonNullable<ProjectCatalogState['loading']> = {};
  private background?: Promise<void>;
  private generation = 0;
  private disposing?: Promise<void>;
  private snapshots = new WeakMap<HubEntry, StudioState>();
  private projectFeatures = new WeakMap<
    StudioState['features'][number],
    StudioState['features'][number]
  >();
  constructor(
    readonly catalog: ProjectCatalog,
    private create: (project?: StoredProject) => Promise<HubEntry>,
    private dedicated: boolean,
    private windows: boolean,
  ) {
    super();
  }
  failedToLoad(id: string) {
    return this.statuses[id]?.status === 'error';
  }
  async entry(id?: string): Promise<HubEntry> {
    if (this.disposing) await this.disposing;
    const key = id ?? this.catalog.state.selectedProjectIds[0] ?? 'empty';
    const existing = this.entries.get(key);
    if (existing) return existing;
    const inProgress = this.loading.get(key);
    if (inProgress) return inProgress;
    const project =
      key === 'empty'
        ? undefined
        : this.catalog.state.projects.find((project) => project.id === key);
    if (key !== 'empty' && !project) throw new Error('Projet inconnu.');
    this.statuses[key] = { status: 'loading' };
    this.emitSnapshot(true);
    const work = (async () => {
      if (project) {
        const { realpath } = await import('node:fs/promises');
        if ((await realpath(project.path)) !== project.path)
          throw new Error('Le dossier enregistré a changé.');
      }
      return this.create(project);
    })()
      .then((entry) => {
        this.entries.set(key, entry);
        this.statuses[key] = { status: 'ready' };
        entry.service.globalGuard = (coordinated = false) => {
          const slot = entry.service.supervisorSlot;
          if (slot && !coordinated)
            throw Error(
              'Copie réservée par le superviseur. Suspends le mandat avant une reprise manuelle.',
            );
          if (
            [...this.entries.values()].some(
              (other) =>
                other !== entry &&
                !(
                  coordinated &&
                  slot &&
                  other.service.supervisorSlot &&
                  slot.write !== other.service.supervisorSlot.write
                ) &&
                (other.service.supervisorSlot ||
                  other.service.state.workspaceOperation ||
                  allFeatures(other.service.state.features).some(
                    (feature) => feature.autopilot?.status === 'running',
                  )),
            )
          )
            throw new Error('Attends la fin de l’opération en cours dans le cockpit.');
        };
        entry.service.projectDevOpsKey = (id) => this.entries.get(id)?.service.devopsProjectKey?.();
        entry.service.projectSettings = (id) => this.entries.get(id)?.service.state.settings;
        entry.service.projectResolver = (id) =>
          this.catalog.state.projects.find((project) => project.id === id);
        entry.service.projectInspector = (id, signal) => {
          const target = this.entries.get(id);
          if (!target) throw new Error('Projet Azure DevOps indisponible.');
          target.service.assertTrusted();
          return target.devops.inspector(signal);
        };
        entry.service.on('state', (state: StudioState) => this.publish({ entry, state }));
        return entry;
      })
      .catch((error) => {
        this.statuses[key] = { status: 'error', error: (error as Error).message };
        throw error;
      })
      .finally(() => {
        this.loading.delete(key);
        this.emitSnapshot(true);
      });
    this.loading.set(key, work);
    return work;
  }
  async initialize(): Promise<void> {
    await this.catalog.load();
    this.errors = [];
    for (const project of this.catalog.state.projects)
      this.statuses[project.id] ??= { status: 'pending' };
    if (this.activeId === 'empty')
      this.activeId =
        this.catalog.state.selectedProjectIds[0] ?? this.catalog.state.projects[0]?.id ?? 'empty';
    try {
      await this.entry(this.activeId);
    } catch (error) {
      // Keep the cockpit usable to repair/remove an inaccessible active project.
      this.errors.push((error as Error).message);
      this.activeId = 'empty';
      await this.entry('empty');
    }
    startupDiagnostics.mark('project.active-ready');
    this.emitSnapshot(true);
    if (!this.background) {
      const generation = this.generation;
      const queue = this.catalog.state.projects.filter(
        (p) => !this.entries.has(p.id) && this.statuses[p.id]?.status !== 'error',
      );
      const worker = async () => {
        while (queue.length && generation === this.generation) {
          const project = queue.shift()!;
          try {
            await this.entry(project.id);
          } catch (error) {
            this.errors.push(`${project.name} : ${(error as Error).message}`);
            this.emitSnapshot(true);
          }
        }
      };
      this.background = Promise.all([worker(), worker()])
        .then(() => {
          startupDiagnostics.mark('projects.background-ready');
        })
        .finally(() => {
          this.background = undefined;
          this.emitSnapshot(true);
        });
    }
  }
  async waitForProjects(): Promise<void> {
    await this.background;
  }
  async activateProject(id: string): Promise<HubEntry> {
    const entry = await this.entry(id);
    this.activeId = id;
    this.publish({ entry, state: entry.service.publicationSnapshot() });
    return entry;
  }
  activeProjectId(): string | undefined {
    return this.entries.get(this.activeId)?.project?.id;
  }
  async current(): Promise<HubEntry> {
    return this.entry(this.activeId);
  }
  async activateFeature(id: string): Promise<HubEntry> {
    const owner = () =>
      [...this.entries].find(([, entry]) =>
        allFeatures(entry.service.state.features).some((feature) => feature.id === id),
      );
    let found = owner();
    if (!found) {
      await this.waitForProjects();
      found = owner();
    }
    if (!found)
      throw new Error(
        Object.values(this.statuses).some((s) => s.status === 'error')
          ? 'Certains projets sont indisponibles. Réessaie leur chargement pour retrouver cette session.'
          : 'Session inconnue dans les projets enregistrés.',
      );
    this.activeId = found[0];
    this.publish({ entry: found[1], state: found[1].service.publicationSnapshot() });
    return found[1];
  }
  featureEntry(id: string): HubEntry {
    const matches = [...this.entries.values()].filter((entry) =>
      allFeatures(entry.service.state.features).some((feature) => feature.id === id),
    );
    if (matches.length !== 1)
      throw new Error('Session inconnue ou ambiguë dans les projets enregistrés.');
    return matches[0];
  }
  async select(ids: string[]): Promise<HubEntry> {
    const projects = ids.length ? this.catalog.resolve(ids) : [];
    for (const project of projects) await this.entry(project.id);
    await this.catalog.select(ids);
    this.activeId = ids[0] ?? 'empty';
    const entry = await this.entry(this.activeId);
    this.publish({ entry, state: entry.service.publicationSnapshot() });
    return entry;
  }
  snapshot(): StudioState | undefined {
    return this.composeSnapshot(false);
  }
  private composeSnapshot(reuse: boolean): StudioState | undefined {
    const entry = this.entries.get(this.activeId);
    if (!entry) return undefined;
    // Loading progress changes only catalogue metadata. Cache detached project
    // publications, refresh the activated service, and always honor explicit reads.
    const snapshot = (item: HubEntry): StudioState => {
      let state = reuse ? this.snapshots.get(item) : undefined;
      if (!state) {
        state = item.service.publicationSnapshot();
        immutableSnapshot(state.features);
        this.snapshots.set(item, state);
      }
      return state;
    };
    const active = snapshot(entry);
    const state = { ...active, workspace: { ...active.workspace } };
    if (entry.project)
      state.workspace.name =
        this.catalog.state.projects.find((project) => project.id === entry.project!.id)?.name ??
        entry.project.name;
    state.features = [...this.entries.values()].flatMap((item) =>
      snapshot(item).features.map((feature) => {
        // Older sessions retain the original project store and execution roots.
        if (feature.projects?.length || !item.project) return feature;
        let projected = this.projectFeatures.get(feature);
        if (!projected) {
          projected = immutableSnapshot({
            ...feature,
            projects: [
              {
                id: item.project.id,
                name: item.project.name,
                path: item.project.path,
                branch: feature.branch,
              },
            ],
          });
          this.projectFeatures.set(feature, projected);
        }
        return projected;
      }),
    );
    state.humanRequests = structuredClone(
      [...this.entries.values()].flatMap((item) => item.service.state.humanRequests ?? []),
    );
    state.workspaceOperation = structuredClone(
      [...this.entries.values()].map((item) => item.service.state.workspaceOperation).find(Boolean),
    );
    state.projectCatalog = {
      projects: this.catalog.state.projects.map(
        ({ storagePath: _storagePath, ...project }) => project,
      ),
      selectedProjectIds: [...this.catalog.state.selectedProjectIds],
      dedicated: this.dedicated,
      windows: this.windows,
      activeProjectId: entry.project?.id,
      errors: [...this.errors],
      loading: structuredClone(this.statuses),
      partial: Object.values(this.statuses).some((s) => s.status !== 'ready'),
    };
    return state;
  }
  publish(changed?: { entry: HubEntry; state: StudioState }): void {
    if (changed) this.snapshots.set(changed.entry, changed.state);
    this.emitSnapshot(Boolean(changed));
  }
  private emitSnapshot(reuse: boolean): void {
    const state = this.composeSnapshot(reuse);
    if (state) this.emit('state', state);
  }
  async refreshProfiles(): Promise<void> {
    for (const entry of this.entries.values()) await entry.service.refresh();
  }
  async dispose(): Promise<void> {
    if (this.disposing) return this.disposing;
    this.generation++;
    this.disposing = (async () => {
      await this.background;
      await Promise.allSettled([...this.loading.values()]);
      for (const entry of this.entries.values()) {
        await entry.devops.dispose();
        await entry.service.dispose();
      }
      this.entries.clear();
      this.statuses = {};
      this.activeId = 'empty';
    })().finally(() => {
      this.disposing = undefined;
    });
    return this.disposing;
  }
}
