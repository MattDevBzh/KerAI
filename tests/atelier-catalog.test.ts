import { it, expect } from 'vitest';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AgentRegistry } from '../src/core/registry';
import { KitService, validateKit } from '../src/host/KitService';
import { bundledKits } from '../src/shared/bundledKits';
import { bundledCanvasTemplates } from '../src/shared/canvas';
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
