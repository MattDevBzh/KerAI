import { CopilotClient, type SpawnedStdioRuntimeConnection } from '@microsoft/copilot-sdk';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { CopilotCliAdapter } from '../src/host/CopilotCliAdapter';
import type { RunInput } from '../src/shared/types';

const cli = process.env.FEATURE_STUDIO_CATALOG_CLI;
it.skipIf(!cli).each([false, true])(
  'SDK2 real subprocess lifecycle, scoped search and structured output; native process=%s',
  async (nativeProcess) => {
    const root = await mkdtemp(join(tmpdir(), 'kerai-sdk2-'));
    const requests: Record<string, any>[] = [];
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      requests.push(JSON.parse(body));
      const launchProcess = nativeProcess && requests.length === 1;
      const shell = process.platform === 'win32' ? 'powershell' : 'bash';
      const command =
        process.platform === 'win32'
          ? `& '${process.execPath.replaceAll("'", "''")}' -e "setTimeout(()=>{},4000)"`
          : `"${process.execPath}" -e "setTimeout(()=>{},4000)"`;
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          id: 'local',
          object: 'chat.completion',
          created: 1,
          model: 'fixture',
          choices: [
            {
              index: 0,
              message: launchProcess
                ? {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'async-child',
                        type: 'function',
                        function: {
                          name: shell,
                          arguments: JSON.stringify({
                            command,
                            description: 'Local asynchronous process fixture',
                            mode: 'async',
                          }),
                        },
                      },
                    ],
                  }
                : {
                    role: 'assistant',
                    content: nativeProcess
                      ? '# Bilan local'
                      : JSON.stringify({ content: '# Bilan local', questions: [], review: null }),
                  },
              finish_reason: launchProcess ? 'tool_calls' : 'stop',
            },
          ],
          usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
        }),
      );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = (server.address() as { port: number }).port;
    let starts = 0,
      stops = 0;
    const pids: number[] = [];
    const snapshots: { models: string[]; credits?: string }[] = [];
    let terminalObserved = false;
    let recoveryCapable = false;
    const adapter = new CopilotCliAdapter({
      cliPath: cli!,
      storagePath: join(root, 'storage'),
      launcherPath: resolve('scripts/copilot-launcher.js'),
      getTools: async () =>
        nativeProcess
          ? []
          : [
              'studio_read_file',
              ...Array.from({ length: 20 }, (_, i) => `studio_devops_read_${i}`),
            ].map((name) => ({
              name,
              description: name,
              parameters: { type: 'object', properties: {} },
              handler: () => ({ resultType: 'success', textResultForLlm: 'local' }),
            })),
      clientFactory: (options) => {
        starts++;
        expect(options.runtime?.kind).toBe('spawned-stdio');
        const client = new CopilotClient({
          ...options,
          github: { useLoggedInUser: false },
          runtime: {
            ...(options.runtime as SpawnedStdioRuntimeConnection),
            env: {
              ...(options.runtime as SpawnedStdioRuntimeConnection).env,
              COPILOT_HOME: join(root, 'home'),
            },
          },
        });
        const start = client.start.bind(client),
          stop = client.stop.bind(client);
        client.start = async () => {
          await start();
          const launch = JSON.parse(
            await readFile((options.runtime as SpawnedStdioRuntimeConnection).args![0], 'utf8'),
          );
          pids.push(JSON.parse(await readFile(launch.statusPath, 'utf8')).pid);
        };
        client.stop = async () => {
          stops++;
          return stop();
        };
        client.getAuthStatus = async () => ({ isAuthenticated: true });
        client.listModels = async () => [
          {
            id: 'fixture',
            name: 'Local',
            capabilities: { supports: {}, limits: { max_context_window_tokens: 128000 } },
          },
        ];
        const create = client.createSession.bind(client);
        client.createSession = async (config) => {
          const session = await create({
            ...config,
            model: 'fixture',
            github: { capi: { enabled: false } },
            inference: {
              ...config.inference,
              defaultProvider: 'local',
              providers: [
                {
                  name: 'local',
                  type: 'openai',
                  baseUrl: `http://127.0.0.1:${port}`,
                  apiKey: 'fixture',
                },
              ],
            },
          });
          recoveryCapable = session.capabilities.ui?.autoModeRecovery === true;
          // Cross-check cumulative metrics separately. Never add them to assistant.usage.
          const disconnect = session.disconnect.bind(session);
          session.disconnect = async () => {
            try {
              const metrics = await session.rpc.usage.getMetrics();
              snapshots.push({
                models: Object.keys(metrics.modelMetrics),
                credits: metrics.aiCreditsStatus,
              });
            } finally {
              await disconnect();
            }
          };
          return session;
        };
        return client;
      },
    });
    const input = {
      feature: {
        id: 'local',
        ...(nativeProcess
          ? { execution: { mode: 'copilot-native', permissionMode: 'manual' } }
          : {}),
        title: 'Local',
        description: 'Fixture',
        workflowId: 'local',
        steps: [],
        budget: { maxRuns: 0, maxPromptChars: 60000, modelProfile: 'current', maxToolTurns: 4 },
      },
      step: {
        id: 'step',
        attempts: [],
        name: 'Local',
        description: 'Répondre',
        agentId: 'local',
        skills: [],
        dependsOn: [],
        policy: 'read-only',
        artifact: 'report.md',
      },
      attempt: { id: 'a', feedback: '', answers: {} },
      agent: {
        id: 'local',
        name: 'Local',
        description: 'Local',
        instructions: 'Répondre',
        tools: ['read'],
        skills: [],
      },
      skills: [],
      workspacePath: root,
      settings: {
        defaultModel: 'fixture',
        timeoutMinutes: 1,
        testCommands: [],
        testPaths: [],
        hooks: [],
      },
      preparedPrompt: 'Réponds Bilan local.',
    } as unknown as RunInput;
    try {
      for (let i = 0; i < 2; i++) {
        const result = await adapter.run(
          input,
          {
            onEvent() {},
            onSession() {},
            onQuestion: async () => 'Arrêter',
            onNativePermission: async () => true,
            onNativeActivity: (activity) => {
              if (['bash', 'powershell'].includes(activity.tool)) terminalObserved = true;
            },
          },
          new AbortController().signal,
        );
        expect(result.content).toBe('# Bilan local');
        if (nativeProcess && i === 0) {
          expect(terminalObserved).toBe(true);
          expect(stops).toBe(1);
          expect(() => process.kill(pids[0], 0)).toThrow();
        }
      }
      expect(snapshots).toHaveLength(2);
      for (const snapshot of snapshots) {
        expect(snapshot.models.length).toBeGreaterThan(0);
        expect(snapshot.credits).toBe('unavailable');
      }
      expect(starts).toBe(nativeProcess ? 2 : 1);
      expect(stops).toBe(nativeProcess ? 1 : 0);
      if (nativeProcess) expect(pids[0]).not.toBe(pids.at(-1));
      expect(recoveryCapable).toBe(false); // Local BYOK does not enroll GitHub Auto recovery.
      // A completed async shell can emit an additional runtime-owned continuation.
      if (nativeProcess) expect(requests.length).toBeGreaterThanOrEqual(3);
      else expect(requests).toHaveLength(2);
      for (const request of nativeProcess ? [] : requests) {
        expect(request.response_format?.type).toBe('json_schema');
        const names = request.tools?.map((t: any) => t.function?.name) ?? [];
        expect(names).toContain('tool_search_tool');
        expect(names).toContain('studio_read_file');
        expect(names).not.toContain('studio_devops_read_0');
        expect(names).not.toContain('bash');
      }
    } finally {
      await adapter.dispose();
      server.close();
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);
