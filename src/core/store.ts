import { mapConcurrent } from './mapConcurrent';
import { instructionSchema } from './instructions';
import { nativeCitationSchema } from './sdkSchemas';
import { reviewDefaultsSchema, reviewTargetSchema } from './reviewSchemas';
import {
  navigationContextSnapshotSchema,
  navigationRunSchema,
  navigationCaptureSchema,
  navigationSelectionSchema,
} from './navigationSchemas';
import { proofClaimSchema, proofChecksSchema } from './proofSchemas';
import { taskBoardSchema } from './taskBoard';
import { sessionCanvasSchema } from './canvas';
import { CANVAS_LIMITS } from '../shared/canvas';
import { imagesSchema } from './imageSchemas';
import { reconcileTeam } from './teamComposition';
import { createPairStateSchema } from './pairSchemas';
import { migrateLegacyPairs } from './pairMigration';
import { ticketSourceSnapshotSchema } from './devopsTicketSchemas';
import { mkdir, readFile, rename, open, unlink, readdir, lstat } from 'node:fs/promises';
import {
  nativeActivitySchema,
  nativeExecutionSchema,
  nativeContextLoadSchema,
} from './nativeSchemas';
import {
  digest,
  sessionDirectory,
  readPrivate,
  writePrivate,
  privateFile,
  removePrivate,
} from '../host/SessionFiles';
import { observationSchema, traceInfoSchema, usageSchema } from './observationSchemas';
import { pendingDeletions } from '../host/SessionCleanup';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { chatAccessSchema } from './pairSchemas';
import type { Feature, StudioSettings, MemoryEntry } from '../shared/types';
import { allFeatures } from '../shared/subplans';
import { WorkflowEngine, workflowSchema } from './workflow';
import {
  autopilotStateSchema,
  budgetSchema,
  commentSchema,
  criterionSchema,
  evidenceSchema,
  launchSchema,
  mcpServerSchema,
  memorySchema,
  reviewSchema,
} from './evolutionSchemas';
import { defaultBudget } from './budgets';
import { checkpointSchema, worktreeSchema } from './workspaceSchemas';
import { qualityCommandSchema } from './qualitySchemas';
import { ROAST_LEVELS } from '../shared/roast';

