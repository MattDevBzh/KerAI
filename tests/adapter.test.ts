import { writePrAdministration } from '../src/host/PrAdministrationWriter';
import { writePullRequest } from '../src/host/PullRequestWriter';
import { defaultPrAdministrationSettings } from '../src/shared/prAdministration';
import { screenshot } from './image-fixture';
import { updateTaskBoard } from '../src/core/taskBoard';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CopilotClient,
  CopilotClientOptions,
  CreateSessionOptions,
  SessionEvent,
  CurrentToolMetadata,
} from '@microsoft/copilot-sdk';
import {
  buildPrompt,
  CopilotCliAdapter,
  parseQuestions,
  parseReview,
} from '../src/host/CopilotCliAdapter';
import type { RunCallbacks, RunInput } from '../src/shared/types';
import { NATIVE_TOOLS, NATIVE_READ_TOOLS } from '../src/host/NativeCopilot';
import { nativeSkillName } from '../src/core/nativeSkills';

function input(): RunInput {
  const attempt = {
    id: 'attempt',
    startedAt: '2026-10-13',
    status: 'running' as const,
    feedback: 'Préciser le comportement',
    logs: [],
    questions: [],
    answers: {},
    changedFiles: [],
  };
  const step = {
    id: 'step',
    name: 'Cadrage',
    description: 'Définir la feature',
    agentId: 'agent',
    policy: 'read-only' as const,
    skills: [],
    maxAttempts: 3,
    artifact: 'spec.md',
    dependsOn: [],
    status: 'running' as const,
    attempts: [attempt],
  };
  return {
    feature: {
      id: 'feature',
      title: 'Recherche',
      description: 'Recherche locale',
      workflowId: 'flow',
      workflowName: 'Flow',
      createdAt: 'date',
      updatedAt: 'date',
      branch: 'main',
      status: 'running',
      activeStepId: 'step',
      steps: [step],
    },
    step,
    attempt,
    agent: {
      id: 'agent',
      name: 'Produit',
      description: 'Cadrer',
      instructions: 'Poser des questions',
      tools: ['read'],
      skills: [],
      path: '',
      source: 'bundled',
    },
    skills: [],
    workspacePath: '/workspace',
    settings: { defaultModel: '', timeoutMinutes: 20, testCommands: [], testPaths: [], hooks: [] },
  };
}
function transport() {
  let config: CreateSessionOptions | undefined;
  let listener: ((event: SessionEvent) => void) | undefined;
  let onSend: () => void = () => {
    emit('assistant.message_delta', { messageId: 'answer', deltaContent: 'Bonjour ' });
    emit('assistant.message_delta', { messageId: 'answer', deltaContent: 'Nora' });
    emit('assistant.usage', { model: 'gpt-real', inputTokens: 8, outputTokens: 3 });
    emit('assistant.message', { messageId: 'answer', content: '# Livrable\nBonjour Nora' });
    emit('session.idle', {});
  };
  let structured = false;
  let structuredReview = false;
  function emit(type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    if (structured && type === 'assistant.message' && typeof data.content === 'string')
      data = {
        ...data,
        content: JSON.stringify({
          content: data.content,
          questions: [],
          review: structuredReview
            ? { verdict: 'pass', summary: 'Fixture review', findings: [] }
            : null,
        }),
      };
    listener?.({
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      parentId: null,
      type,
      data,
      ...extra,
    } as SessionEvent);
  }
  const session = {
    sessionId: 'persistent-session',
    capabilities: { ui: { autoModeRecovery: true } },
    rpc: {
      instructions: { getSources: vi.fn(async () => ({ sources: [] })) },
      managedSettings: {
        get: vi.fn(async () => ({
          failClosed: false,
          clientManaged: true,
          bypassPermissionsDisabled: true,
          settings: config?.policy?.managedSettings,
        })),
      },
      permissions: { configure: vi.fn(async () => ({ success: true })) },
      mcp: {
        startServer: vi.fn(async () => {}),
        listTools: vi.fn(async () => ({
          tools: [
            { name: 'read_story', description: 'Read' },
            { name: 'write_story', description: 'Write' },
          ],
        })),
      },
      tools: {
        initializeAndValidate: vi.fn(async () => ({})),
        getCurrentMetadata: vi.fn(
          async (): Promise<{ tools: CurrentToolMetadata[] }> => ({
            tools: [
              { name: 'studio_read_file', description: 'Read' },
              { name: 'studio_ask_human', description: 'Ask' },
            ],
          }),
        ),
      },
    },
    on: vi.fn((fn: (event: SessionEvent) => void) => {
      listener = fn;
      return () => {
        listener = undefined;
      };
    }),
    send: vi.fn(async (options?: { responseSchema?: unknown }) => {
      structured = Boolean(options?.responseSchema);
      structuredReview = Boolean(
        options?.responseSchema &&
          !(
            options.responseSchema as { shape: { review: { isNullable(): boolean } } }
          ).shape.review.isNullable(),
      );
      onSend();
      return 'user-message';
    }),
    abort: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
  };
  const client = {
    rpc: {
      account: {
        getQuota: vi.fn(async () => ({
          quotaSnapshots: {
            premium_interactions: {
              usedRequests: 123.5,
              entitlementRequests: 1500,
              isUnlimitedEntitlement: false,
              overage: 0,
              overageAllowedWithExhaustedQuota: false,
            },
          },
        })),
        getCurrentAuth: vi.fn(async () => ({
          authInfo: {
            type: 'token',
            token: 'must-never-leave-host',
            copilotUser: { token_based_billing: true },
          },
        })),
      },
    },
    start: vi.fn(async () => {}),
    deleteSession: vi.fn(async () => {}),
    getStatus: vi.fn(async () => ({ version: '1.0.122', protocolVersion: 4 })),
    getAuthStatus: vi.fn(async () => ({ isAuthenticated: true, login: 'nora' })),
    listModels: vi.fn(async () => [
      { id: 'auto', name: 'Auto', capabilities: { supports: { reasoningEffort: false } } },
      {
        id: 'gpt-test',
        name: 'Test',
        capabilities: { supports: { reasoningEffort: true } },
        supportedReasoningEfforts: ['high'],
      },
    ]),
    createSession: vi.fn(async (c: CreateSessionOptions) => {
      config = c;
      return session;
    }),
    resumeSession: vi.fn(async (_id: string, c: CreateSessionOptions) => {
      config = c;
      return session;
    }),
    stop: vi.fn(async () => []),
    forceStop: vi.fn(async () => {}),
  };
  return {
    session,
    client,
    emit,
    get config() {
      return config;
    },
    setOnSend(fn: () => void) {
      onSend = fn;
    },
  };
}

