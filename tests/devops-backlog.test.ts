import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DevOpsController } from '../src/host/DevOpsController';
import { DeliveryService } from '../src/host/DeliveryService';
import { ticketProjectKey } from '../src/shared/devopsTickets';
import { AzureDevOps } from '../src/host/AzureDevOps';
import { AzureBacklog } from '../src/host/AzureBacklog';
import {
  criteriaCoverage,
  criterionSource,
  handleDevOpsBacklog,
  type BacklogContext,
} from '../src/host/DevOpsBacklog';
import { devOpsMessageSchema } from '../src/core/devopsSchemas';
import { backlogPreferencesSchema } from '../src/core/devopsBacklogSchemas';
import type { BacklogChild, BacklogItem } from '../src/shared/devopsBacklog';
const config = { organization: 'org', project: 'project', repository: 'repo', remote: 'origin' };
const raw = (id: number, relations: unknown[] = []) => ({
  id,
  rev: 3,
  fields: {
    'System.TeamProject': 'project',
    'System.Title': `Ticket ${id}`,
    'System.WorkItemType': 'User Story',
    'System.State': 'Active',
    'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>Critère A</li><li>Critère B</li></ul>',
  },
  relations,
});
const relation = (kind: string, id: number) => ({
  rel: `System.LinkTypes.${kind}`,
  url: `https://dev.azure.com/org/project/_apis/wit/workItems/${id}`,
});
const child: BacklogChild = {
  type: 'Task',
  title: 'Sous-tâche',
  description: '<script>externe</script>',
  acceptanceCriteria: 'Ça fonctionne',
};
const item: BacklogItem = {
  id: 42,
  revision: 3,
  title: 'Parent',
  type: 'User Story',
  state: 'Active',
  description: '',
  acceptanceCriteria: 'Critère A\nCritère B',
  relations: [],
  url: 'https://dev.azure.com/org/project/_workitems/edit/42',
};
function context() {
  const api = {
    item: vi.fn(async () => item),
    create: vi.fn(
      async (_id: number, _child: BacklogChild, _predecessor?: number, validateOnly?: boolean) =>
        validateOnly
          ? undefined
          : { ...item, id: 100, url: 'https://dev.azure.com/org/project/_workitems/edit/100' },
    ),
    load: vi.fn(),
  };
  const ctx: BacklogContext = {
    api: api as unknown as AzureBacklog,
    state: { items: [item], notices: [], types: ['Task'], plans: [] },
    preferences: { plans: [], reviews: {} },
    sources: () => [],
    confirm: vi.fn(async () => true),
    save: vi.fn(async () => {}),
    guard: vi.fn(),
    publish: vi.fn(),
  };
  return { ctx, api };
}
const preview = (ctx: BacklogContext, children = [child]) =>
  handleDevOpsBacklog({ type: 'devopsBacklogPreview', parentId: 42, revision: 3, children }, ctx);
const apply = (ctx: BacklogContext) =>
  handleDevOpsBacklog({ type: 'devopsBacklogApply', planId: ctx.state.plan!.id }, ctx);
