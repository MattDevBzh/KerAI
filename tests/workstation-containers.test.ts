import { expect, it, vi } from 'vitest';
import {
  containerEnvironment,
  inspectContainerEngine,
  parseContainers,
  sameContainerTarget,
  selectContainerProbe,
} from '../src/host/workstation/containers';
import type { ContainerProbe } from '../src/host/workstation/containers';
const id = 'a'.repeat(64);
const options = { executable: async () => '/podman', env: {}, platform: 'linux' as const };
const podmanJson = JSON.stringify([
  {
    Id: id,
    Names: ['api'],
    Image: 'api:latest',
    State: 'running',
    Status: 'Up',
    Labels: { 'io.podman.compose.project': 'demo', 'com.docker.compose.service': 'api' },
    Ports: [{ host_ip: '127.0.0.1', host_port: 8080, container_port: 80, protocol: 'tcp' }],
  },
]);
it('normalizes Docker and Podman names, labels, full IDs and port objects', () => {
  expect(parseContainers(podmanJson)[0]).toMatchObject({
    id,
    name: 'api',
    composeProject: 'demo',
    composeService: 'api',
    ports: '127.0.0.1:8080→80/tcp',
  });
  expect(
    parseContainers(
      JSON.stringify({
        ID: id,
        Names: 'db',
        Labels: 'com.docker.compose.project=stack,com.docker.compose.service=db',
        Ports: '5432/tcp',
      }),
    )[0],
  ).toMatchObject({ id, name: 'db', composeProject: 'stack', ports: '5432/tcp' });
  expect(parseContainers('[{"Id":"short"}]')).toEqual([]);
});
it('pins native Linux Podman explicitly to its local engine', async () => {
  const run = vi.fn(async (_exe: string, _args: string[]) => podmanJson);
  const probe = await inspectContainerEngine('podman', { ...options, run });
  expect(probe.snapshot).toMatchObject({
    engine: 'podman',
    available: true,
    context: 'local',
    local: true,
  });
  expect(probe.args).toEqual(['--remote=false']);
  expect(run.mock.calls[0][1]).toEqual([
    '--remote=false',
    'ps',
    '-a',
    '--no-trunc',
    '--format',
    'json',
  ]);
});
it.each(['win32', 'darwin'] as const)(
  'uses the verified local Podman machine on %s and pins its URI and identity',
  async (platform) => {
    const run = vi.fn(async (_exe: string, args: string[]) =>
      args[0] === 'system'
        ? JSON.stringify([
            {
              Name: 'dev',
              URI: 'ssh://core@127.0.0.1:54321/run/podman.sock',
              Identity: '/keys/dev',
              Default: true,
              IsMachine: true,
            },
          ])
        : podmanJson,
    );
    const probe = await inspectContainerEngine('podman', { ...options, platform, run });
    expect(probe.snapshot.available).toBe(true);
    expect(probe.args).toEqual([
      '--url',
      'ssh://core@127.0.0.1:54321/run/podman.sock',
      '--identity',
      '/keys/dev',
    ]);
    expect(probe.snapshot.context).toBe('dev');
  },
);
it('supports older Podman machine metadata by checking the VM SSH port', async () => {
  const run = vi.fn(async (_exe: string, args: string[]) => {
    if (args[0] === 'system')
      return JSON.stringify([
        { Name: 'dev-root', URI: 'ssh://root@127.0.0.1:54321/run/podman.sock', Default: true },
      ]);
    if (args[0] === 'machine')
      return args[1] === 'list' ? '[{"Name":"dev"}]' : '[{"SSHConfig":{"Port":54321}}]';
    return podmanJson;
  });
  expect(
    (await inspectContainerEngine('podman', { ...options, platform: 'win32', run })).snapshot
      .available,
  ).toBe(true);
});
it('rejects remote Podman connections and reports missing or stopped machines', async () => {
  const run = vi.fn(
    async () =>
      '[{"Name":"prod","URI":"ssh://user@prod.example/run/podman.sock","Default":true,"IsMachine":true}]',
  );
  expect(
    (await inspectContainerEngine('podman', { ...options, platform: 'win32', run })).snapshot.error,
  ).toContain('distante');
  expect(run).toHaveBeenCalledTimes(1);
  expect(
    (
      await inspectContainerEngine('podman', {
        ...options,
        platform: 'darwin',
        run: async () => '[]',
      })
    ).snapshot.error,
  ).toContain('Aucune connexion');
  expect(
    (
      await inspectContainerEngine('podman', {
        ...options,
        run: async () => {
          throw Error('engine stopped');
        },
      })
    ).snapshot.error,
  ).toContain('engine stopped');
});
it('preserves Docker context selection and refuses unverified remote overrides', async () => {
  const run = vi.fn(async (_exe: string, args: string[]) =>
    args[0] === 'context' ? 'unix:///docker.sock' : '',
  );
  const probe = await inspectContainerEngine('docker', {
    ...options,
    env: { DOCKER_CONTEXT: 'desktop-linux', DOCKER_HOST: 'tcp://remote' },
    run,
  });
  expect(probe.args).toEqual(['--context', 'desktop-linux']);
  expect(probe.snapshot.available).toBe(true);
  expect(
    (
      await inspectContainerEngine('docker', {
        ...options,
        env: { DOCKER_HOST: 'tcp://remote' },
        run,
      })
    ).snapshot.available,
  ).toBe(false);
});
it('auto prefers available Podman, falls back to Docker, and honours explicit choices', () => {
  const podman: ContainerProbe = {
    executable: 'podman',
    args: [],
    snapshot: {
      engine: 'podman',
      available: false,
      context: '',
      local: false,
      containers: [],
      error: 'Podman arrêté',
    },
  };
  const docker: ContainerProbe = {
    ...podman,
    snapshot: { ...podman.snapshot, engine: 'docker', available: true },
  };
  expect(selectContainerProbe('auto', [podman, docker])).toBe(docker);
  expect(selectContainerProbe('podman', [podman, docker])).toBe(podman);
  podman.snapshot.available = true;
  expect(selectContainerProbe('auto', [podman, docker])).toBe(podman);
});
it('rejects stale provider or endpoint and removes ambient routing overrides', () => {
  const snapshot = {
    engine: 'podman' as const,
    target: 'one',
    available: true,
    local: true,
    context: 'local',
    containers: [],
  };
  expect(sameContainerTarget(snapshot, { engine: 'docker', target: 'one', context: 'local' })).toBe(
    false,
  );
  expect(sameContainerTarget(snapshot, { engine: 'podman', target: 'old', context: 'local' })).toBe(
    false,
  );
  expect(sameContainerTarget(snapshot, { engine: 'podman', target: 'one', context: 'local' })).toBe(
    true,
  );
  expect(
    containerEnvironment({
      PATH: 'keep',
      DOCKER_HOST: 'no',
      CONTAINER_HOST: 'no',
      CONTAINER_CONNECTION: 'no',
      CONTAINER_SSHKEY: 'no',
    }),
  ).toEqual({ PATH: 'keep' });
});