describe('Copilot adapter transport contract (no real prompts)', () => {
  let storage: string;
  let fake: ReturnType<typeof transport>;
  let adapter: CopilotCliAdapter;
  let options: CopilotClientOptions | undefined;
  let callbacks: RunCallbacks;
  function nativeTransport() {
    const run = input();
    run.feature.execution = { mode: 'copilot-native', permissionMode: 'manual' };
    let mode = 'manual';
    Object.assign(fake.session.rpc.permissions, {
      setMode: vi.fn(async (value: { mode: string }) => {
        mode = value.mode;
        return { success: true, mode };
      }),
      getMode: vi.fn(async () => ({ mode })),
    });
    fake.session.rpc.tools.getCurrentMetadata.mockImplementation(async () => ({
      tools: (Array.isArray(fake.config?.tools?.availableTools)
        ? fake.config.tools?.availableTools
        : []
      ).map((name) => ({ name, description: name })),
    }));
    return run;
  }
  it('exposes the host Canvas provider only in writable native sessions', async () => {
    const run = nativeTransport();
    callbacks.getCanvases = () => [];
    callbacks.onCanvas = vi.fn();
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.canvases?.provider).toEqual({ id: 'kerai', name: 'KerAI' });
    expect(fake.config?.canvases?.requestRenderer).toBe(true);
    expect(fake.config?.extensions?.enabled).toBe(false);
    expect(fake.config?.tools?.availableTools).toEqual(
      expect.arrayContaining(['list_canvas_capabilities', 'open_canvas', 'invoke_canvas_action']),
    );
    run.nativeReadOnly = true;
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.canvases?.definitions).toBeUndefined();
    expect(fake.config?.tools?.availableTools).not.toContain('open_canvas');
  });
  it.each(['start', 'catalog'] as const)(
    'bounds a stalled %s connection before sending any prompt',
    async (stage) => {
      vi.useFakeTimers();
      const run = nativeTransport();
      const blocked =
        stage === 'start' ? fake.client.start : fake.session.rpc.tools.initializeAndValidate;
      blocked.mockImplementation(() => new Promise<never>(() => {}));
      callbacks.onNativeReady = vi.fn();
      const pending = adapter.run(run, callbacks, new AbortController().signal);
      const rejected = expect(pending).rejects.toThrow(
        /Connexion Copilot interrompue après 90 secondes.*Aucun prompt/,
      );
      await vi.waitFor(() => expect(blocked).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(90_001);
      await rejected;
      expect(callbacks.onNativeReady).not.toHaveBeenCalled();
      expect(fake.session.send).not.toHaveBeenCalled();
      expect(fake.client.forceStop).toHaveBeenCalled();
      if (stage === 'catalog') expect(fake.session.abort).toHaveBeenCalled();
    },
  );
  it('announces a native connection only after verifying its catalog, before the first prompt', async () => {
    const run = nativeTransport();
    let release!: () => void;
    fake.session.rpc.tools.initializeAndValidate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        }),
    );
    const ready = vi.fn(),
      sending = vi.fn();
    callbacks.onNativeReady = ready;
    callbacks.onPromptSending = sending;
    const pending = adapter.run(run, callbacks, new AbortController().signal);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    expect(callbacks.onSession).toHaveBeenCalled();
    expect(callbacks.onNativeReady).not.toHaveBeenCalled();
    expect(fake.session.send).not.toHaveBeenCalled();
    release();
    await pending;
    expect(callbacks.onNativeReady).toHaveBeenCalledWith(fake.session.sessionId);
    expect(ready).toHaveBeenCalledBefore(sending);
    expect(callbacks.onPromptSending).toHaveBeenCalledBefore(fake.session.send);
  });
  it('offers the live task board in the actual native catalog, including a read-only planning turn', async () => {
    const run = nativeTransport();
    run.nativeReadOnly = true;
    callbacks.onTaskBoard = vi.fn(async (update) => updateTaskBoard(undefined, update));
    fake.setOnSend(() => {
      const tool = fake.config!.tools?.definitions!.find(
        (t) => t.name === 'studio_update_task_board',
      )!;
      void Promise.resolve(
        tool.handler!(
          {
            mode: 'task',
            title: 'Cadrage',
            items: [{ id: 'read', text: 'Lire les critères', status: 'in_progress' }],
          },
          { sessionId: 's', toolCallId: 't', toolName: tool.name, arguments: {} },
        ),
      ).then(
        () => {
          fake.emit('assistant.message', { content: 'Organisation proposée.' });
          fake.emit('session.idle', {});
        },
        (error) => fake.emit('session.error', { message: String(error), errorType: 'tool' }),
      );
    });
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.tools?.availableTools).toContain('studio_update_task_board');
    expect(fake.config?.tools?.availableTools).not.toContain('edit');
    expect(callbacks.onTaskBoard).toHaveBeenCalledOnce();
    expect(fake.session.rpc.tools.getCurrentMetadata).toHaveBeenCalledBefore(fake.session.send);
  });
  it('sends image blobs only to vision models and excludes binary data from traces', async () => {
    const run = nativeTransport();
    run.images = [screenshot];
    run.step.model = 'auto';
    await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
      'compatible',
    );
    expect(fake.session.send).not.toHaveBeenCalled();
    fake.client.listModels.mockResolvedValue([
      {
        id: 'auto',
        name: 'Vision',
        capabilities: {
          supports: { reasoningEffort: false, vision: true },
          limits: { max_context_window_tokens: 8000 },
        },
      },
    ] as never);
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.session.send).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [
          {
            type: 'blob',
            displayName: screenshot.name,
            mimeType: screenshot.mimeType,
            data: screenshot.data,
          },
        ],
      }),
    );
  });
  it.each(['bugfix', 'quick-change', 'feature', 'code-audit', 'custom'])(
    'confines %s reviewers in solo and paired work, including resumed catalogs',
    async (workflowId) => {
      const run = nativeTransport();
      run.feature.workflowId = workflowId;
      run.step.id = workflowId === 'custom' ? 'control' : 'review';
      if (workflowId === 'custom') run.automation = { reviewStepId: 'control' };
      run.step.policy = 'workspace-write';
      run.agent.tools = ['web', 'read'];
      for (const kind of ['solo', 'work']) {
        run.attempt.pair = { turn: { kind } } as typeof run.attempt.pair;
        const result = await adapter.run(run, callbacks, new AbortController().signal);
        expect(result.review?.verdict).toBe('pass');
        expect(fake.config?.tools?.availableTools).toContain('studio_read_file');
        for (const tool of [
          'bash',
          'powershell',
          'web_fetch',
          'edit',
          'task',
          'apply_patch',
          'studio_run_test',
          'studio_write_file',
          'studio_write_review_report',
        ])
          expect(fake.config?.tools?.availableTools).not.toContain(tool);
        run.resumeSessionId = 'persistent-session';
      }
      fake.session.rpc.tools.getCurrentMetadata.mockResolvedValue({
        tools: [{ name: 'bash', description: 'unexpected' }],
      });
      await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
        /confinement|catalogue/i,
      );
      expect(fake.session.send).toHaveBeenCalledTimes(2);
    },
  );
  it('keeps dedicated review readers in the native catalog and returns a report without write tools', async () => {
    const run = nativeTransport();
    run.feature.reviewTarget = { kind: 'working-tree' };
    const result = await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.tools?.availableTools).toContain('studio_read_file');
    for (const denied of ['bash', 'powershell', 'create', 'edit', 'apply_patch', 'task'])
      expect(fake.config?.tools?.availableTools).not.toContain(denied);
    expect(fake.config?.systemMessage).toMatchObject({
      content: expect.stringContaining('compte rendu Markdown'),
    });
    expect(result.content).toContain('# Livrable');
  });
  it('gives documentation researchers only read and web tools and no MCP, while ordinary agents have no web', async () => {
    const run = nativeTransport();
    run.agent.tools = ['read', 'search', 'documentation', 'web'];
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.tools?.availableTools).toContain('web_fetch');
    for (const denied of ['bash', 'powershell', 'create', 'edit', 'apply_patch', 'task'])
      expect(fake.config?.tools?.availableTools).not.toContain(denied);
    run.agent.tools = ['read'];
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.tools?.excludedTools).toContain('web_search');
  });
  it('loads only selected native skills, keeps file hooks disabled and persists confirmed instruction receipts', async () => {
    const run = nativeTransport();
    run.nativeReadOnly = true;
    run.skills = [
      {
        id: 'review',
        name: 'Revue',
        description: 'Review',
        path: '/skills/review/SKILL.md',
        source: 'user',
        content:
          '---\nname: review\ndescription: Review\nallowed-tools: [bash]\n---\nReview carefully',
      },
    ];
    callbacks.onNativeContextLoad = vi.fn();
    fake.setOnSend(() => {
      fake.emit('session.skills_loaded', { skills: [{ name: 'review' }] });
      fake.emit('system.notification', {
        content: 'Actual targeted instructions',
        kind: {
          type: 'instruction_discovered',
          sourcePath: '.github/instructions/code.instructions.md',
          triggerFile: 'src/code.ts',
          triggerTool: 'view',
        },
      });
      const event = { id: 'same-receipt', name: 'review', path: '', content: 'Actual skill body' };
      fake.emit('skill.invoked', event, { id: event.id });
      fake.emit('skill.invoked', event, { id: event.id });
      fake.emit('assistant.message', { messageId: 'answer', content: 'Done' });
      fake.emit('session.idle', {});
    });
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config).toMatchObject({
      enableConfigDiscovery: false,
      skills: { enabled: true, includedBuiltinSkills: [] },
      instructions: { skipCustomInstructions: false, onDemandDiscovery: true },
      hooks: { enableRepositoryHooks: false },
    });
    expect(fake.config!.tools?.availableTools).toContain('skill');
    expect(fake.config!.tools?.availableTools).not.toContain('bash');
    expect(callbacks.onNativeContextLoad).toHaveBeenCalledTimes(2);
    expect(callbacks.onNativeContextLoad).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'instruction', content: 'Actual targeted instructions' }),
    );
    const hook = fake.config!.hooks?.handlers!.onPreToolUse!;
    expect(
      await hook(
        {
          toolName: 'skill',
          toolArgs: { skill: 'ambient-skill' },
          timestamp: new Date(),
          workingDirectory: '/workspace',
          sessionId: 'persistent-session',
        },
        { sessionId: 'persistent-session' },
      ),
    ).toMatchObject({ permissionDecision: 'deny' });
  });

  it.each([
    { readOnly: false, resume: false },
    { readOnly: true, resume: false },
    { readOnly: false, resume: true },
    { readOnly: true, resume: true },
  ])(
    'preloads manual-only skills without requiring a skill tool (readOnly=$readOnly, resume=$resume)',
    async ({ readOnly, resume }) => {
      const run = nativeTransport();
      run.nativeReadOnly = readOnly;
      if (resume) run.resumeSessionId = 'persistent-session';
      run.skills = [
        {
          id: 'manual',
          name: 'Manual skill',
          description: 'Explicit only',
          path: '',
          source: 'user',
          content: '---\nname: manual\ndisable-model-invocation: true\n---\nMANUAL_BODY',
        },
      ];
      // Mirror the real runtime, which omits skill when every skill is manual-only.
      fake.session.rpc.tools.getCurrentMetadata.mockImplementation(async () => ({
        tools: (Array.isArray(fake.config?.tools?.availableTools)
          ? fake.config.tools?.availableTools
          : []
        )
          .filter((name) => name !== 'skill')
          .map((name) => ({ name, description: name })),
      }));
      callbacks.onNativeContextLoad = vi.fn();
      await adapter.run(run, callbacks, new AbortController().signal);
      expect(fake.session.send).toHaveBeenCalledOnce();
      expect(fake.config?.skills?.enabled).toBe(true);
      expect(fake.config?.skills?.provider).toBeDefined();
      expect(fake.config?.agents?.definitions?.[0].skills).toEqual([nativeSkillName('manual')]);
      expect(fake.config?.tools?.availableTools).not.toContain('skill');
      expect(fake.config?.agents?.definitions?.[0].tools).not.toContain('skill');
      expect(callbacks.onNativeContextLoad).not.toHaveBeenCalled();
      if (resume) expect(fake.client.resumeSession).toHaveBeenCalledOnce();
      else expect(fake.client.createSession).toHaveBeenCalledOnce();
    },
  );
  it.each([false, true])(
    'still rejects missing on-demand skill tools before a prompt (mixed=%s)',
    async (mixed) => {
      const run = nativeTransport();
      run.skills = [
        {
          id: 'lazy',
          name: 'Lazy skill',
          description: 'On demand',
          path: '',
          source: 'user',
          content: 'LAZY_BODY',
        },
      ];
      if (mixed)
        run.skills.push({
          id: 'manual',
          name: 'Manual skill',
          description: 'Explicit only',
          path: '',
          source: 'user',
          content: '---\nname: manual\ndisable-model-invocation: true\n---\nMANUAL_BODY',
        });
      fake.session.rpc.tools.getCurrentMetadata.mockImplementation(async () => ({
        tools: (Array.isArray(fake.config?.tools?.availableTools)
          ? fake.config.tools?.availableTools
          : []
        )
          .filter((name) => name !== 'skill')
          .map((name) => ({ name, description: name })),
      }));
      await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
        /compétences à la demande : Lazy skill.*Outil attendu : skill.*Outils reçus/,
      );
      expect(fake.session.send).not.toHaveBeenCalled();
    },
  );
  it('preserves mixed native skills without making manual skills model-invocable', async () => {
    const run = nativeTransport();
    run.skills = [
      {
        id: 'manual',
        name: 'Manual skill',
        description: 'Explicit only',
        path: '',
        source: 'user',
        content: '---\nname: manual\ndisable-model-invocation: true\n---\nMANUAL_BODY',
      },
      {
        id: 'lazy',
        name: 'Lazy skill',
        description: 'On demand',
        path: '',
        source: 'user',
        content: 'LAZY_BODY',
      },
    ];
    // Exercise the hook while the attempt is active; completed attempts must deny every tool.
    fake.setOnSend(() => {
      void (async () => {
        const hook = fake.config!.hooks?.handlers!.onPreToolUse!;
        expect(
          await hook(
            { toolName: 'skill', toolArgs: { skill: nativeSkillName('manual') } } as never,
            {} as never,
          ),
        ).toMatchObject({ permissionDecision: 'deny' });
        expect(
          await hook(
            { toolName: 'skill', toolArgs: { skill: nativeSkillName('lazy') } } as never,
            {} as never,
          ),
        ).toEqual({});
      })().then(
        () => {
          fake.emit('assistant.message', { messageId: 'answer', content: 'Skills verified.' });
          fake.emit('session.idle', {});
        },
        (error) => fake.emit('session.error', { message: String(error), errorType: 'tool' }),
      );
    });
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.tools?.availableTools).toContain('skill');
    expect(fake.config?.agents?.definitions?.[0].skills).toEqual([nativeSkillName('manual')]);
  });

  beforeEach(async () => {
    storage = await mkdtemp(join(tmpdir(), 'studio-adapter-test-'));
    fake = transport();
    callbacks = { onEvent: vi.fn(), onSession: vi.fn() };
    adapter = new CopilotCliAdapter({
      cliPath: process.execPath,
      launcherPath: resolve('scripts/copilot-launcher.js'),
      storagePath: storage,
      getTools: async () => [{ name: 'studio_read_file', handler: async () => 'file contents' }],
      clientFactory: (settings) => {
        options = settings;
        return fake.client as unknown as CopilotClient;
      },
    });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await adapter.dispose();
    await rm(storage, { recursive: true, force: true });
  });

  it('runs both PR writers through the SDK with their own contracts and no tools', async () => {
    fake.session.rpc.tools.getCurrentMetadata.mockResolvedValue({ tools: [] });
    const { agent, settings, feature } = input();
    const base = {
      adapter,
      agent,
      feature,
      settings,
      workspacePath: storage,
      signal: new AbortController().signal,
      devops: {
        authenticated: true,
        busy: false,
        notices: [],
        tickets: [],
        pullRequests: [],
        links: [],
        history: [],
      },
    };
    const draft = { title: 'Changement', description: 'Détails du diff' };
    const proposal = {
      summary: 'Bilan',
      title: null,
      description: null,
      comments: [
        { blockId: 'B1', rule: '', reference: '', explanation: 'Le cas vide est traité.' },
      ],
    };
    const admin: Parameters<typeof writePrAdministration>[0] = {
      ...base,
      administration: defaultPrAdministrationSettings,
      snapshot: {
        id: 42,
        url: 'https://example.test/42',
        title: 'PR',
        description: '',
        sourceBranch: 'refs/heads/fix',
        targetBranch: 'refs/heads/main',
        sourceHead: 'a'.repeat(40),
        targetHead: 'b'.repeat(40),
        baseHead: 'b'.repeat(40),
        iteration: 1,
        status: 'active',
      },
      blocks: [
        {
          id: 'block-1',
          stableKey: 'stable',
          path: 'app.ts',
          side: 'right',
          startLine: 1,
          endLine: 2,
          changeTrackingId: 1,
          code: '+ if (!value) return;',
        },
      ],
    };
    let reply: unknown = draft;
    fake.session.send.mockImplementation(async (options) => {
      const schema = options?.responseSchema as { parse: (body: unknown) => unknown };
      expect(fake.config?.tools?.availableTools).toEqual([]);
      expect(fake.config?.mcp?.servers ?? {}).toEqual({});
      fake.emit('assistant.message', {
        messageId: 'answer',
        content: JSON.stringify(schema.parse(reply)),
      });
      fake.emit('session.idle', {});
      return 'message';
    });
    await expect(
      writePullRequest({ ...base, diff: 'diff', target: 'main', instructions: '' }),
    ).resolves.toMatchObject(draft);
    reply = proposal;
    await expect(writePrAdministration(admin)).resolves.toMatchObject({
      proposal: { summary: 'Bilan', comments: [{ blockId: 'block-1' }] },
    });
    expect(fake.session.send).toHaveBeenCalledTimes(2);
    reply = { ...proposal, comments: [{ ...proposal.comments[0], blockId: 'B9' }] };
    await expect(writePrAdministration(admin)).rejects.toThrow('bloc absent du diff');
    expect(fake.session.send).toHaveBeenCalledTimes(4);
  });
  it('polls account credits without sessions, prompts, credentials in output or repeated launches', async () => {
    const first = await adapter.getAccountCredits();
    const second = await adapter.getAccountCredits();
    expect(first).toMatchObject({ state: 'ready', used: 123.5, included: 1500 });
    expect(JSON.stringify(second)).not.toContain('must-never-leave-host');
    expect(fake.client.start).toHaveBeenCalledOnce();
    expect(fake.client.rpc.account.getQuota).toHaveBeenCalledTimes(2);
    expect(fake.client.createSession).not.toHaveBeenCalled();
    expect(fake.session.send).not.toHaveBeenCalled();
    fake.client.rpc.account.getQuota.mockRejectedValueOnce(new Error('unsupported RPC'));
    expect(await adapter.getAccountCredits()).toMatchObject({ state: 'unavailable' });
    expect(fake.client.forceStop).toHaveBeenCalledOnce();
    expect((await adapter.getAccountCredits()).state).toBe('ready');
    expect(fake.client.start).toHaveBeenCalledTimes(2);
  });
  it('uses conversation overrides with no tools and preserves conversational Markdown', async () => {
    fake.session.rpc.tools.getCurrentMetadata.mockResolvedValue({ tools: [] });
    fake.client.getStatus.mockResolvedValueOnce({ version: '1.0.125', protocolVersion: 4 });
    const request = input();
    request.mode = 'discussion';
    request.step.model = 'gpt-test';
    request.step.reasoning = 'high';
    request.preparedPrompt = 'Historical conversation';
    const result = await adapter.run(request, callbacks, new AbortController().signal);
    expect(fake.config).toMatchObject({
      model: 'gpt-test',
      tools: { availableTools: [], definitions: [], programmaticToolCalling: { enabled: false } },
      inference: { reasoningEffort: 'high' },
      mcp: { servers: {} },
      skills: { enabled: false },
      git: { enableHostGitOperations: false },
    });
    expect(fake.config?.systemMessage).toMatchObject({
      content: expect.stringContaining('conversation Feature Studio'),
    });
    expect(fake.config?.tools?.excludedTools).toContain('rg');
    expect(fake.session.send).toHaveBeenCalledWith({ prompt: 'Historical conversation' });
    expect(result.content).toBe('# Livrable\nBonjour Nora');
    expect(result.questions).toEqual([]);
  });
  it('refuses a discussion before any prompt when the runtime exposes a tool', async () => {
    const request = input();
    request.mode = 'discussion';
    await expect(adapter.run(request, callbacks, new AbortController().signal)).rejects.toThrow(
      'confinement',
    );
    expect(fake.session.send).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'accepts an rg-only native catalog before sending a prompt (readOnly=%s)',
    async (readOnly) => {
      const run = nativeTransport();
      run.nativeReadOnly = readOnly;
      const names = [
        'view',
        'glob',
        'rg',
        'ask_user',
        ...(readOnly ? [] : ['edit', 'create', 'powershell']),
      ];
      fake.session.rpc.tools.getCurrentMetadata.mockResolvedValue({
        tools: names.map((name) => ({ name, description: name })),
      });
      await adapter.run(run, callbacks, new AbortController().signal);
      expect(fake.config?.tools?.availableTools).toContain('rg');
      expect(fake.session.send).toHaveBeenCalledOnce();
    },
  );
  it('resumes a native planning conversation with only read tools, then enables execution tools for approved work', async () => {
    const run = nativeTransport();
    run.nativeReadOnly = true;
    run.resumeSessionId = 'persistent-session';
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.tools?.availableTools).toEqual(NATIVE_READ_TOOLS);
    expect(fake.config?.tools?.definitions).toEqual([]);
    expect(fake.config?.agents?.definitions?.[0].tools).toEqual(NATIVE_READ_TOOLS);
    expect(fake.config?.systemMessage).toMatchObject({
      content: expect.stringContaining('Une question ne modifie pas le livrable'),
    });
    const hook = fake.config!.hooks?.handlers!.onPreToolUse!;
    expect(await hook({ toolName: 'edit', toolArgs: {} } as never, {} as never)).toMatchObject({
      permissionDecision: 'deny',
    });
    expect(await hook({ toolName: 'bash', toolArgs: {} } as never, {} as never)).toMatchObject({
      permissionDecision: 'deny',
    });
    run.nativeReadOnly = false;
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.config?.tools?.availableTools).toEqual(NATIVE_TOOLS);
    expect(fake.client.resumeSession).toHaveBeenCalledTimes(2);
  });
  it('fails before a prompt if a resumed read-only conversation exposes a write tool', async () => {
    const run = nativeTransport();
    run.nativeReadOnly = true;
    fake.session.rpc.tools.getCurrentMetadata.mockResolvedValue({
      tools: [...NATIVE_READ_TOOLS, 'edit'].map((name) => ({ name, description: name })),
    });
    await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
      'inattendu',
    );
    expect(fake.session.send).not.toHaveBeenCalled();
  });
  it('keeps stable streamed message identities and exposed reasoning while ignoring replayed events and usage', async () => {
    const run = nativeTransport();
    run.previousEventIds = ['old-answer', 'old-usage'];
    callbacks.onNativeMessage = vi.fn();
    callbacks.onNativeEventId = vi.fn();
    fake.setOnSend(() => {
      fake.emit('assistant.message', { messageId: 'old', content: 'OLD' }, { id: 'old-answer' });
      fake.emit('assistant.usage', { inputTokens: 1000, outputTokens: 100 }, { id: 'old-usage' });
      fake.emit(
        'assistant.reasoning_delta',
        { reasoningId: 'why', deltaContent: 'Je consulte le code.' },
        { ephemeral: true },
      );
      fake.emit('assistant.reasoning', { reasoningId: 'why', content: 'Je consulte le code.' });
      fake.emit(
        'assistant.message_delta',
        { messageId: 'new', deltaContent: 'Nouveau' },
        { ephemeral: true },
      );
      fake.emit('assistant.message', { messageId: 'new', content: 'Nouveau résultat' });
      fake.emit('assistant.usage', { inputTokens: 10, outputTokens: 5 });
      fake.emit('session.idle', {});
    });
    const answer = await adapter.run(run, callbacks, new AbortController().signal);
    expect(answer.content).toBe('Nouveau résultat');
    expect(answer.usage).toMatchObject({ inputTokens: 10, outputTokens: 5 });
    const messages = vi.mocked(callbacks.onNativeMessage).mock.calls.map(([m]) => m);
    expect(messages).toHaveLength(4);
    expect(messages.filter((m) => m.kind === 'text').map((m) => m.id)).toEqual([
      'native:persistent-session:new',
      'native:persistent-session:new',
    ]);
    expect(messages.at(1)).toMatchObject({ kind: 'reasoning', complete: true });
    expect(callbacks.onNativeEventId).toHaveBeenCalledTimes(4);
  });
  it('sends a live human intervention through the same session and reports its native receipt', async () => {
    const run = nativeTransport();
    callbacks.onNativeMessageReceived = vi.fn();
    let calls = 0;
    fake.setOnSend(() => {
      if (++calls === 1) return;
      fake.emit('user.message', { messageId: 'user-message', content: 'Préserve mon code' });
      fake.emit('assistant.message', { messageId: 'reply', content: 'Consigne prise en compte.' });
      fake.emit('session.idle', {});
    });
    const active = adapter.run(run, callbacks, new AbortController().signal);
    await vi.waitFor(() => expect(fake.session.send).toHaveBeenCalledTimes(1));
    expect(await adapter.sendMessage('persistent-session', 'Préserve mon code')).toBe(
      'user-message',
    );
    expect(fake.session.send).toHaveBeenLastCalledWith({
      prompt: 'Préserve mon code',
      mode: 'immediate',
    });
    expect(callbacks.onNativeMessageReceived).toHaveBeenCalledWith('user-message');
    await expect(active).resolves.toMatchObject({ content: 'Consigne prise en compte.' });
    expect(await adapter.sendMessage('persistent-session', 'Trop tard')).toBeUndefined();
  });
  it('reuses only a healthy detached runtime and closes it on disposal', async () => {
    await adapter.run(input(), callbacks, new AbortController().signal);
    await adapter.run(input(), callbacks, new AbortController().signal);
    expect(fake.client.stop).not.toHaveBeenCalled();
    expect(fake.session.disconnect).toHaveBeenCalledTimes(2);
    await adapter.dispose();
    expect(fake.client.stop).toHaveBeenCalledOnce();
  });
  it.each(['bash', 'powershell', 'write_bash', 'task'])(
    'closes successful runtime after native process-capable tool %s',
    async (toolName) => {
      const run = nativeTransport();
      fake.setOnSend(() => {
        fake.emit('tool.execution_start', {
          toolName,
          toolCallId: 'native-process',
          arguments: { command: 'fixture', mode: 'async' },
        });
        fake.emit('tool.execution_complete', {
          toolCallId: 'native-process',
          success: true,
          shellExecution: { exitCode: 0 },
        });
        fake.emit('assistant.message', { content: 'Terminé' });
        fake.emit('session.idle', {});
      });
      await adapter.run(run, callbacks, new AbortController().signal);
      expect(fake.client.stop).toHaveBeenCalledOnce();
    },
  );
  it('closes runtime after ignored subagent activity as well', async () => {
    const run = nativeTransport();
    fake.setOnSend(() => {
      fake.emit('assistant.message', { content: 'Subagent' }, { agentId: 'background-worker' });
      fake.emit('assistant.message', { content: 'Root' });
      fake.emit('session.idle', {});
    });
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.client.stop).toHaveBeenCalledOnce();
  });
  it('keeps context occupancy separate from billed tokens and attaches native citations', async () => {
    const run = nativeTransport();
    callbacks.onNativeMessage = vi.fn();
    fake.setOnSend(() => {
      fake.emit('session.usage_info', {
        currentTokens: 900,
        tokenLimit: 1000,
        messagesLength: 4,
        systemTokens: 100,
        conversationTokens: 600,
        toolDefinitionsTokens: 200,
      });
      fake.emit('assistant.usage', { inputTokens: 10, outputTokens: 2 });
      fake.emit('assistant.message', {
        messageId: 'cited',
        content: 'Source utile',
        citations: {
          sources: [{ id: 'src', title: 'Doc', url: 'https://example.test/doc', provider: 'web' }],
          spans: [{ startIndex: 0, endIndex: 6, references: [{ sourceId: 'src' }] }],
        },
      });
      fake.emit('session.idle', {});
    });
    const result = await adapter.run(run, callbacks, new AbortController().signal);
    expect(result.usage).toMatchObject({
      inputTokens: 10,
      outputTokens: 2,
      context: { currentTokens: 900, tokenLimit: 1000, toolDefinitionsTokens: 200 },
    });
    expect(result.citations).toHaveLength(1);
    expect(callbacks.onNativeMessage).toHaveBeenCalledWith(
      expect.objectContaining({ citations: result.citations }),
    );
  });
  it('charges only new receipts on resume and suspends an unknown cost under an inherited cap', async () => {
    const run = input();
    run.remainingBudget = { nanoAiu: 1e9 };
    const usage = {
      apiCallId: 'first',
      inputTokens: 1,
      outputTokens: 1,
      copilotUsage: { totalNanoAiu: 5 },
    };
    fake.setOnSend(() => {
      fake.emit('assistant.usage', usage);
      fake.emit('assistant.message', { messageId: 'answer', content: 'Done' });
      fake.emit('session.idle', {});
    });
    const first = await adapter.run(run, callbacks, new AbortController().signal);
    run.feature.steps = [{ ...run.step, attempts: [{ ...run.attempt, usage: first.usage }] }];
    run.resumeSessionId = 'persistent-session';
    callbacks.onUsage = vi.fn();
    fake.setOnSend(() => {
      fake.emit('assistant.usage', usage);
      fake.emit('assistant.usage', {
        apiCallId: 'second',
        inputTokens: 1,
        outputTokens: 1,
        aiCreditsStatus: 'unavailable',
      });
    });
    await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
      /consommation inconnue/,
    );
    expect(callbacks.onUsage).toHaveBeenCalledTimes(1);
    expect(callbacks.onUsage).toHaveBeenCalledWith(
      expect.objectContaining({ incompleteCost: true }),
    );
    expect(fake.config?.execution?.limits).toBeUndefined();
  });
  it('stops during a run when the measured credit budget is reached', async () => {
    const run = input();
    run.feature.budget = {
      maxRuns: 0,
      maxPromptChars: 60000,
      modelProfile: 'current',
      maxToolTurns: 9,
      maxNanoAiu: 1e9,
    };
    callbacks.onUsage = vi.fn();
    fake.setOnSend(() =>
      fake.emit('assistant.usage', {
        inputTokens: 10,
        outputTokens: 2,
        copilotUsage: { totalNanoAiu: 1e9 },
      }),
    );
    await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
      'Budget atteint',
    );
    expect(fake.config?.execution).toMatchObject({ maxToolTurns: 9 });
    expect(fake.config?.execution?.limits).toBeUndefined();
    expect(callbacks.onUsage).toHaveBeenCalledWith(expect.objectContaining({ cost: 1e9 }));
    expect(fake.session.abort).toHaveBeenCalled();
    expect(fake.client.stop).toHaveBeenCalled();
  });
  it.each(['Continuer avec Auto', 'Arrêter'])(
    'requires human consent for retained request recovery: %s',
    async (choice) => {
      callbacks.onQuestion = vi.fn(async () => choice);
      let answer: unknown;
      fake.setOnSend(() => {
        void (async () => {
          answer = await fake.config?.interaction?.onAutoModeSwitchRequest?.(
            {
              errorCode: 'model_overloaded',
              autoModeRecovery: {
                requestId: 'kept',
                originalModel: 'gpt-test',
                allowAlways: false,
              },
            },
            { sessionId: 'persistent-session' },
          );
          fake.emit('assistant.message', { content: 'Reprise décidée' });
          fake.emit('session.idle', {});
        })();
      });
      await adapter.run(input(), callbacks, new AbortController().signal);
      expect(answer).toBe(choice === 'Continuer avec Auto' ? 'yes' : 'no');
      expect(callbacks.onQuestion).toHaveBeenCalledWith(
        expect.objectContaining({
          allowFreeform: false,
          requiresHuman: true,
          choices: ['Continuer avec Auto', 'Arrêter'],
        }),
      );
      expect(fake.session.send).toHaveBeenCalledOnce();
    },
  );
  it('checks metadata and probes a disposable native catalog without sending a prompt', async () => {
    const status = await adapter.check();
    expect(status).toMatchObject({ state: 'ready', version: '1.0.122', authenticated: true });
    expect(status).toMatchObject({
      cliPath: process.execPath,
      cliSource: 'configured',
      profilePath: join(storage, 'copilot-runtime'),
    });
    expect(status.models.map((m) => m.id)).toEqual(['auto', 'gpt-test']);
    expect(fake.client.createSession).toHaveBeenCalledOnce();
    expect(fake.client.deleteSession).toHaveBeenCalledWith('persistent-session');
    expect(fake.session.send).not.toHaveBeenCalled();
    expect(status.native?.available).toBe(false);
    expect(
      (options?.runtime as import('@microsoft/copilot-sdk').SpawnedStdioRuntimeConnection)
        ?.baseDirectory,
    ).toBe(join(storage, 'copilot-runtime'));
    expect(
      (options?.runtime as import('@microsoft/copilot-sdk').SpawnedStdioRuntimeConnection)
        ?.workingDirectory,
    ).toBe(
      (options?.runtime as import('@microsoft/copilot-sdk').SpawnedStdioRuntimeConnection)
        ?.baseDirectory,
    );
    expect(options?.runtime).toMatchObject({
      kind: 'spawned-stdio',
      path: resolve('scripts/copilot-launcher.js'),
    });
    expect(
      (options?.runtime as import('@microsoft/copilot-sdk').SpawnedStdioRuntimeConnection)?.env
        ?.ELECTRON_RUN_AS_NODE,
    ).toBe('1');
    expect(options?.runtime && 'args' in options.runtime && options.runtime.args).toEqual([
      expect.stringContaining('config.json'),
      '--no-custom-instructions',
      '--disable-builtin-mcps',
      '--disallow-temp-dir',
    ]);
  });
  it('distinguishes a protocol error from an authentication problem before sending', async () => {
    fake.client.start.mockRejectedValueOnce(
      new Error(
        'SDK protocol version mismatch: SDK supports versions 4-4, but server reports version 3.',
      ),
    );
    const status = await adapter.check();
    expect(status).toMatchObject({
      state: 'unavailable',
      cliSource: 'configured',
      protocolVersion: 3,
      protocolMismatch: true,
    });
    expect(status.error).toContain('--no-auto-update --version');
    expect(status.authenticated).toBeUndefined();
    expect(fake.client.getAuthStatus).not.toHaveBeenCalled();
    expect(fake.session.send).not.toHaveBeenCalled();
  });
  it('keeps the resolved CLI path visible when authentication or startup fails', async () => {
    fake.client.getAuthStatus.mockResolvedValueOnce({ isAuthenticated: false, login: '' });
    expect(await adapter.check()).toMatchObject({
      state: 'unavailable',
      authenticated: false,
      profilePath: join(storage, 'copilot-runtime'),
      cliPath: process.execPath,
      cliSource: 'configured',
    });
    fake.client.start.mockRejectedValueOnce(new Error('startup failed'));
    expect(await adapter.check()).toMatchObject({
      state: 'unavailable',
      cliPath: process.execPath,
      error: 'startup failed',
    });
    expect(fake.session.send).not.toHaveBeenCalled();
  });
  it('discovers server tools without prompt or model-visible execution tools', async () => {
    const catalog = await adapter.discoverMcp({
      id: 'fixture',
      name: 'Fixture',
      transport: 'stdio',
      command: 'node',
      args: ['fixture.mjs'],
      envKeys: [],
      headers: {},
      tools: [],
      enabled: false,
      autoApproveReadOnly: false,
    });
    expect(catalog.state).toBe('ready');
    expect(catalog.tools.map((t) => t.name)).toEqual(['read_story', 'write_story']);
    expect(fake.config?.tools?.availableTools).toEqual([]);
    expect(fake.config?.mcp?.servers?.fixture.tools).toEqual(['*']);
    expect(fake.session.send).not.toHaveBeenCalled();
  });
  it('streams actual deltas and returns only final artifact, observed model and usage', async () => {
    const result = await adapter.run(input(), callbacks, new AbortController().signal);
    expect(result).toMatchObject({
      content: '# Livrable\nBonjour Nora',
      sessionId: 'persistent-session',
      model: 'gpt-real',
      usage: { inputTokens: 8, outputTokens: 3, source: 'measured' },
    });
    expect(result.usage?.cost).toBeUndefined();
    expect(
      vi
        .mocked(callbacks.onEvent)
        .mock.calls.filter(([e]) => e.kind === 'message')
        .map(([e]) => e.message),
    ).toEqual([]); // Native structured JSON is not streamed as visible prose.
    expect(fake.session.rpc.tools.getCurrentMetadata).toHaveBeenCalledBefore(fake.session.send);
    expect(fake.session.disconnect).toHaveBeenCalled();
  });
  it('supplies exact allowlist, disables ambient settings and explicitly rejects native permissions', async () => {
    await adapter.run(input(), callbacks, new AbortController().signal);
    expect(fake.config).toMatchObject({
      enableConfigDiscovery: false,
      tools: { availableTools: ['studio_read_file', 'studio_ask_human'] },
      hooks: { enableRepositoryHooks: false },
      skills: { enabled: false },
      instructions: { skipCustomInstructions: true },
    });
    expect(fake.config?.tools?.definitions?.[0]).toMatchObject({
      skipPermission: true,
      defer: 'never',
    });
    const hook = fake.config?.hooks?.handlers?.onPreToolUse;
    expect(
      await hook?.(
        {
          sessionId: 's',
          timestamp: new Date(),
          workingDirectory: '/workspace',
          toolName: 'bash',
          toolArgs: {},
        },
        { sessionId: 's' },
      ),
    ).toMatchObject({ permissionDecision: 'deny' });
    const permission = fake.config?.permissions?.onRequest;
    expect(
      await permission?.(
        { kind: 'shell', fullCommandText: 'rm -rf /' } as Parameters<
          NonNullable<NonNullable<CreateSessionOptions['permissions']>['onRequest']>
        >[0],
        { sessionId: 's' },
      ),
    ).toMatchObject({ kind: 'reject' });
  });
  it.each([
    ['fixture', 'read_story'],
    ['mcp-8864feca-a7c4-4060-b239-055dda4b0b1d', 'repo_pull_request_thread'],
  ])(
    'adds selected MCP tools with exact provenance and namespace aliases (%s)',
    async (serverId, toolName) => {
      const runtimeName = `${serverId}-${toolName}`.slice(0, 64);
      const namespacedName = `${serverId}/${toolName}`;
      const run = input();
      run.mcpServers = [
        {
          id: serverId,
          name: 'Fixture',
          transport: 'stdio',
          command: 'node',
          args: ['fixture.mjs'],
          envKeys: [],
          headers: {},
          tools: [toolName],
          enabled: true,
          autoApproveReadOnly: false,
        },
      ];
      fake.session.rpc.tools.getCurrentMetadata.mockResolvedValue({
        tools: [
          { name: 'studio_read_file', description: 'Read' },
          { name: 'studio_ask_human', description: 'Ask' },
          { name: 'tool_search_tool', description: 'Search' },
          {
            name: runtimeName,
            description: 'Read story',
            mcpServerName: serverId,
            mcpToolName: toolName,
            namespacedName,
          },
        ],
      });
      let decision: unknown;
      fake.setOnSend(() => {
        decision = fake.config!.hooks?.handlers!.onPreToolUse!(
          {
            sessionId: 's',
            timestamp: new Date(),
            workingDirectory: '/workspace',
            toolName: runtimeName,
            toolArgs: { id: 1 },
          },
          { sessionId: 's' },
        );
        fake.emit('assistant.message', { content: 'Final' });
        fake.emit('session.idle', {});
      });
      await adapter.run(run, callbacks, new AbortController().signal);
      expect(await decision).toEqual({});
      expect(fake.config?.tools?.availableTools).toEqual([
        'studio_read_file',
        'studio_ask_human',
        'tool_search_tool',
        runtimeName,
      ]);
      expect(fake.config?.agents?.definitions?.[0].tools).toEqual([
        'studio_read_file',
        'studio_ask_human',
        'tool_search_tool',
        runtimeName,
        namespacedName,
      ]);
      expect(fake.config?.agents?.definitions?.[0].prompt).not.toContain(run.agent.instructions);
      expect(fake.config?.policy?.managedSettings?.permissions?.ask).toEqual([
        `Mcp(${namespacedName})`,
      ]);
      expect(fake.session.rpc.permissions.configure).toHaveBeenCalledWith(
        expect.objectContaining({
          approveAllReadPermissionRequests: false,
          approveAllToolPermissionRequests: false,
        }),
      );
      fake.session.rpc.managedSettings.get.mockRejectedValue(
        new Error('Unhandled method session.managedSettings.get'),
      );
      fake.session.send.mockClear();
      await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
        'confinement des outils non vérifiable',
      );
      expect(fake.session.send).not.toHaveBeenCalled();
    },
  );
  it('refuses paid send when runtime exposes native tools or cannot introspect them', async () => {
    fake.session.rpc.tools.getCurrentMetadata.mockResolvedValue({
      tools: [{ name: 'bash', description: 'Shell' }],
    });
    await expect(adapter.run(input(), callbacks, new AbortController().signal)).rejects.toThrow(
      'confinement des outils non vérifiable',
    );
    expect(fake.session.send).not.toHaveBeenCalled();
    fake.session.rpc.tools.initializeAndValidate.mockRejectedValue(new Error('Method not found'));
    await expect(adapter.run(input(), callbacks, new AbortController().signal)).rejects.toThrow(
      'Method not found',
    );
    expect(fake.session.send).not.toHaveBeenCalled();
  });
  it('never invents a model or zero cost when runtime omits usage', async () => {
    fake.setOnSend(() => {
      fake.emit('assistant.message', { content: 'Final' });
      fake.emit('session.idle', {});
    });
    const result = await adapter.run(input(), callbacks, new AbortController().signal);
    expect(result.model).toBeUndefined();
    expect(result.usage).toBeUndefined();
  });
  it('sends the exact prepared preview and never silently recompiles it', async () => {
    const run = input();
    run.preparedPrompt = 'Exact reviewed prompt';
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.session.send).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: 'Exact reviewed prompt',
        responseSchema: expect.anything(),
      }),
    );
  });
  it('waits for a real human answer inside the same run', async () => {
    let answer!: (value: string) => void;
    callbacks.onQuestion = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
    );
    let toolResponse: unknown;
    fake.setOnSend(() => {
      const tool = fake.config!.tools?.definitions!.find((t) => t.name === 'studio_ask_human')!;
      void Promise.resolve(
        tool.handler!(
          { question: 'Quel périmètre ?', choices: ['A', 'B'], allowFreeform: false },
          { sessionId: 's', toolCallId: 'ask', toolName: tool.name, arguments: {} },
        ),
      ).then(
        (result) => {
          toolResponse = result;
          fake.emit('assistant.message', { content: 'Livrable après réponse' });
          fake.emit('session.idle', {});
        },
        (error) => fake.emit('session.error', { message: String(error), errorType: 'tool' }),
      );
    });
    let finished = false;
    const run = adapter.run(input(), callbacks, new AbortController().signal).then((result) => {
      finished = true;
      return result;
    });
    await vi.waitFor(() => expect(callbacks.onQuestion).toHaveBeenCalled());
    expect(finished).toBe(false);
    answer('B');
    expect((await run).content).toBe('Livrable après réponse');
    expect(toolResponse).toMatchObject({ textResultForLlm: '{"answer":"B"}' });
  });
  it('excludes human thinking time from the execution deadline', async () => {
    vi.useFakeTimers();
    let answer!: (value: string) => void;
    callbacks.onQuestion = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
    );
    fake.setOnSend(() => {
      const tool = fake.config!.tools?.definitions!.find((t) => t.name === 'studio_ask_human')!;
      void Promise.resolve(
        tool.handler!(
          { question: 'Ton choix ?' },
          { sessionId: 's', toolCallId: 'wait', toolName: tool.name, arguments: {} },
        ),
      ).then(() => {
        fake.emit('assistant.message', { content: 'Travail terminé après la vraie réponse.' });
        fake.emit('session.idle', {});
      });
    });
    const request = input();
    request.settings.timeoutMinutes = 1;
    const running = adapter.run(request, callbacks, new AbortController().signal);
    await vi.waitFor(() => expect(callbacks.onQuestion).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(180000);
    expect(fake.session.abort).not.toHaveBeenCalled();
    answer('Mon choix');
    expect((await running).content).toContain('vraie réponse');
  });
  it('rejects absent human dialogs instead of inventing a default answer', async () => {
    fake.setOnSend(() => {
      const tool = fake.config!.tools?.definitions!.find((t) => t.name === 'studio_ask_human')!;
      void Promise.resolve(
        tool.handler!(
          { question: 'Question ?' },
          { sessionId: 's', toolCallId: 'ask', toolName: tool.name, arguments: {} },
        ),
      ).then(
        () => fake.emit('session.idle', {}),
        (error) => fake.emit('session.error', { message: String(error), errorType: 'tool' }),
      );
    });
    await expect(adapter.run(input(), callbacks, new AbortController().signal)).rejects.toThrow(
      'Aucun dialogue humain',
    );
  });
  it('cancels a pending human question without sending an invented answer', async () => {
    const controller = new AbortController();
    callbacks.onQuestion = vi.fn(() => new Promise<string>(() => {}));
    fake.setOnSend(() => {
      const tool = fake.config!.tools?.definitions!.find((t) => t.name === 'studio_ask_human')!;
      void Promise.resolve(
        tool.handler!(
          { question: 'Question ?' },
          { sessionId: 's', toolCallId: 'ask', toolName: tool.name, arguments: {} },
        ),
      ).catch(() => {});
    });
    const run = adapter.run(input(), callbacks, controller.signal);
    const rejected = expect(run).rejects.toThrow('annulée');
    await vi.waitFor(() => expect(callbacks.onQuestion).toHaveBeenCalled());
    controller.abort();
    await rejected;
    expect(fake.session.abort).toHaveBeenCalled();
  });
  it('reports cumulative deduplicated usage before logs, including usage before a budget cancellation', async () => {
    const controller = new AbortController();
    const order: string[] = [];
    callbacks.onEvent = (event) => {
      if (event.kind === 'usage') order.push('event');
    };
    callbacks.onUsage = vi.fn((snapshot) => {
      order.push('usage');
      if ((snapshot.inputTokens ?? 0) >= 20) controller.abort(new Error('Budget dépassé'));
    });
    fake.setOnSend(() => {
      const usage = {
        model: 'real-model',
        inputTokens: 10,
        outputTokens: 2,
        apiCallId: 'call-1',
        copilotUsage: { totalNanoAiu: 50 },
      };
      fake.emit('assistant.usage', usage, { id: 'usage-1' });
      fake.emit('assistant.usage', usage, { id: 'usage-1' });
      fake.emit('assistant.usage', usage, { id: 'usage-other-id' });
      fake.emit('assistant.usage', { ...usage, apiCallId: 'call-2' }, { id: 'usage-2' });
    });
    await expect(adapter.run(input(), callbacks, controller.signal)).rejects.toThrow(
      'Budget dépassé',
    );
    expect(callbacks.onUsage).toHaveBeenCalledTimes(2);
    expect(callbacks.onUsage).toHaveBeenLastCalledWith(
      expect.objectContaining({ inputTokens: 20, outputTokens: 4, cost: 100, unit: 'nano-AIU' }),
    );
    expect(order.slice(0, 2)).toEqual(['usage', 'event']);
    expect(fake.session.abort).toHaveBeenCalled();
  });
  it('preserves unknown costs and partial credit subtotals by model', async () => {
    fake.setOnSend(() => {
      fake.emit('assistant.usage', {
        model: 'A',
        aiCreditsStatus: 'unavailable',
        copilotUsage: { totalNanoAiu: 0 },
      });
      fake.emit('assistant.usage', {
        model: 'B',
        aiCreditsStatus: 'partial',
        copilotUsage: { totalNanoAiu: 7 },
      });
      fake.emit('assistant.message', { messageId: 'answer', content: 'Livrable' });
      fake.emit('session.idle', {});
    });
    const result = await adapter.run(input(), callbacks, new AbortController().signal);
    expect(result.usage?.byModel?.A.cost).toBeUndefined();
    expect(result.usage).toMatchObject({
      cost: 7,
      incompleteCost: true,
      byModel: { A: { incompleteCost: true }, B: { cost: 7, incompleteCost: true } },
    });
  });
  it('keeps incomplete accounting markers after later complete usage events', async () => {
    callbacks.onUsage = vi.fn();
    fake.setOnSend(() => {
      fake.emit('assistant.usage', {
        inputTokens: 10,
        outputTokens: 2,
        copilotUsage: { totalNanoAiu: 50 },
      });
      fake.emit('assistant.usage', { inputTokens: 3 });
      fake.emit('assistant.usage', {
        inputTokens: 4,
        outputTokens: 1,
        copilotUsage: { totalNanoAiu: 0 },
      });
      fake.emit('assistant.message', { messageId: 'answer', content: 'Livrable' });
      fake.emit('session.idle', {});
    });
    const result = await adapter.run(input(), callbacks, new AbortController().signal);
    expect(callbacks.onUsage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ inputTokens: 10, outputTokens: 2, cost: 50 }),
    );
    expect(callbacks.onUsage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        inputTokens: 13,
        outputTokens: 2,
        cost: 50,
        incompleteTokens: true,
        incompleteCost: true,
      }),
    );
    expect(result.usage).toEqual(
      expect.objectContaining({
        inputTokens: 17,
        outputTokens: 3,
        cost: 50,
        incompleteTokens: true,
        incompleteCost: true,
      }),
    );
  });
  it('restores permission filters, handlers and agent config on resume', async () => {
    const run = input();
    run.resumeSessionId = 'previous-session';
    await adapter.run(run, callbacks, new AbortController().signal);
    expect(fake.client.resumeSession).toHaveBeenCalledWith(
      'previous-session',
      expect.objectContaining({
        allowTranscriptRecovery: false,
        tools: expect.objectContaining({
          availableTools: ['studio_read_file', 'studio_ask_human'],
        }),
        agents: expect.objectContaining({ selected: 'feature-studio' }),
      }),
    );
    expect(fake.client.createSession).not.toHaveBeenCalled();
  });
  it('still stops the runtime gracefully when legacy CLI rejects session.detach', async () => {
    fake.session.disconnect.mockRejectedValue(new Error('Unhandled method session.detach'));
    const result = await adapter.run(input(), callbacks, new AbortController().signal);
    expect(result.content).toContain('Bonjour Nora');
    expect(fake.client.stop).toHaveBeenCalled();
    expect(fake.client.forceStop).toHaveBeenCalled();
  });
  it('refuses unavailable model and reasoning before creating a session', async () => {
    const run = input();
    run.step.model = 'unavailable';
    await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
      'n’est pas proposé',
    );
    run.step.model = 'auto';
    run.step.reasoning = 'high';
    await expect(adapter.run(run, callbacks, new AbortController().signal)).rejects.toThrow(
      'niveau de raisonnement',
    );
    expect(fake.client.createSession).not.toHaveBeenCalled();
  });
  it('aborts SDK work and rejects partial output when human cancels', async () => {
    const controller = new AbortController();
    fake.setOnSend(() => {
      fake.emit('assistant.message_delta', { messageId: 'x', deltaContent: 'Partiel' });
      controller.abort();
    });
    await expect(adapter.run(input(), callbacks, controller.signal)).rejects.toThrow('annulée');
    expect(fake.session.abort).toHaveBeenCalled();
    expect(fake.session.disconnect).toHaveBeenCalled();
  });
  it('wait timeout aborts runtime rather than merely abandoning the wait', async () => {
    vi.useFakeTimers();
    fake.setOnSend(() => {});
    const run = input();
    run.settings.timeoutMinutes = 1;
    const result = adapter.run(run, callbacks, new AbortController().signal);
    const rejected = expect(result).rejects.toThrow('Délai maximal');
    await vi.waitFor(() => expect(fake.session.send).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(60_001);
    await rejected;
    expect(fake.session.abort).toHaveBeenCalled();
  });
  it('propagates quota errors rather than treating stream as a successful artifact', async () => {
    fake.setOnSend(() =>
      fake.emit('session.error', { message: 'Quota épuisé', errorType: 'quota' }),
    );
    await expect(adapter.run(input(), callbacks, new AbortController().signal)).rejects.toThrow(
      'Quota épuisé',
    );
  });
  it('does not finalize an aborted idle or incomplete message', async () => {
    fake.setOnSend(() => {
      fake.emit('assistant.message', { content: 'Partiel' });
      fake.emit('session.idle', { aborted: true });
    });
    await expect(adapter.run(input(), callbacks, new AbortController().signal)).rejects.toThrow(
      'annulée',
    );
    fake.setOnSend(() => {
      fake.emit('assistant.message_delta', { deltaContent: 'Partiel', messageId: 'x' });
      fake.emit('session.idle', {});
    });
    await expect(adapter.run(input(), callbacks, new AbortController().signal)).rejects.toThrow(
      'sans livrable final',
    );
  });
});

