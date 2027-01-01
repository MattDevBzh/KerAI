import { it, expect } from 'vitest';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, posix } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { AgentRegistry } from '../src/core/registry';
import { KitService, validateKit } from '../src/host/KitService';
import { bundledKits } from '../src/shared/bundledKits';
import { bundledCanvasTemplates } from '../src/shared/canvas';
import { resolveAgentProfile } from '../src/shared/agentInheritance';
import { sessionStarters } from '../src/shared/sessionStarters';
import { TaskDraftStore } from '../src/host/TaskDraftStore';
import { mutateCanvases } from '../src/core/canvas';

it('installs all six kits into a fresh user catalogue without conflicts, orphans or legacy duplicates', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-catalog-'));
  try {
    const registry = new AgentRegistry(join(root, 'repo'), resolve('defaults'), join(root, 'user'));
    await mkdir(registry.workspacePath);
    await mkdir(registry.userPath);
    const original = await registry.load();
    const kits = new KitService(registry);
    const covered = new Set<string>();
    for (const definition of bundledKits) {
      const bundle = await kits.preset(definition.id);
      for (const node of validateKit(bundle).nodes) covered.add(node.ref);
      const preview = await kits.preview(bundle);
      expect(preview.canInstall, definition.id).toBe(true);
      await kits.install(preview.token);
    }
    const installed = await registry.load();
    expect(installed.notices).toEqual([]);
    for (const [kind, before, after] of [
      ['agent', original.agents, installed.agents],
      ['skill', original.skills, installed.skills],
      ['workflow', original.workflows, installed.workflows],
    ] as const) {
      expect(after.map((item) => item.id).sort()).toEqual(before.map((item) => item.id).sort());
      expect(before.every((item) => covered.has(`${kind}:${item.id}`))).toBe(true);
    }
    expect(installed.agents.every((agent) => agent.source === 'user')).toBe(true);
    const audit = JSON.parse(await readFile(resolve('docs/atelier-v2/decisions.json'), 'utf8'));
    expect(audit.decisions).toHaveLength(74);
    for (const decision of audit.decisions)
      expect(covered.has(`${decision.kind}:${decision.target}`)).toBe(true);
    expect(audit.after).toMatchObject({
      agents: installed.agents.length,
      skills: installed.skills.length,
      kits: bundledKits.length,
      workflows: installed.workflows.length,
      canvas: bundledCanvasTemplates.length,
    });
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

it('creates an independent session Canvas from every supplied work surface', () => {
  for (const template of bundledCanvasTemplates) {
    const [canvas] = mutateCanvases(
      [],
      {
        action: 'create',
        id: template.id,
        value: {
          title: template.title,
          kind: template.kind,
          content: template.content,
          cards: template.cards,
        },
      },
      'human',
    );
    expect(canvas.kind).toBe(template.kind);
    expect(canvas.content).toBe(template.content);
    expect(canvas.cards).toEqual(template.cards);
    canvas.cards.push({ id: 'human', title: 'Ajout humain', description: '', status: 'todo' });
    expect(template.cards.some((card) => card.id === 'human')).toBe(false);
  }
});

it('roundtrips every offered session starter through durable drafts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-drafts-'));
  try {
    const store = new TaskDraftStore(root);
    for (const starter of sessionStarters) {
      const id = randomUUID();
      await store.change(id, 0, {
        id,
        revision: 0,
        title: starter.label,
        description: '',
        starter: starter.id,
        projectIds: [],
        isolated: true,
        permissionMode: 'manual',
        images: [],
        updatedAt: new Date().toISOString(),
      });
    }
    expect((await new TaskDraftStore(root).list()).map((draft) => draft.starter).sort()).toEqual(
      sessionStarters.map((starter) => starter.id).sort(),
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

const kitRoles: Record<string, string[]> = {
  copilot: ['debug', 'dev', 'observer', 'orchestrator', 'plan', 'review', 'tests'],
  interface: ['design', 'navigator', 'plan', 'review', 'tests'],
  devops: [
    'delivery',
    'devops-implement',
    'devops-plan',
    'devops-pr',
    'devops-pr-admin',
    'devops-review',
    'devops-validate',
  ],
  documentation: ['doc-review', 'doc-write'],
  presentation: ['doc-review', 'present-slides'],
  'code-audit': ['audit-inspect', 'doc-write', 'review'],
};

it.each(bundledKits)(
  'installs $id alone with its own roles, resources and phase boundaries',
  async (kit) => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-solo-'));
    try {
      const registry = new AgentRegistry(
        join(root, 'repo'),
        resolve('defaults'),
        join(root, 'user'),
      );
      await mkdir(registry.workspacePath);
      await mkdir(registry.userPath);
      const original = await registry.load();
      const service = new KitService(registry);
      const bundle = await service.preset(kit.id);
      expect(bundle.metadata.version).toBe('3.0.0');
      const paths = new Set(bundle.files.map((file) => file.path));
      for (const file of bundle.files.filter((file) => file.path.endsWith('/SKILL.md'))) {
        const base = posix.dirname(file.path);
        const markdown = Buffer.from(file.base64, 'base64').toString('utf8');
        for (const [, ref] of markdown.matchAll(/\]\((?![a-z]+:)([^)#\s]+)/gi)) {
          const path = posix.join(base, ref);
          expect(
            path.startsWith(base + '/') || path.startsWith('feature-studio/kit/templates/'),
            path,
          ).toBe(true);
          expect(paths.has(path), path).toBe(true);
        }
      }
      const preview = await service.preview(bundle);
      expect(preview.canInstall).toBe(true);
      await service.install(preview.token);
      const data = await registry.load();
      expect(data.notices).toEqual([]);
      const roles = data.agents.filter((agent) => agent.source === 'user');
      expect(roles.map((agent) => agent.id).sort()).toEqual(
        kitRoles[kit.id].map((id) => 'fs-' + id).sort(),
      );
      for (const role of roles) {
        const { instructions, skills, tools, policy } = original.agents.find(
          (a) => a.id === role.id,
        )!;
        expect(role).toMatchObject({ instructions, skills, tools });
        expect(role.policy).toBe(policy);
        for (const id of role.skills)
          expect(data.skills.find((skill) => skill.id === id)?.source, id).toBe('user');
        if (
          ['fs-observer', 'fs-delivery', 'fs-devops-pr', 'fs-devops-pr-admin'].includes(role.id)
        ) {
          expect(role.tools).toEqual([]);
          expect(role.skills).toEqual([]);
        }
      }
      const workflows = data.workflows.filter(
        (w) =>
          w.source && dirname(w.source) === join(registry.userPath, 'feature-studio', 'workflows'),
      );
      expect(workflows.map((w) => 'workflow:' + w.id).sort()).toEqual(
        kit.roots.filter((id) => id.startsWith('workflow:')).sort(),
      );
      for (const workflow of workflows) {
        for (const step of workflow.steps) {
          const agent = roles.find((role) => role.id === step.agentId)!;
          expect(agent).toBeDefined();
          const active = resolveAgentProfile(step, agent);
          if (step.skillScope) {
            expect(step.skillScope.agentId).toBe(agent.id);
            expect([...active.skills].sort()).toEqual([...step.skillScope.ids].sort());
            expect(active.skills.length).toBeGreaterThan(0);
            expect(active.skills.length).toBeLessThan(agent.skills.length);
            for (const id of agent.skills.filter((id) => !active.skills.includes(id))) {
              const brief = [agent.instructions, step.description, step.initialContext].join('\n');
              expect(brief, workflow.id + '/' + step.id).not.toContain(id);
            }
            const replacement = { ...agent, id: 'alternate', skills: ['other'] };
            expect(resolveAgentProfile(step, replacement).skills).toEqual(['other']);
            expect(resolveAgentProfile(step, { ...agent, skills: [] }).skills).toEqual([]);
          }
          if (step.requiredQuality) {
            expect(active.policy).toBe('tests');
            expect(active.skills).toContain('web-quality');
            expect(agent.tools).toContain('execute');
            expect(workflow.steps.at(-1)?.dependsOn).toContain(step.id);
          }
        }
        const chain = workflow.steps.map((step) => step.agentId);
        if (workflow.id === 'presentation') {
          expect(
            workflow.steps.map(
              (step) =>
                resolveAgentProfile(step, roles.find((role) => role.id === step.agentId)!).skills,
            ),
          ).toEqual([
            ['presentation-story', 'canvas-authoring'],
            ['presentation-slides'],
            ['presentation-speaker'],
            ['doc-review'],
          ]);
        }
        if (workflow.id === 'devops') {
          expect(chain).toEqual([
            'fs-devops-plan',
            'fs-devops-implement',
            'fs-devops-review',
            'fs-devops-validate',
          ]);
          expect(workflow.steps.at(-1)?.requiredDevOpsEvidence).toBe(true);
          expect(
            roles.filter((r) => r.tools.includes('studio_devops_verify_test')).map((r) => r.id),
          ).toEqual(['fs-devops-validate']);
        }
        if (workflow.id === 'quality-feature') {
          expect(workflow.steps.flatMap((step) => step.requiredQuality ?? [])).toEqual([
            'visual',
            'counterexample',
          ]);
        }
        if (workflow.steps.length > 1) expect(chain.at(-1)).not.toBe(chain.at(-2));
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

it('keeps the portable catalogue version and every distributed digest in sync', async () => {
  const root = resolve('defaults/kit');
  const hashes = JSON.parse(await readFile(join(dirname(root), 'kit-sha256.json'), 'utf8'));
  const manifest = JSON.parse(await readFile(join(root, 'install-manifest.json'), 'utf8')) as {
    version: string;
    files: { source: string; sha256: string }[];
  };
  expect(manifest.version).toBe((await readFile(join(root, 'VERSION'), 'utf8')).trim());
  expect(bundledKits.every((kit) => kit.version === manifest.version)).toBe(true);
  expect(Object.keys(hashes).sort()).toEqual(
    [...manifest.files.map((file) => file.source), 'install-manifest.json'].sort(),
  );
  for (const [path, hash] of Object.entries(hashes)) {
    const content = (await readFile(join(root, path), 'utf8')).replaceAll('\r\n', '\n');
    expect(createHash('sha256').update(content).digest('hex'), path).toBe(hash);
    if (path !== 'install-manifest.json')
      expect(manifest.files.find((file) => file.source === path)?.sha256).toBe(hash);
  }
});
