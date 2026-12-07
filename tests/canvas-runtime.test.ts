import {
  CopilotClient,
  RuntimeConnection,
  type CreateSessionOptions,
} from '@microsoft/copilot-sdk';
import { expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { CopilotLaunch } from '../src/host/CopilotLaunch';
import { copilotCanvas, CANVAS_TOOLS } from '../src/host/CopilotCanvas';
import { mutateCanvases } from '../src/core/canvas';
import type { SessionCanvas } from '../src/shared/canvas';

const cli = process.env.FEATURE_STUDIO_CATALOG_CLI;
it.skipIf(!cli)(
  'real CLI Canvas registration, bidirectional updates, conflicts and reconnect without inference',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'kerai-native-canvas-'));
    const launch = await CopilotLaunch.create(cli!, root);
    const client = new CopilotClient({
      mode: 'coding-agent',
      runtime: RuntimeConnection.forSpawnedStdio({
        path: resolve('scripts/copilot-launcher.js'),
        args: [launch.configPath, '--no-remote', '--disable-builtin-mcps'],
        env: { ...process.env, COPILOT_HOME: join(root, 'profile') },
        workingDirectory: root,
        baseDirectory: join(root, 'runtime'),
      }),
      github: { useLoggedInUser: false },
      observability: { logLevel: 'none' },
    });
    let documents: SessionCanvas[] = [];
    const controller = new AbortController();
    const model = createServer(async (request, response) => {
      for await (const _chunk of request) {
        /* Consume the local fixture request. */
      }
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          id: 'local-response',
          object: 'chat.completion',
          created: 1,
          model: 'fixture',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'Fixture locale terminée.' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
    });
    model.listen(0, '127.0.0.1');
    await once(model, 'listening');
    const port = (model.address() as { port: number }).port;
    const provider = () =>
      copilotCanvas(
        {
          onEvent() {},
          onSession() {},
          getCanvases: () => structuredClone(documents),
          onCanvas: async (command) => {
            documents = mutateCanvases(documents, command, 'agent');
            return documents.find((c) => c.id === command.id);
          },
        },
        controller.signal,
        (text) => text,
      );
    const config: CreateSessionOptions = {
      model: 'fixture',
      github: { capi: { enabled: false } },
      inference: {
        defaultProvider: 'fixture',
        providers: [
          {
            name: 'fixture',
            ...{
              type: 'openai',
              baseUrl: `http://127.0.0.1:${port}`,
              apiKey: 'unused-no-inference',
            },
          },
        ],
      },
      workingDirectory: root,
      enableConfigDiscovery: false,
      hooks: { enableRepositoryHooks: false },
      skills: { enabled: false },
      plugins: { directories: [] },
      state: { memory: { enabled: false } },
      extensions: { enabled: false },
      canvases: {
        requestRenderer: true,
        provider: { id: 'kerai', name: 'KerAI' },
        definitions: [provider()],
      },
      tools: { availableTools: CANVAS_TOOLS },
      permissions: { onRequest: () => ({ kind: 'denied-interactively-by-user' }) },
    };
    try {
      await client.start();
      const session = await client.createSession(config);
      await session.rpc.tools.initializeAndValidate();
      const names = (await session.rpc.tools.getCurrentMetadata()).tools!.map((t) => t.name);
      for (const name of CANVAS_TOOLS) expect(names).toContain(name);
      expect(
        (await session.rpc.canvas.list()).canvases.some((c) => c.canvasId === 'workspace'),
      ).toBe(true);
      await session.rpc.canvas.open({
        canvasId: 'workspace',
        instanceId: 'native-plan',
        input: { title: 'Plan réel', kind: 'document' },
      });
      expect(documents[0].title).toBe('Plan réel');
      const invoke = (actionName: string, input: Record<string, unknown>) =>
        session.rpc.canvas.action.invoke({
          instanceId: 'native-plan',
          actionName,
          input: input as never,
        });
      await invoke('update', {
        id: 'native-plan',
        expectedRevision: 1,
        value: { title: 'Plan réel', kind: 'document', content: 'Écrit par le SDK', cards: [] },
      });
      expect(documents[0].content).toBe('Écrit par le SDK');
      documents = mutateCanvases(
        documents,
        {
          action: 'update',
          id: 'native-plan',
          expectedRevision: 2,
          value: { title: 'Plan réel', kind: 'document', content: 'Modifié par Matt', cards: [] },
        },
        'human',
      );
      expect(JSON.stringify(await invoke('read', { id: 'native-plan' }))).toContain(
        'Modifié par Matt',
      );
      const conflict = await invoke('update', {
        id: 'native-plan',
        expectedRevision: 2,
        value: { title: 'Plan réel', kind: 'document', content: 'Conflit', cards: [] },
      }).catch((e) => String(e));
      expect(JSON.stringify(conflict)).toContain('chang');
      expect(documents[0].content).toBe('Modifié par Matt');
      // The CLI creates its durable journal on the first turn. This uses a local scripted
      // response, never an external model, to exercise a genuine persisted resume.
      await session.sendAndWait(
        { prompt: 'Fixture locale : conserver cette conversation.' },
        30_000,
      );
      await client.rpc.sessions.save({ sessionId: session.sessionId });
      await session.disconnect();
      const resumed = await client.resumeSession(session.sessionId, {
        ...config,
        canvases: { ...config.canvases, definitions: [provider()] },
        allowTranscriptRecovery: false,
      });
      await resumed.rpc.canvas.open({
        canvasId: 'workspace',
        instanceId: 'reopened',
        input: { id: 'native-plan' },
      });
      expect(documents).toHaveLength(1);
      expect(
        JSON.stringify(
          await resumed.rpc.canvas.action.invoke({
            instanceId: 'reopened',
            actionName: 'read',
            input: { id: 'native-plan' },
          }),
        ),
      ).toContain('Modifié par Matt');
      await resumed.disconnect();
    } finally {
      model.closeAllConnections();
      await new Promise<void>((resolve) => model.close(() => resolve()));
      controller.abort();
      await client.stop();
      await launch.stop();
      await launch.dispose();
      await rm(root, { force: true, recursive: true });
    }
  },
  60_000,
);