export const defaultSettings: StudioSettings = {
  defaultModel: '',
  timeoutMinutes: 20,
  testCommands: [],
  testPaths: ['tests', 'test', '__tests__'],
  hooks: [],
  mcpServers: [],
  budgetDefaults: structuredClone(defaultBudget),
  modelProfiles: {},
};
const status = z.enum([
  'pending',
  'running',
  'waiting_input',
  'awaiting_review',
  'approved',
  'skipped',
  'failed',
  'cancelled',
  'stale',
  'interrupted',
]);
const artifact = z.object({ name: z.string(), content: z.string(), updatedAt: z.string() });
const editorialVersion = z.object({
  revision: z.number().int().nonnegative(),
  content: z.string(),
  at: z.string(),
  author: z.enum(['agent', 'human']),
  reason: z.string().optional(),
});
const correctionCycle = z.object({
  id: z.string(),
  createdAt: z.string(),
  status: z.enum(['requested', 'running', 'interrupted', 'awaiting_review', 'completed']),
  expectedStateKey: z.string(),
  sourceStepId: z.string(),
  rootStepIds: z.array(z.string()),
  impactedStepIds: z.array(z.string()),
  feedback: z.string(),
  findingIds: z.array(z.string()),
  commentIds: z.array(z.string()),
  initialContext: z.string().optional(),
  artifactContext: z
    .record(
      z.string(),
      z.object({ enabled: z.boolean().optional(), content: z.string().optional() }),
    )
    .optional(),
  snapshot: z.object({
    description: z.string(),
    descriptionRevision: z.number().int().nonnegative(),
    sourceStepId: z.string(),
    sourceAttemptId: z.string(),
    sourceRevision: z.number().int().nonnegative(),
    review: reviewSchema.optional(),
    comments: z.array(commentSchema),
    artifacts: z.array(
      z.object({
        stepId: z.string(),
        stepName: z.string(),
        attemptId: z.string(),
        revision: z.number().int().nonnegative(),
        status: z.string(),
        artifact,
      }),
    ),
  }),
});
const attempt = z.object({
  taskBoard: taskBoardSchema.optional(),
  navigationRequest: z
    .object({
      id: z.string(),
      applicationId: z.string(),
      reason: z.string().max(2000),
      observations: z.string().max(4000),
      createdAt: z.string(),
      navigatorFeatureId: z.string().optional(),
      resolvedJourney: z
        .object({ id: z.string(), revision: z.number().int().positive() })
        .strict()
        .optional(),
    })
    .strict()
    .optional(),
  navigation: navigationContextSnapshotSchema.optional(),
  navigationRuns: z.array(navigationRunSchema).max(200).optional(),
  navigationCaptures: z.array(navigationCaptureSchema).max(200).optional(),
  nativeActivity: z.array(nativeActivitySchema).max(1000).optional(),
  citations: z.array(nativeCitationSchema).max(1000).optional(),
  nativeContextLoads: z.array(nativeContextLoadSchema).max(1000).optional(),
  proofClaims: z.array(proofClaimSchema).max(300).optional(),
  pair: z.lazy(() => pairStateSchema).optional(),
  profileSnapshot: z
    .object({
      agentId: z.string(),
      policy: z.enum(['read-only', 'workspace-write', 'tests']),
      skillIds: z.array(z.string()),
      modelOverride: z.boolean(),
    })
    .optional(),
  agentName: z.string().optional(),
  traceArchive: traceInfoSchema.optional(),
  roastLevel: z.enum(ROAST_LEVELS).optional(),
  artifactVersions: z.array(editorialVersion).optional(),
  descriptionRevision: z.number().int().nonnegative().optional(),
  correctionId: z.string().optional(),
  id: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  status,
  sessionId: z.string().optional(),
  model: z.string().optional(),
  feedback: z.string(),
  logs: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      kind: z.enum(['info', 'tool', 'message', 'warning', 'error', 'usage']),
      message: z.string(),
    }),
  ),
  artifact: artifact.optional(),
  questions: z.array(
    z.object({ id: z.string(), text: z.string(), choices: z.array(z.string()).optional() }),
  ),
  answers: z.record(z.string(), z.string()),
  answerBindings: z
    .record(
      z.string(),
      z.object({
        question: z.object({
          id: z.string(),
          text: z.string(),
          choices: z.array(z.string()).optional(),
        }),
        answer: z.string(),
        origin: z.object({ stepId: z.string(), attemptId: z.string() }),
      }),
    )
    .optional(),
  changedFiles: z.array(z.string()),
  error: z.string().optional(),
  approvedAt: z.string().optional(),
  fileHashes: z.record(z.string(), z.string()).optional(),
  launch: launchSchema.optional(),
  existingChangesBackup: z.string().optional(),
  promptFingerprint: z.string().max(256).optional(),
  correctionLoop: z
    .object({
      contractId: z.string().min(1).max(120),
      workspaceFingerprint: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .strict()
    .optional(),
  promptCharacters: z.number().int().nonnegative().max(5000000).optional(),
  memorySnapshot: z.array(memorySchema).max(256).optional(),
  evidence: z.array(evidenceSchema).max(1000).optional(),
  review: reviewSchema.optional(),
  revision: z.number().int().nonnegative().optional(),
  reviewAcceptance: z
    .object({
      revision: z.number().int().nonnegative(),
      review: reviewSchema.optional(),
      comments: z.array(commentSchema).max(1000),
      proofClaims: z.array(proofClaimSchema).max(300).optional(),
    })
    .strict()
    .optional(),
  approvedBy: z.enum(['human', 'autopilot']).optional(),
  checkpointBeforeId: z.string().uuid().optional(),
  checkpointAfterId: z.string().uuid().optional(),
  usage: usageSchema.optional(),
});
const feature: z.ZodType<Feature> = z
  .object({
    smallChange: z.boolean().optional(),
    workChat: chatAccessSchema.optional(),
    canvases: z.array(sessionCanvasSchema).max(CANVAS_LIMITS.documents).optional(),
    reviewTarget: reviewTargetSchema.optional(),
    navigation: navigationSelectionSchema.optional(),
    navigationInitialCapture: navigationCaptureSchema.optional(),
    parent: z
      .object({ featureId: z.string(), stepId: z.string(), iterationId: z.string() })
      .strict()
      .optional(),
    pendingTeam: z
      .object({
        expectedRevision: z.number().int().nonnegative(),
        steps: z.array(workflowSchema.shape.steps.element),
      })
      .strict()
      .optional(),
    teamHistory: z
      .array(
        z
          .object({
            revision: z.number().int().nonnegative(),
            at: z.string(),
            steps: z.array(workflowSchema.shape.steps.element),
          })
          .strict(),
      )
      .optional(),
    execution: nativeExecutionSchema.optional(),
    proofChecks: proofChecksSchema.optional(),
    id: z.string(),
    optionalRequest: z
      .object({ id: z.string().uuid(), stepId: z.string(), stateKey: z.string().max(5000000) })
      .strict()
      .optional(),
    observations: z.array(observationSchema).optional(),
    traceWarnings: z.array(z.string()).optional(),
    projects: z
      .array(
        z
          .object({
            id: z.string().min(1).max(150),
            name: z.string().min(1).max(100),
            path: z.string().min(1).max(4000),
            branch: z.string(),
            hidden: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1)
      .optional(),
    teamRevision: z.number().int().nonnegative().optional(),
    discussionId: z.string().uuid().optional(),
    instructions: z.array(instructionSchema).max(100).optional(),
    creationRequestId: z.string().uuid().optional(),
    missionBinding: z
      .object({
        schema: z.literal(1),
        id: z.string().uuid(),
        lot: z.string().uuid(),
        owner: z.string().uuid(),
        target: z.string().length(64),
        branch: z.string().min(1),
        head: z.string().min(1),
        version: z.number().int().positive(),
      })
      .strict()
      .optional(),
    ticketSource: ticketSourceSnapshotSchema.optional(),
    teamLockedAt: z.string().optional(),
    descriptionRevision: z.number().int().nonnegative().optional(),
    descriptionVersions: z.array(editorialVersion).optional(),
    corrections: z.array(correctionCycle).optional(),
    activeCorrectionId: z.string().optional(),
    finalValidation: z
      .object({ id: z.string(), at: z.string(), stateKey: z.string(), author: z.literal('human') })
      .optional(),
    title: z.string(),
    description: z.string(),
    images: imagesSchema.optional(),
    workflowId: z.string(),
    workflowName: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    branch: z.string(),
    status: z.enum(['draft', 'running', 'attention', 'awaiting_final_validation', 'completed']),
    activeStepId: z.string(),
    archived: z.boolean().optional(),
    autopilot: autopilotStateSchema.optional(),
    budget: budgetSchema.optional(),
    criteria: z.array(criterionSchema).max(200).optional(),
    reviewComments: z.array(commentSchema).max(1000).optional(),
    worktree: worktreeSchema.optional(),
    checkpoints: z.array(checkpointSchema).max(10000).optional(),
    workspaceFileHashes: z.record(z.string(), z.string()).optional(),
    steps: z.array(
      workflowSchema.shape.steps.element.extend({
        awaitsCorrection: z.boolean().optional(),
        get subplanState(): z.ZodOptional<z.ZodType<import('../shared/subplans').SubplanState>> {
          return z
            .lazy(() =>
              z
                .object({
                  acceptedRevisions: z.array(z.number().int().nonnegative()),
                  paused: z.boolean().optional(),
                  queue: z.array(z.string()).optional(),
                  iterations: z.array(
                    z
                      .object({
                        id: z.string(),
                        number: z.number().int().positive(),
                        taskId: z.string(),
                        title: z.string(),
                        description: z.string(),
                        planRevision: z.number().int().nonnegative(),
                        corrects: z.string().optional(),
                        orchestrationAttemptId: z.string(),
                        cancelled: z.boolean().optional(),
                        requiresRecheck: z.boolean().optional(),
                        recheckAfter: z.number().int().nonnegative().optional(),
                        templateKey: z.string().optional(),
                        feature,
                      })
                      .strict(),
                  ),
                })
                .strict(),
            )
            .optional();
        },
        status,
        attempts: z.array(attempt),
        optionalDecisionHistory: z
          .array(
            z
              .object({
                id: z.string().uuid(),
                action: z.enum(['run', 'skip']),
                at: z.string().datetime(),
                author: z.literal('human'),
              })
              .strict(),
          )
          .optional(),
        optionalDecision: z
          .object({
            id: z.string().uuid(),
            action: z.enum(['run', 'skip']),
            at: z.string().datetime(),
            author: z.literal('human'),
          })
          .strict()
          .optional(),
      }),
    ),
  })
  .superRefine((value, context) => {
    const { steps } = value;
    if (
      steps.some(
        (step) =>
          (step.status === 'skipped' &&
            (!step.optional ||
              step.attempts.some((attempt) => attempt.status === 'running' || attempt.pair?.busy) ||
              step.optionalDecision?.action !== 'skip')) ||
          (step.optionalDecision &&
            (!step.optional ||
              (step.optionalDecision.action === 'skip' && step.status !== 'skipped'))) ||
          step.attempts.some((item) => item.status === 'skipped'),
      )
    )
      context.addIssue({ code: 'custom', message: 'Décision facultative incohérente.' });
    if (
      value.optionalRequest &&
      !steps.some(
        (step) =>
          step.id === value.optionalRequest!.stepId &&
          step.optional &&
          !step.attempts.length &&
          step.status === 'pending' &&
          !step.optionalDecision,
      )
    )
      context.addIssue({ code: 'custom', message: 'Décision attendue incohérente.' });
    if (
      value.projects &&
      (new Set(value.projects.map((project) => project.id)).size !== value.projects.length ||
        new Set(value.projects.map((project) => project.path)).size !== value.projects.length)
    )
      context.addIssue({ code: 'custom', message: 'Projets de session dupliqués.' });
    if ((value.projects?.length ?? 0) > 1 && value.worktree)
      context.addIssue({
        code: 'custom',
        message: 'Le worktree isolé est disponible pour une session à un seul projet.',
      });
    const parsed = workflowSchema.safeParse({
      id: value.workflowId,
      name: value.workflowName,
      description: '',
      icon: '',
      steps: steps.map(
        ({
          status: _status,
          attempts: _attempts,
          subplanState: _subplanState,
          awaitsCorrection: _awaitsCorrection,
          optionalDecision: _decision,
          optionalDecisionHistory: _history,
          ...step
        }) => step,
      ),
    });
    if (steps.length && !parsed.success)
      context.addIssue({ code: 'custom', message: 'Dépendances de session invalides.' });
    if (
      !steps.length &&
      (value.activeStepId ||
        value.status !== 'draft' ||
        value.teamLockedAt ||
        value.autopilot ||
        value.finalValidation)
    )
      context.addIssue({
        code: 'custom',
        message: 'Une feature sans équipe doit rester un brouillon sans exécution.',
      });
    if (steps.length && !steps.some((step) => step.id === value.activeStepId))
      context.addIssue({ code: 'custom', message: 'Étape active inconnue.' });
    if (
      steps.some((step) => !['pending', 'skipped'].includes(step.status) && !step.attempts.length)
    )
      context.addIssue({ code: 'custom', message: 'État sans tentative.' });
    if (
      value.autopilot &&
      [
        ...value.autopilot.checkpoints,
        ...Object.keys(value.autopilot.stepInputs),
        ...(value.autopilot.reviewStepId ? [value.autopilot.reviewStepId] : []),
        ...(value.autopilot.correctionStepId ? [value.autopilot.correctionStepId] : []),
      ].some((id) => !steps.some((step) => step.id === id))
    )
      context.addIssue({
        code: 'custom',
        message: 'Configuration du pilote liée à une étape inconnue.',
      });
    if (value.criteria && new Set(value.criteria.map((c) => c.id)).size !== value.criteria.length)
      context.addIssue({ code: 'custom', message: 'Critères dupliqués.' });
    if (value.worktree && value.worktree.branch !== value.branch)
      context.addIssue({ code: 'custom', message: 'Branche de worktree incohérente.' });
    if (
      value.checkpoints &&
      new Set(value.checkpoints.map((c) => c.id)).size !== value.checkpoints.length
    )
      context.addIssue({ code: 'custom', message: 'Points de restauration dupliqués.' });
    if (
      value.reviewComments?.some(
        (comment) =>
          !steps.some(
            (step) =>
              step.id === comment.stepId &&
              step.attempts.some((attempt) => attempt.id === comment.attemptId),
          ),
      )
    )
      context.addIssue({ code: 'custom', message: 'Commentaire lié à une tentative inconnue.' });
  });
export const settingsSchema = z
  .object({
    instructions: z.array(instructionSchema).max(100).optional(),
    reviewDefaults: reviewDefaultsSchema.optional(),
    traceLimitBytes: z
      .number()
      .int()
      .min(1024 * 1024)
      .max(4 * 1024 ** 3)
      .optional(),
    defaultModel: z.string(),
    timeoutMinutes: z.number().min(1).max(120),
    testCommands: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        command: z.string().min(1),
        args: z.array(z.string()),
        quality: qualityCommandSchema.optional(),
      }),
    ),
    testPaths: z.array(z.string()),
    hooks: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        event: z.enum(['beforeRun', 'afterRun']),
        command: z.string().min(1),
        args: z.array(z.string()),
        enabled: z.boolean(),
      }),
    ),
    mcpServers: z
      .array(mcpServerSchema)
      .max(100)
      .refine(
        (servers) => new Set(servers.map((server) => server.id)).size === servers.length,
        'MCP dupliqués.',
      )
      .optional(),
    budgetDefaults: budgetSchema.optional(),
    modelProfiles: z
      .object({
        economy: z
          .object({ model: z.string().max(200), reasoning: z.string().max(100).optional() })
          .strict()
          .optional(),
        balanced: z
          .object({ model: z.string().max(200), reasoning: z.string().max(100).optional() })
          .strict()
          .optional(),
        quality: z
          .object({ model: z.string().max(200), reasoning: z.string().max(100).optional() })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const pairStateSchema = createPairStateSchema(settingsSchema);
const persistedSchema = z
  .object({
    schemaVersion: z.literal(17),
    features: z.array(feature),
    settings: settingsSchema,
    memory: z
      .array(memorySchema)
      .max(1000)
      .refine(
        (entries) => new Set(entries.map((entry) => entry.id)).size === entries.length,
        'Mémoires dupliquées.',
      ),
  })
  .strict();
export interface PersistedStudio {
  schemaVersion: 17;
  features: Feature[];
  settings: StudioSettings;
  memory: MemoryEntry[];
}
const indexSchema = z
  .object({
    schemaVersion: z.literal(17),
    entries: z
      .array(z.object({ id: z.string(), hash: z.string().regex(/^[a-f0-9]{64}$/) }))
      .refine(
        (entries) => new Set(entries.map((e) => e.id)).size === entries.length,
        'Sessions dupliquées.',
      ),
    settings: settingsSchema,
    memory: z.array(memorySchema),
  })
  .strict();
const queues = new Map<string, Promise<unknown>>();
type SessionVersion = { id: string; hash: string; encoded: string; input: string };
type VerifiedVersion = { path: string; signature: string };
const fileSignature = (stat: Awaited<ReturnType<typeof lstat>>) =>
  `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.nlink}:${stat.mode}`;

/** One process serializes all writes to the same file. Snapshots are captured when save is called. */
export class Store {
  readonly path: string;
  private versions = new Map<string, SessionVersion>();
  private verified = new Map<string, VerifiedVersion>();
  private committed = new Map<string, string>();
  constructor(readonly rootPath: string) {
    this.path = join(resolve(rootPath), 'state.json');
  }
  private async readFragment(entry: { id: string; hash: string }, version: number) {
    const encoded = await readPrivate(
      this.rootPath,
      `${sessionDirectory(entry.id)}/state-${entry.hash}.json`,
    );
    if (digest(encoded) !== entry.hash) throw new Error('Session altérée : empreinte invalide.');
    const decoded = JSON.parse(encoded);
    const item = feature.parse(
      version < 7 ? await migrateLegacyPairs(decoded, this.rootPath) : decoded,
    ) as Feature;
    if (item.id !== entry.id) throw new Error('Identité de session incohérente.');
    return item;
  }

  /** Isolated v17 reader. Never load a partial workflow, migrate, repair or save it. */
  async inspectArchive(selectedId?: string): Promise<import('../shared/projects').ProjectArchive> {
    await queues.get(this.path)?.catch(() => undefined);
    await lstat(this.path);
    const index = indexSchema.parse(JSON.parse(await readPrivate(this.rootPath, 'state.json')));
    const deleted = new Set((await pendingDeletions(this.rootPath)).map((d) => d.featureId));
    const result: import('../shared/projects').ProjectArchive = { readable: [], unreadable: [] };
    for (const entry of index.entries) {
      if (deleted.has(entry.id) || (selectedId !== undefined && entry.id !== selectedId)) continue;
      try {
        const item = await this.readFragment(entry, 17);
        validateFeatureTree([item]);
        const tree = allFeatures([item]);
        if (tree.some((f) => deleted.has(f.id))) continue;
        result.readable.push({ id: item.id, title: item.title, updatedAt: item.updatedAt });
        if (selectedId !== undefined) {
          let remaining = 250000;
          const excerpts = [item.title, item.description];
          for (const node of tree)
            for (const step of node.steps) {
              if (remaining <= 0) break;
              const latest = step.attempts.at(-1);
              const section = `## ${node.title} / ${step.name}
${latest?.artifact?.content ?? latest?.error ?? 'Aucun livrable enregistré.'}`;
              excerpts.push(section.slice(0, remaining));
              remaining -= section.length;
            }
          const text = excerpts.join('\n\n');
          result.preview =
            text.slice(0, 250000) +
            (text.length > 250000 || remaining < 0 ? '\n[Aperçu limité à 250 000 caractères]' : '');
        }
      } catch {
        result.unreadable.push(entry.id);
      }
    }
    return result;
  }

  // Read the same immutable fragments as startup, without touching live caches or
  // interpreting an active run as a crash. Queue the read so cleanup cannot unlink
  // a fragment between the index read and its verification.
  inspectFeatures(): Promise<Feature[]> {
    return this.enqueue(async () => {
      try {
        await lstat(this.path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      }
      const index = indexSchema.parse(JSON.parse(await readPrivate(this.rootPath, 'state.json')));
      const features = await this.readFeatures(index.entries, 17);
      validateFeatureTree(features);
      return features;
    });
  }

  private async readFeatures(
    entries: { id: string; hash: string }[],
    version: number,
    deleted?: Set<string>,
  ) {
    const removed =
      deleted ?? new Set((await pendingDeletions(this.rootPath)).map((d) => d.featureId));
    const active = entries.filter((entry) => !removed.has(entry.id));
    return mapConcurrent(active, 8, (entry) => this.readFragment(entry, version));
  }

  load(): Promise<PersistedStudio> {
    return this.enqueue(() => this.recover());
  }

  /** Startup only, under the cockpit lease and the per-index queue. */
  private async recover(): Promise<PersistedStudio> {
    this.versions.clear();
    this.verified.clear();
    this.committed.clear();
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(this.path, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        return {
          schemaVersion: 17,
          features: [],
          settings: structuredClone(defaultSettings),
          memory: [],
        };
      throw new Error(`Stockage illisible, original conservé : ${(error as Error).message}`);
    }
    if (!raw || typeof raw !== 'object' || !('schemaVersion' in raw))
      throw new Error('Version de stockage absente.');
    const version = (raw as { schemaVersion: unknown }).schemaVersion;
    if (
      version !== 0 &&
      version !== 1 &&
      version !== 2 &&
      version !== 3 &&
      version !== 4 &&
      version !== 5 &&
      version !== 6 &&
      version !== 7 &&
      version !== 8 &&
      version !== 9 &&
      version !== 10 &&
      version !== 11 &&
      version !== 12 &&
      version !== 13 &&
      version !== 14 &&
      version !== 15 &&
      version !== 16 &&
      version !== 17
    )
      throw new Error(`Version de stockage inconnue : ${String(version)}. Original conservé.`);
    const migration = version !== 17;
    let state: PersistedStudio;
    if (version >= 5) {
      const index = indexSchema.parse({ ...(raw as object), schemaVersion: 17 });
      const deleted = new Set((await pendingDeletions(this.rootPath)).map((d) => d.featureId));
      const features = await this.readFeatures(index.entries, version, deleted);
      state = {
        schemaVersion: 17,
        features,
        settings: migration
          ? settingsSchema.parse({ ...structuredClone(defaultSettings), ...index.settings })
          : index.settings,
        memory: persistedSchema.shape.memory.parse(
          index.memory.filter((m) => !m.source || !deleted.has(m.source.featureId)),
        ),
      };
    } else {
      const old = raw as {
        features?: unknown;
        settings?: Partial<StudioSettings>;
        memory?: unknown;
      };
      state = persistedSchema.parse({
        schemaVersion: 17,
        features: old.features ?? [],
        settings: { ...structuredClone(defaultSettings), ...old.settings },
        memory: old.memory ?? [],
      }) as PersistedStudio;
    }
    const tree = validateFeatureTree(state.features);
    let recovered = false;
    for (const item of tree)
      for (const review of item.observations ?? []) {
        if (review.status === 'running') {
          recovered = true;
          review.status = 'interrupted';
          review.finishedAt = new Date().toISOString();
          review.coverage.complete = false;
          review.error = 'Analyse interrompue ; relance manuelle requise.';
          for (const call of review.calls)
            if (call.status === 'running') call.status = 'interrupted';
        }
      }
    const engine = new WorkflowEngine(state.features);
    for (const item of tree) {
      if (item.status === 'completed' && !item.finalValidation) {
        engine.refreshFeatureStatus(item.id);
        recovered = true;
      }
      if (
        item.autopilot &&
        (item.autopilot.status === 'running' || item.autopilot.resumeAfterInteraction)
      ) {
        item.autopilot.status = 'paused';
        item.autopilot.resumeAfterInteraction = undefined;
        item.autopilot.reason =
          'Pilote interrompu : reprise humaine explicite requise après redémarrage.';
        item.autopilot.updatedAt = new Date().toISOString();
        recovered = true;
      }
      for (const step of item.steps)
        if (step.status === 'running') {
          engine.interruptRun(item.id, step.id);
          for (const activity of step.attempts.at(-1)?.nativeActivity ?? [])
            if (activity.status === 'running') {
              activity.status = 'interrupted';
              activity.finishedAt = new Date().toISOString();
            }
          const pair = step.attempts.at(-1)?.pair;
          if (pair) {
            pair.phase = 'interrupted';
            pair.busy = false;
            pair.mode = pair.nativeConversation ? (pair.requestedMode ?? pair.mode) : 'pair';
            delete pair.requestedMode;
            pair.pauseRequested = false;
            pair.version++;
            pair.error = 'Échange interrompu à la fermeture. Reprends explicitement le travail.';
            for (const message of pair.messages) {
              if (message.status === 'streaming') message.status = 'interrupted';
              if (message.delivery === 'sent') message.delivery = 'uncertain';
            }
          }
          recovered = true;
        }
    }
    for (const item of tree)
      if (item.pendingTeam) {
        reconcileTeam(item, item.pendingTeam.steps);
        engine.refreshFeatureStatus(item.id);
        recovered = true;
      }
    if (migration || recovered)
      await this.prepareSave(state.features, state.settings, state.memory)();
    return state;
  }
  save(
    features: Feature[],
    settings: StudioSettings,
    memory: MemoryEntry[] = [],
    changedFeatureIds?: ReadonlySet<string>,
  ): Promise<void> {
    return this.enqueue(this.prepareSave(features, settings, memory, changedFeatureIds));
  }

  private prepareSave(
    features: Feature[],
    settings: StudioSettings,
    memory: MemoryEntry[],
    changedFeatureIds?: ReadonlySet<string>,
  ) {
    validateFeatureTree(features);
    if (new Set(features.map((item) => item.id)).size !== features.length)
      throw new Error('Sessions dupliquées.');
    // Streaming callers supply dirty root IDs. Ordinary callers remain safe with mutable
    // objects: compare their contents, never updatedAt or object identity.
    const versions = features.map((item) => {
      const previous = this.versions.get(item.id);
      if (previous && changedFeatureIds && !changedFeatureIds.has(item.id)) return previous;
      const input = JSON.stringify(item);
      if (previous?.input === input) return previous;
      const encoded = JSON.stringify(feature.parse(item)) + '\n';
      return { id: item.id, input, encoded, hash: digest(encoded) };
    });
    const snapshot = {
      settings: settingsSchema.parse(settings),
      memory: persistedSchema.shape.memory.parse(memory),
    };
    // Capture before asynchronous IO; each queued save owns these immutable strings.
    this.versions = new Map(versions.map((version) => [version.id, version]));
    return async () => {
      const entries = versions.map(({ id, hash }) => ({ id, hash }));
      const pending = [...versions];
      if (versions.length) await privateFile(this.rootPath, 'sessions/placeholder', true);
      // Check metadata for cached immutable versions, rehash any changed file. Loading
      // always verifies every hash. Bounded workers keep large archives off the UI loop.
      const writes = await Promise.allSettled(
        Array.from({ length: Math.min(16, pending.length) }, async () => {
          for (let version; (version = pending.shift()); ) {
            const { id, hash, encoded } = version;
            const fragment = `${sessionDirectory(id)}/state-${hash}.json`;
            const verified = this.verified.get(fragment);
            try {
              if (verified) {
                const [file, directory] = await Promise.all([
                  lstat(verified.path),
                  lstat(dirname(verified.path)),
                ]);
                if (directory.isSymbolicLink() || !directory.isDirectory())
                  throw new Error('Dossier privé invalide.');
                if (fileSignature(file) === verified.signature) continue;
              }
              if (digest(await readPrivate(this.rootPath, fragment)) !== hash)
                throw new Error('État de session altéré.');
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
              await writePrivate(this.rootPath, fragment, encoded);
            }
            const path = await privateFile(this.rootPath, fragment);
            this.verified.set(fragment, { path, signature: fileSignature(await lstat(path)) });
          }
        }),
      );
      const failed = writes.find((result) => result.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
      // Commit the index only after every immutable session version is durable.
      await writePrivate(
        this.rootPath,
        'state.json',
        JSON.stringify({
          schemaVersion: 17,
          entries,
          settings: snapshot.settings,
          memory: snapshot.memory,
        }) + '\n',
      );
      for (const entry of entries) {
        if (this.committed.get(entry.id) === entry.hash) continue;
        const directory = await privateFile(
          this.rootPath,
          `${sessionDirectory(entry.id)}/placeholder`,
        );
        for (const name of await readdir(join(directory, '..'))) {
          if (/^state-[a-f0-9]{64}\.json$/.test(name) && name !== `state-${entry.hash}.json`) {
            this.verified.delete(`${sessionDirectory(entry.id)}/${name}`);
            await removePrivate(this.rootPath, `${sessionDirectory(entry.id)}/${name}`).catch(
              () => undefined,
            );
          }
        }
      }
      this.committed = new Map(entries.map(({ id, hash }) => [id, hash]));
      const currentFiles = new Set(
        entries.map(({ id, hash }) => `${sessionDirectory(id)}/state-${hash}.json`),
      );
      for (const fragment of this.verified.keys())
        if (!currentFiles.has(fragment)) this.verified.delete(fragment);
    };
  }

  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    const previous = queues.get(this.path) ?? Promise.resolve();
    const work = previous.catch(() => undefined).then(action);
    queues.set(this.path, work);
    void work
      .finally(() => {
        if (queues.get(this.path) === work) queues.delete(this.path);
      })
      .catch(() => undefined);
    return work;
  }
}

function validateFeatureTree(roots: Feature[]): Feature[] {
  const flat = allFeatures(roots);
  for (const root of roots)
    if (root.parent) throw new Error('Une sous-équipe ne peut pas devenir une session racine.');
  for (const parent of flat)
    for (const step of parent.steps) {
      const state = step.subplanState;
      if (!state) continue;
      if (!step.subplan) throw new Error('Historique de sous-équipe sans carte sous-plan.');
      if (new Set(state.iterations.map((i) => i.id)).size !== state.iterations.length)
        throw new Error('Identifiants d’itérations dupliqués.');
      if (state.queue?.some((id) => !state.iterations.some((i) => i.id === id)))
        throw new Error('File de sous-tâches incohérente.');
      for (const i of state.iterations) {
        const link = i.feature.parent;
        if (
          link?.featureId !== parent.id ||
          link.stepId !== step.id ||
          link.iterationId !== i.id ||
          !step.attempts.some((a) => a.id === i.orchestrationAttemptId)
        )
          throw new Error('Lien de sous-équipe incohérent.');
        if (
          i.feature.worktree &&
          (i.feature.worktree.path !== parent.worktree?.path ||
            i.feature.worktree.ownerFeatureId !== (parent.worktree.ownerFeatureId ?? parent.id))
        )
          throw new Error('Espace de travail de sous-équipe incohérent.');
      }
    }
  return flat;
}