describe('human questions and canonical approved context', () => {
  it('parses strict review reports and never invents a pass for unstructured text', () => {
    expect(parseReview('Looks fine')).toBeUndefined();
    expect(
      parseReview(
        '```feature-studio-review\n{"verdict":"changes_requested","summary":"Bug observé","findings":[{"id":"bug","severity":"blocking","message":"Corriger","file":"app.ts","line":5}]}\n```',
      ),
    ).toMatchObject({ verdict: 'changes_requested', findings: [{ id: 'bug', line: 5 }] });
    expect(() =>
      parseReview(
        '```feature-studio-review\n{"verdict":"pass","summary":"OK","findings":[{"id":"bug","severity":"blocking","message":"Bug"}]}\n```',
      ),
    ).toThrow('contradictoire');
    expect(() =>
      parseReview(
        '```feature-studio-review\n{"verdict":"pass","summary":"OK","findings":[],"approved":true}\n```',
      ),
    ).toThrow('contrat');
  });
  it('extracts strict question JSON and preserves normal JSON code examples', () => {
    const text =
      '# Spec\n```json\n{"name":"example"}\n```\n```feature-studio-questions\n{"questions":[{"id":"scope","text":"Quel périmètre ?","choices":["A","B"]}]}\n```';
    expect(parseQuestions(text)).toEqual({
      content: '# Spec\n```json\n{"name":"example"}\n```',
      questions: [{ id: 'scope', text: 'Quel périmètre ?', choices: ['A', 'B'] }],
    });
  });
  it.each([
    '```feature-studio-questions\n{',
    '```feature-studio-questions\n{"questions":[{"id":"constructor","text":"Danger"}]}\n```',
    '```feature-studio-questions\n{"questions":[{"id":"q","text":"A"},{"id":"q","text":"B"}]}\n```',
    '```feature-studio-questions\n{"questions":[{"id":"q","text":"A","answer":"invented"}]}\n```',
  ])('refuses malformed or ambiguous question payload %s', (text) =>
    expect(() => parseQuestions(text)).toThrow(),
  );
  it('includes only latest approved attempts in currently approved steps', () => {
    const run = input();
    const old = {
      ...run.attempt,
      status: 'approved' as const,
      artifact: { name: 'spec', content: 'OBSOLETE', updatedAt: '' },
    };
    const current = { ...old, artifact: { name: 'spec', content: 'CURRENT', updatedAt: '' } };
    run.step.dependsOn = ['upstream'];
    run.feature.steps.push({
      ...run.step,
      id: 'upstream',
      status: 'approved',
      attempts: [old, current],
    });
    run.feature.steps.push({ ...run.step, id: 'stale', status: 'stale', attempts: [old] });
    const prompt = buildPrompt(run);
    expect(prompt).toContain('CURRENT');
    expect(prompt).not.toContain('OBSOLETE');
  });
});
