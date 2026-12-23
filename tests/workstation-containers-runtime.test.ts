import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { inspectContainerEngine, containerEnvironment } from '../src/host/workstation/containers';
import { run } from '../src/host/workstation/system';

it.skipIf(process.env.KERAI_CONTAINER_SMOKE !== '1').each(['docker', 'podman'] as const)(
  'controls a real %s container and captures its logs',
  async (engine) => {
    const execute: typeof run = (exe, args, cwd, env, timeout, stderr) =>
      engine === 'podman' && process.env.KERAI_CONTAINER_SUDO === '1'
        ? run('sudo', ['-n', exe, ...args], cwd, env, timeout, stderr)
        : run(exe, args, cwd, env, timeout, stderr);
    const options = { run: execute, executable: async () => engine };
    const initial = await inspectContainerEngine(engine, options);
    expect(initial.snapshot.error).toBeUndefined();
    expect(initial.snapshot.available).toBe(true);
    const name = 'kerai-test-' + randomUUID();
    const invoke = (args: string[], timeout = 30000) =>
      execute(
        initial.executable,
        [...initial.args, ...args],
        undefined,
        containerEnvironment(),
        timeout,
        true,
      );
    try {
      await invoke(
        [
          'run',
          '-d',
          '--name',
          name,
          '--label',
          'com.docker.compose.project=kerai-test',
          '--network',
          'none',
          'docker.io/library/busybox:1.37.0',
          'sh',
          '-c',
          'echo kerai-container-ready; exec sleep 600',
        ],
        120000,
      );
      const listed = await inspectContainerEngine(engine, options);
      const container = listed.snapshot.containers.find((c) => c.name === name)!;
      expect(container).toMatchObject({ state: 'running', composeProject: 'kerai-test' });
      expect(container.id).toMatch(/^[a-f0-9]{64}$/);
      await invoke(['restart', container.id]);
      expect(await invoke(['logs', '--tail', '1500', '--timestamps', container.id])).toContain(
        'kerai-container-ready',
      );
      await invoke(['stop', '--time', '1', container.id]);
      expect(
        (await inspectContainerEngine(engine, options)).snapshot.containers.find(
          (c) => c.id === container.id,
        )?.state,
      ).not.toBe('running');
      await invoke(['start', container.id]);
      expect(
        (await inspectContainerEngine(engine, options)).snapshot.containers.find(
          (c) => c.id === container.id,
        )?.state,
      ).toBe('running');
    } finally {
      await invoke(['rm', '-f', name]).catch(() => undefined);
    }
  },
  240000,
);
