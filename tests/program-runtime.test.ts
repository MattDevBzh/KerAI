import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CopilotClient, RuntimeConnection } from '@microsoft/copilot-sdk';
import { z } from 'zod';
import { expect, it } from 'vitest';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { CopilotLaunch } from '../src/host/CopilotLaunch';

const cli = process.env.FEATURE_STUDIO_CATALOG_CLI;
it.skipIf(!cli || process.env.FEATURE_STUDIO_EXPECTED_CLI === '1.0.122')(
  'runs a read-only program against a synthetic log with no additional tools',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'kerai-program-'));
    const launch = await CopilotLaunch.create(cli!, root);
    // No project, shell, account, live model or user logs. The only reader returns this fixture.
    const rows = [
      { source: 'server.log', line: 9, status: 'ok', detail: 'routine' },
      { source: 'server.log', line: 10, status: 'error', detail: 'connection refused' },
      { source: 'tests.jsonl', line: 37, status: 'failed', detail: 'retry timed out' },
      { source: 'tests.jsonl', line: 42, status: 'passed', detail: 'retry ok' },
    ];
    const expected = rows.filter((row) => ['failed', 'error'].includes(row.status));
    const code = [
      "const data = await tools.call('fixture_read',{});",
      "if (data.isError) throw Error('Read failed');",
      "return JSON.parse(data.content).filter(r => ['failed', 'error'].includes(r.status));",
    ].join('\n');
    const requests: { messages: { role: string; content: string }[] }[] = [];
    const permissions: string[] = [];
    let scenario: 'direct' | 'program' | 'refused' = 'direct';
    let reads = 0;
    const server = createServer(async (req, res) => {
      let text = '';
      for await (const chunk of req) text += chunk;
      requests.push(JSON.parse(text));
      const first = requests.length === 1;
      const call =
        scenario === 'direct'
          ? { name: 'fixture_read', arguments: '{}' }
          : { name: 'run_program', arguments: JSON.stringify({ code }) };
      const message = first
        ? {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                type: 'function',
                id: 'local-log',
                function: call,
              },
            ],
          }
        : { role: 'assistant', content: 'Done' };
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          id: 'local',
          object: 'chat.completion',
          created: 1,
          model: 'fixture',
          choices: [{ index: 0, message, finish_reason: first ? 'tool_calls' : 'stop' }],
          usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
        }),
      );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = (server.address() as { port: number }).port;
    const client = new CopilotClient({
      mode: 'coding-agent',
      runtime: RuntimeConnection.forSpawnedStdio({
        path: resolve('scripts/copilot-launcher.js'),
        args: [
          launch.configPath,
          '--no-remote',
          '--no-custom-instructions',
          '--disable-builtin-mcps',
        ],
        workingDirectory: root,
        env: { PATH: process.env.PATH ?? '', HOME: root, COPILOT_HOME: join(root, 'home') },
        baseDirectory: root,
      }),
      github: { useLoggedInUser: false },
      observability: { logLevel: 'none' },
    });
    try {
      await client.start();

      for (const mode of ['direct', 'program', 'refused'] as const) {
        scenario = mode;
        permissions.length = 0;
        requests.length = 0;
        reads = 0;
        const names = mode === 'direct' ? ['fixture_read'] : ['fixture_read', 'run_program'];
        const session = await client.createSession({
          model: 'fixture',
          github: { capi: { enabled: false } },
          inference: {
            defaultProvider: 'local',
            providers: [
              {
                name: 'local',
                type: 'openai',
                baseUrl: 'http://127.0.0.1:' + port,
                apiKey: 'fixture',
              },
            ],
          },
          workingDirectory: root,
          enableConfigDiscovery: false,
          tools: {
            programmaticToolCalling: { enabled: mode !== 'direct' },
            availableTools: names,
            definitions: [
              {
                name: 'fixture_read',
                description: 'Read the synthetic log as a JSON array.',
                parameters: z.toJSONSchema(z.object({})),
                defer: 'never',
                handler: () => {
                  reads++;
                  return { resultType: 'success', textResultForLlm: JSON.stringify(rows) };
                },
              },
            ],
          },
          hooks: { enableRepositoryHooks: false },
          instructions: { skipCustomInstructions: true },
          skills: { enabled: false, directories: [] },
          plugins: { directories: [] },
          mcp: { servers: {} },
          state: { memory: { enabled: false } },
          permissions: {
            onRequest: (r) => {
              const key = r.kind === 'custom-tool' ? r.toolName : r.kind;
              permissions.push(key);
              return mode !== 'refused' && r.kind === 'custom-tool' && names.includes(key)
                ? { kind: 'approve-once' }
                : { kind: 'reject' };
            },
          },
        });
        try {
          await session.rpc.tools.initializeAndValidate();
          expect(
            (await session.rpc.tools.getCurrentMetadata()).tools?.map((t) => t.name).sort(),
          ).toEqual([...names].sort());
          await session.sendAndWait({ prompt: 'Filter the local log.' }, 20000);
          if (mode === 'refused') {
            expect(reads).toBe(0);
            expect(permissions).toEqual(['run_program']);
            continue;
          }
          expect(reads).toBe(1);
          expect(permissions).toEqual(
            mode === 'direct' ? ['fixture_read'] : ['run_program', 'fixture_read'],
          );
          expect(requests).toHaveLength(2);
          const data = requests[1].messages.at(-1)!;
          expect(data.role).toBe('tool');
          expect(JSON.parse(data.content)).toEqual(mode === 'direct' ? rows : expected);
        } finally {
          await session.disconnect();
        }
      }
    } finally {
      server.close();
      await client.stop();
      await launch.dispose();
      await rm(root, { recursive: true, force: true });
    }
  },
  40000,
);
