import type { DevOpsConfig } from '../shared/devops';
import type { BacklogChild, BacklogItem, BacklogRelation } from '../shared/devopsBacklog';
import { devOpsPlainText } from '../shared/devopsText';
import { opId, opObject, opRows, opText } from './AzureOperations';
export type BacklogRequest = (
  route: string,
  body?: unknown,
  query?: Record<string, string>,
) => Promise<Record<string, unknown>>;
const relations: Record<string, BacklogRelation['kind']> = {
  'System.LinkTypes.Hierarchy-Reverse': 'parent',
  'System.LinkTypes.Hierarchy-Forward': 'child',
  'System.LinkTypes.Dependency-Reverse': 'predecessor',
  'System.LinkTypes.Dependency-Forward': 'successor',
};
const html = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
export class AzureBacklog {
  private criteriaFields = new Map<string, boolean>();
  constructor(
    private config: DevOpsConfig,
    private projectName: string,
    private request: BacklogRequest,
  ) {}
  private base() {
    return `https://dev.azure.com/${encodeURIComponent(this.config.organization)}/${encodeURIComponent(this.config.project)}`;
  }
  private parse(raw: Record<string, unknown>): BacklogItem {
    const fields = opObject(raw.fields),
      id = opId(raw.id),
      revision = opId(raw.rev);
    if (
      !id ||
      !revision ||
      opText(fields['System.TeamProject']).toLowerCase() !== this.projectName.toLowerCase()
    )
      throw new Error('Ticket absent ou hors du projet Azure DevOps sélectionné.');
    const links: BacklogRelation[] = [];
    for (const link of opRows({ value: raw.relations ?? [] }).slice(0, 1000)) {
      const kind = relations[opText(link.rel)];
      if (!kind) continue;
      try {
        const url = new URL(opText(link.url));
        const match = url.pathname.match(/\/_apis\/wit\/workitems\/(\d+)$/i);
        const organization = decodeURIComponent(url.pathname.split('/')[1] || '');
        const legacy =
          url.hostname.toLowerCase() ===
          `${this.config.organization.toLowerCase()}.visualstudio.com`;
        if (
          url.protocol === 'https:' &&
          !url.username &&
          !url.password &&
          (legacy ||
            (url.hostname === 'dev.azure.com' &&
              organization.toLowerCase() === this.config.organization.toLowerCase())) &&
          match &&
          opId(Number(match[1]))
        )
          links.push({ id: Number(match[1]), kind });
      } catch {
        /* Invalid external relation is not followed. */
      }
    }
    const description = devOpsPlainText(opText(fields['System.Description'], 40000));
    const criteria = devOpsPlainText(
      opText(fields['Microsoft.VSTS.Common.AcceptanceCriteria'], 20000),
    );
    const sections = description.split(/(?:^|\n)Critères d[’']acceptation[ \t]*\n/i);
    const descriptionCriteria = sections.length > 1 ? sections.at(-1)!.trim() : '';
    return {
      id,
      revision,
      title: opText(fields['System.Title'], 1000),
      type: opText(fields['System.WorkItemType']),
      state: opText(fields['System.State']),
      url: `${this.base()}/_workitems/edit/${id}`,
      description,
      acceptanceCriteria: criteria || descriptionCriteria,
      criteriaSource: criteria ? 'field' : descriptionCriteria ? 'description' : undefined,
      relations: links,
    };
  }
  async item(id: number) {
    const item = this.parse(
      await this.request(`wit/workitems/${id}`, undefined, { $expand: 'relations' }),
    );
    if (item.id !== id) throw new Error('Azure a renvoyé un autre ticket.');
    return item;
  }
  async load(rootId?: number) {
    const notices: string[] = [],
      items: BacklogItem[] = [];
    const types = opRows(await this.request('wit/workitemtypes'))
      .filter((r) => r.isDisabled !== true)
      .map((r) => opText(r.name, 200))
      .filter(Boolean);
    let ids: number[];
    if (rootId) {
      const root = await this.item(rootId);
      items.push(root);
      ids = root.relations.map((r) => r.id);
    } else {
      const query = await this.request(
        'wit/wiql',
        {
          query:
            'SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project ORDER BY [System.ChangedDate] DESC',
        },
        { $top: '201' },
      );
      ids = opRows({ value: query.workItems })
        .map((r) => opId(r.id))
        .filter((id): id is number => !!id);
      if (ids.length > 200)
        notices.push(
          'Vue limitée aux 200 tickets les plus récemment modifiés. Ouvre un ticket pour explorer sa famille.',
        );
    }
    const seen = new Set(items.map((i) => i.id));
    // At most five batches and 200 nodes, even for cyclic or very large hierarchies.
    for (let depth = 0; ids.length && depth < 5 && items.length < 200; depth++) {
      const batch = [...new Set(ids)].filter((id) => !seen.has(id)).slice(0, 200 - items.length);
      if (!batch.length) break;
      batch.forEach((id) => seen.add(id));
      const result = await this.request('wit/workitemsbatch', {
        ids: batch,
        $expand: 'relations',
        errorPolicy: 'Omit',
      });
      ids = [];
      for (const raw of opRows(result)) {
        if (!batch.includes(opId(raw.id) ?? 0)) continue;
        try {
          const item = this.parse(raw);
          items.push(item);
          if (rootId)
            ids.push(
              ...item.relations
                .filter((r) => r.kind === 'child' || r.kind === 'parent')
                .map((r) => r.id),
            );
        } catch {
          notices.push('Un ticket lié est inaccessible ou appartient à un autre projet.');
        }
      }
      if (items.filter((i) => batch.includes(i.id)).length !== batch.length)
        notices.push('Certaines références ne sont pas accessibles dans ce projet.');
      if (!rootId) break;
    }
    if (items.some((i) => i.relations.some((r) => !items.some((n) => n.id === r.id))))
      notices.push(
        'Des relations sont hors de la vue chargée. Leur numéro reste visible ; ouvre-les pour poursuivre la lecture.',
      );
    return {
      items,
      types,
      rootId,
      notices: [...new Set(notices)],
      fetchedAt: new Date().toISOString(),
    };
  }
  async create(
    parentId: number,
    child: BacklogChild,
    predecessorId?: number,
    validateOnly = false,
  ) {
    if (child.acceptanceCriteria && !this.criteriaFields.has(child.type)) {
      const fields = opRows(
        await this.request(`wit/workitemtypes/${encodeURIComponent(child.type)}/fields`),
      );
      this.criteriaFields.set(
        child.type,
        fields.some((field) => field.referenceName === 'Microsoft.VSTS.Common.AcceptanceCriteria'),
      );
    }
    const dedicatedCriteria = this.criteriaFields.get(child.type) === true;
    const description =
      html(child.description) +
      (child.acceptanceCriteria && !dedicatedCriteria
        ? `<br><br><h3>Critères d’acceptation</h3>${html(child.acceptanceCriteria)}`
        : '');
    const body: unknown[] = [
      { op: 'add', path: '/fields/System.Title', value: child.title },
      { op: 'add', path: '/fields/System.Description', value: description },
      {
        op: 'add',
        path: '/relations/-',
        value: {
          rel: 'System.LinkTypes.Hierarchy-Reverse',
          url: `${this.base()}/_apis/wit/workItems/${parentId}`,
        },
      },
    ];
    if (child.acceptanceCriteria && dedicatedCriteria)
      body.push({
        op: 'add',
        path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria',
        value: html(child.acceptanceCriteria),
      });
    if (predecessorId)
      body.push({
        op: 'add',
        path: '/relations/-',
        value: {
          rel: 'System.LinkTypes.Dependency-Reverse',
          url: `${this.base()}/_apis/wit/workItems/${predecessorId}`,
        },
      });
    const raw = await this.request(
      `wit/workitems/$${encodeURIComponent(child.type)}`,
      body,
      validateOnly ? { validateOnly: 'true' } : undefined,
    );
    return validateOnly ? undefined : this.parse(raw);
  }
}