describe('Backlog Azure : périmètre et relations', () => {
  it('explore parents, enfants et dépendances sans suivre leurs URL externes', async () => {
    const request = vi.fn(async (route: string, body?: any) => {
      if (route === 'wit/workitemtypes')
        return { value: [{ name: 'Task' }, { name: 'Disabled', isDisabled: true }] };
      if (route === 'wit/workitems/42')
        return raw(42, [
          relation('Hierarchy-Forward', 43),
          relation('Dependency-Reverse', 44),
          {
            ...relation('Hierarchy-Forward', 99),
            url: 'https://evil.example/_apis/wit/workItems/99',
          },
        ]);
      if (route === 'wit/workitemsbatch')
        return {
          value: body.ids.map((id: number) =>
            raw(id, id === 43 ? [relation('Hierarchy-Reverse', 42)] : []),
          ),
        };
      throw new Error(route);
    });
    const result = await new AzureBacklog(config, 'project', request).load(42);
    expect(result.items.map((i) => i.id)).toEqual([42, 43, 44]);
    expect(result.items[0].relations.map((r) => r.kind)).toEqual(['child', 'predecessor']);
    expect(result.items[0].acceptanceCriteria).toBe('• Critère A\n• Critère B');
    expect(result.types).toEqual(['Task']);
    expect(request).toHaveBeenCalledTimes(3);
  });
  it('rejette un ticket d’un autre projet même si son ID est valide', async () => {
    const data = raw(42);
    data.fields['System.TeamProject'] = 'autre';
    await expect(new AzureBacklog(config, 'project', async () => data).item(42)).rejects.toThrow(
      'hors du projet',
    );
  });
  it('borne la collecte et affiche les relations non chargées', async () => {
    const request = vi.fn(async (route: string, body?: any) =>
      route === 'wit/workitemtypes'
        ? { value: [] }
        : route === 'wit/wiql'
          ? { workItems: Array.from({ length: 201 }, (_, i) => ({ id: i + 1 })) }
          : { value: body.ids.map((id: number) => raw(id, [relation('Hierarchy-Reverse', 999)])) },
    );
    const result = await new AzureBacklog(config, 'project', request).load();
    expect(result.items).toHaveLength(200);
    expect(result.notices.join(' ')).toContain('200 tickets');
    expect(result.notices.join(' ')).toContain('hors de la vue');
  });
  it('utilise POST JSON Patch avec parent et prédécesseur, en échappant le HTML saisi', async () => {
    const http = vi.fn(
      async (_url: any, init?: RequestInit) =>
        new Response(
          JSON.stringify(
            String(_url).includes('/fields?')
              ? { value: [{ referenceName: 'Microsoft.VSTS.Common.AcceptanceCriteria' }] }
              : raw(100),
          ),
          { status: 200 },
        ),
    );
    const api = new AzureDevOps(
      config,
      { get: async () => 'secret', store: async () => {}, delete: async () => {} },
      http,
    );
    await (await api.backlog()).create(42, child, 99);
    const [url, init] = http.mock.calls[1];
    expect(String(url)).toContain('wit/workitems/$Task?api-version=7.1');
    expect(init?.method).toBe('POST');
    expect((init?.headers as any)['Content-Type']).toBe('application/json-patch+json');
    const body = JSON.parse(String(init?.body));
    expect(body[1].value).toBe('&lt;script&gt;externe&lt;/script&gt;');
    expect(body.filter((p: any) => p.path === '/relations/-').map((p: any) => p.value.rel)).toEqual(
      ['System.LinkTypes.Hierarchy-Reverse', 'System.LinkTypes.Dependency-Reverse'],
    );
  });
  it('conserve les critères dans la description des types sans champ dédié et les relit sans perte', async () => {
    let saved: any;
    const request = vi.fn(async (route: string, body?: any) => {
      if (route.endsWith('/fields')) return { value: [{ referenceName: 'System.Description' }] };
      expect(body.some((patch: any) => patch.path.endsWith('AcceptanceCriteria'))).toBe(false);
      saved = raw(100);
      delete saved.fields['Microsoft.VSTS.Common.AcceptanceCriteria'];
      saved.fields['System.Description'] = body.find(
        (patch: any) => patch.path === '/fields/System.Description',
      ).value;
      return saved;
    });
    const api = new AzureBacklog(config, 'project', request);
    const proposal = {
      ...child,
      acceptanceCriteria: 'Clavier : <Entrée>\nErreur visible & expliquée',
    };
    await api.create(42, proposal, undefined, true);
    const created = await api.create(42, proposal);
    expect(created?.acceptanceCriteria).toBe(proposal.acceptanceCriteria);
    expect(created?.criteriaSource).toBe('description');
    expect(created?.description).toContain('Critères d’acceptation');
    expect(request.mock.calls.filter((c) => c[0].endsWith('/fields'))).toHaveLength(1);
  });
  it('préfère le champ dédié quand la description possède aussi une rubrique de critères', async () => {
    const data: any = raw(42);
    data.fields['System.Description'] =
      '<p>Besoin</p><h3>Critères d’acceptation</h3>Ancien critère';
    const ticket = await new AzureBacklog(config, 'project', async () => data).item(42);
    expect(ticket.acceptanceCriteria).toContain('Critère A');
    expect(ticket.criteriaSource).toBe('field');
  });
});
describe('Découpage revu avant création', () => {
  it('refuse aussi le rejeu d’un lot interrompu après rechargement du stockage', async () => {
    const { ctx } = context();
    await preview(ctx);
    ctx.preferences.plans[0].status = 'applying';
    const restored = context();
    restored.ctx.preferences = backlogPreferencesSchema.parse(
      JSON.parse(JSON.stringify(ctx.preferences)),
    );
    await expect(
      handleDevOpsBacklog({ type: 'devopsBacklogApply', planId: ctx.state.plan!.id }, restored.ctx),
    ).rejects.toThrow('déjà été tenté');
    expect(restored.api.create).not.toHaveBeenCalled();
  });
  it('valide sans créer, confirme le contenu puis journalise les enfants et dépendances', async () => {
    const { ctx, api } = context();
    await preview(ctx, [child, { ...child, title: 'Suite', after: 1 }]);
    expect(api.create.mock.calls.every((c) => c[3] === true)).toBe(true);
    expect(ctx.confirm).not.toHaveBeenCalled();
    await apply(ctx);
    expect(ctx.confirm).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('Dépend de la proposition 1'),
    );
    expect(api.create).toHaveBeenLastCalledWith(
      42,
      expect.objectContaining({ title: 'Suite' }),
      100,
    );
    expect(ctx.state.plan?.status).toBe('complete');
    expect(ctx.state.plan?.created).toHaveLength(2);
    expect(backlogPreferencesSchema.safeParse(ctx.preferences).success).toBe(true);
    expect(ctx.save).toHaveBeenCalledTimes(4);
  });
  it('ne crée rien si la confirmation est refusée', async () => {
    const { ctx, api } = context();
    ctx.confirm = async () => false;
    await preview(ctx);
    api.create.mockClear();
    await apply(ctx);
    expect(api.create).not.toHaveBeenCalled();
  });
  it('refuse une dépendance future ou circulaire', async () => {
    const { ctx } = context();
    await expect(preview(ctx, [{ ...child, after: 1 }])).rejects.toThrow('précédente');
  });
  it('refuse un type qui ne vient pas du projet', async () => {
    const { ctx } = context();
    await expect(preview(ctx, [{ ...child, type: 'Inventé' }])).rejects.toThrow('type disponible');
  });
  it('relit la révision après confirmation et refuse si le parent a changé', async () => {
    const { ctx, api } = context();
    await preview(ctx);
    api.create.mockClear();
    ctx.confirm = async () => {
      api.item.mockResolvedValue({ ...item, revision: 4 });
      return true;
    };
    await expect(apply(ctx)).rejects.toThrow('pendant la confirmation');
    expect(api.create).not.toHaveBeenCalled();
  });
  it('journalise une création partielle et interdit tout rejeu du même lot', async () => {
    const { ctx, api } = context();
    await preview(ctx, [child, { ...child, title: 'Suite' }]);
    api.create
      .mockResolvedValueOnce({ ...item, id: 100 })
      .mockRejectedValueOnce(new Error('timeout'));
    await apply(ctx);
    expect(ctx.state.plan?.created).toHaveLength(1);
    expect(ctx.state.plan?.status).toBe('partial');
    expect(ctx.state.plan?.error).toContain('réponse perdue');
    const count = api.create.mock.calls.length;
    await expect(apply(ctx)).rejects.toThrow('déjà été tenté');
    expect(api.create).toHaveBeenCalledTimes(count);
  });
  it('enregistre applying avant la première écriture et ne crée rien si le stockage échoue', async () => {
    const { ctx, api } = context();
    await preview(ctx);
    api.create.mockClear();
    ctx.save = vi.fn(async () => {
      expect(ctx.state.plan?.status).toBe('applying');
      throw new Error('disk');
    });
    await expect(apply(ctx)).rejects.toThrow('disk');
    expect(api.create).not.toHaveBeenCalled();
  });
});
it('controller : persiste la revue par projet, isole les sources et autorise seulement les lectures pendant une session', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'kerai-backlog-'));
  try {
    const delivery = new DeliveryService(root);
    delivery.remoteUrl = vi.fn(async () => undefined);
    const key = ticketProjectKey(config),
      guard = vi.fn();
    await writeFile(
      path.join(root, 'devops.json'),
      JSON.stringify({
        version: 1,
        config,
        history: [],
        links: [
          {
            featureId: 'linked',
            ticketId: 42,
            ticketProjectKey: key,
            projectKey: 'org/project/repo',
            pullRequestIds: [],
          },
          {
            featureId: 'foreign',
            ticketId: 42,
            ticketProjectKey: 'azure-devops/other/project',
            projectKey: 'other/project/repo',
            pullRequestIds: [],
          },
        ],
      }),
    );
    const options = {
      root,
      storageDirectory: root,
      delivery,
      guard,
      assertReadable: vi.fn(),
      publish: vi.fn(),
      confirm: async () => true,
      requestToken: async () => undefined,
      secrets: { get: async () => 'secret', store: async () => {}, delete: async () => {} },
      http: vi.fn(async () => new Response(JSON.stringify(raw(42)), { status: 200 })),
      withMutation: async <T>(_label: string, work: () => Promise<T>) => work(),
      getAgentInstructions: async () => '',
      createFeature: async () => '',
      features: () => [
        { id: 'linked', title: 'Liée' },
        { id: 'foreign', title: 'Autre projet' },
      ],
      proofSources: vi.fn(() => [
        {
          id: 'approval:a',
          title: 'Revue manuelle',
          content: 'Vérifié',
          kind: 'approval' as const,
          origin: 'human' as const,
          state: 'observed' as const,
          at: '2026-12-09',
        },
      ]),
    };
    const controller = new DevOpsController(options);
    await controller.initialize(false);
    guard.mockImplementation(() => {
      throw new Error('agent actif');
    });
    await controller.handle({ type: 'devopsBacklogCriteria', ticketId: 42 });
    const coverage = controller.getState().backlog!.criteria!;
    expect(coverage.sources.map((s) => s.featureId)).toEqual(['linked']);
    expect(options.assertReadable).toHaveBeenCalled();
    const review = {
      type: 'devopsBacklogReview' as const,
      ticketId: 42,
      digest: coverage.digest,
      criterionId: coverage.rows[0].id,
      verdict: 'accepted' as const,
      note: 'Vérifié dans le navigateur',
      evidence: [{ featureId: 'linked', proofId: 'approval:a' }],
    };
    await expect(controller.handle(review)).rejects.toThrow('agent actif');
    guard.mockImplementation(() => {});
    await controller.handle(review);
    const stored = JSON.parse(await readFile(path.join(root, 'devops.json'), 'utf8'));
    expect(stored.backlogByProject[key].reviews['42'][0].verdict).toBe('accepted');
    await controller.dispose();
    const restored = new DevOpsController(options);
    await restored.initialize(false);
    await restored.handle({ type: 'devopsBacklogCriteria', ticketId: 42 });
    expect(restored.getState().backlog?.criteria?.rows[0].status).toBe('accepted');
    await restored.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
describe('Critères et preuves', () => {
  const source = criterionSource('session', 'Ma session', {
    id: 'test:a',
    title: 'Test A',
    content: 'exit 0',
    kind: 'test',
    origin: 'runtime',
    state: 'observed',
    at: '2026-12-09',
  });
  async function review(verdict: 'accepted' | 'pending' = 'accepted') {
    const { ctx } = context();
    ctx.sources = () => [source];
    await handleDevOpsBacklog({ type: 'devopsBacklogCriteria', ticketId: 42 }, ctx);
    const message = {
      type: 'devopsBacklogReview' as const,
      ticketId: 42,
      digest: ctx.state.criteria!.digest,
      criterionId: ctx.state.criteria!.rows[0].id,
      verdict,
      note: 'Vérifié sur le commit a',
      evidence: [{ featureId: 'session', proofId: 'test:a' }],
    };
    return { ctx, message };
  }
  it('part de critères sans preuve, accepte une revue humaine et détecte toute modification', async () => {
    const { ctx, message } = await review();
    expect(ctx.state.criteria?.rows[0].status).toBe('missing');
    await handleDevOpsBacklog(message, ctx);
    expect(ctx.state.criteria?.rows[0].status).toBe('accepted');
    const stored = ctx.preferences.reviews['42'];
    expect(criteriaCoverage(42, item.acceptanceCriteria, [], stored).rows[0].status).toBe('stale');
    expect(
      criteriaCoverage(42, `${item.acceptanceCriteria}\nNouveau`, [source], stored).rows[0].status,
    ).toBe('stale');
    expect(
      criteriaCoverage(
        42,
        item.acceptanceCriteria,
        [{ ...source, fingerprint: 'f'.repeat(64) }],
        stored,
      ).rows[0].status,
    ).toBe('stale');
  });
  it('conserve un verdict non conforme fondé sur un test en échec', async () => {
    const { ctx, message } = await review();
    ctx.sources = () => [{ ...source, state: 'failed' }];
    await handleDevOpsBacklog({ ...message, verdict: 'rejected' }, ctx);
    expect(ctx.state.criteria?.rows[0].status).toBe('rejected');
  });
  it('refuse une preuve inventée, en échec ou périmée', async () => {
    const { ctx, message } = await review();
    await expect(
      handleDevOpsBacklog({ ...message, evidence: [{ featureId: 'autre', proofId: 'fake' }] }, ctx),
    ).rejects.toThrow('absente');
    ctx.sources = () => [{ ...source, state: 'failed' }];
    await expect(handleDevOpsBacklog(message, ctx)).rejects.toThrow('échec');
    ctx.sources = () => [{ ...source, state: 'recheck' }];
    await expect(handleDevOpsBacklog(message, ctx)).rejects.toThrow('revérifier');
  });
  it('conserve les critères retirés et distingue les critères dupliqués', async () => {
    const { ctx, message } = await review();
    await handleDevOpsBacklog(message, ctx);
    expect(criteriaCoverage(42, 'Autre', [], ctx.preferences.reviews['42']).archived).toHaveLength(
      1,
    );
    const rows = criteriaCoverage(42, 'Identique\nIdentique', []).rows;
    expect(rows[0].id).not.toBe(rows[1].id);
  });
  it('exige un constat humain et détecte les changements de critères au moment de la sauvegarde', async () => {
    const { ctx, message } = await review();
    await expect(handleDevOpsBacklog({ ...message, note: '', evidence: [] }, ctx)).rejects.toThrow(
      'Décris',
    );
    await expect(handleDevOpsBacklog({ ...message, digest: '0'.repeat(64) }, ctx)).rejects.toThrow(
      'critères ont changé',
    );
    await handleDevOpsBacklog({ ...message, evidence: [] }, ctx);
    expect(ctx.state.criteria?.rows[0].status).toBe('accepted');
  });
  it('borne les messages du renderer et refuse les données non prévues', () => {
    expect(
      devOpsMessageSchema.safeParse({
        type: 'devopsBacklogPreview',
        parentId: 42,
        revision: 3,
        children: Array(11).fill(child),
      }).success,
    ).toBe(false);
    expect(
      devOpsMessageSchema.safeParse({
        type: 'devopsBacklogApply',
        planId: crypto.randomUUID(),
        children: [child],
      }).success,
    ).toBe(false);
  });
});
