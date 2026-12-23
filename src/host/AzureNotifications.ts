import type {
  CenterEntry,
  CenterPreferences,
  CenterSource,
  SourceCursor,
} from '../core/notificationCenter';
import { devOpsPlainText } from '../shared/devopsText';
import type { AzureDevOps } from './AzureDevOps';
import { opId, opObject, opRows, opText } from './AzureOperations';
import { AzureDevOpsHttpError } from './DevOpsErrors';
import { sha256 } from './PolicyEngine';

export type NotificationReader = ReturnType<AzureDevOps['notificationReader']>;
type Row = Record<string, unknown>;
const rows = (value: unknown) => (Array.isArray(value) ? value.map(opObject) : []);
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const identity = (value: unknown) => opText(opObject(value).id).toLowerCase();
const name = (value: unknown) =>
  opText(opObject(value).displayName || opObject(value).providerDisplayName, 180);
const date = (v: unknown) =>
  typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined;

interface Audience {
  groups: Map<string, string>;
  subscriptions: string[];
  subscribed: Set<string>;
  warnings: string[];
}

// Subscriptions describe routing rules, not a feed. Only use the subscriber identity, flags
// and opt-out state. Never persist delivery channels, addresses or the raw filter expressions.
export async function azureAudience(reader: NotificationReader, me: string): Promise<Audience> {
  const groups = new Map<string, string>(),
    subscribed = new Set<string>(),
    subscriptions: string[] = [],
    warnings: string[] = [];
  const [members, rules] = await Promise.allSettled([
    reader.memberships(me),
    reader.subscriptions(me),
  ]);
  try {
    if (members.status === 'rejected') throw members.reason;
    const person = opRows(members.value.data).find((x) => identity(x) === me);
    if (!Array.isArray(person?.memberOf)) throw Error();
    const descriptors = person.memberOf
      .map((value) => {
        const obj = opObject(value);
        return typeof value === 'string'
          ? value
          : obj.identityType && obj.identifier
            ? String(obj.identityType) + ';' + String(obj.identifier)
            : '';
      })
      .filter((d) => d.length > 0 && d.length <= 300 && !/[,\r\n]/.test(d));
    for (let i = 0; i < Math.min(descriptors.length, 200); i += 12) {
      const result = await reader.groups(descriptors.slice(i, i + 12));
      for (const row of opRows(result.data))
        if (guid.test(identity(row)) && row.isActive !== false && row.isContainer !== false)
          groups.set(identity(row), name(row) || 'Groupe Azure');
    }
    if (descriptors.length > 200 || descriptors.length !== groups.size)
      warnings.push('Certains groupes Azure ne sont pas lisibles.');
  } catch {
    warnings.push('Groupes partiels. Vérifie le droit de lecture des identités Azure.');
  }
  try {
    if (rules.status === 'rejected') throw rules.reason;
    const visibleRules = opRows(rules.value.data);
    // Keep the user's view (including opt-outs) authoritative for groups already returned.
    const listed = new Set(visibleRules.map((r) => identity(r.subscriber)));
    const missing = [...groups.keys()].filter((id) => !listed.has(id));
    for (let i = 0; i < missing.length; i += 50) {
      const ids = missing.slice(i, i + 50);
      try {
        const batch = await reader.groupSubscriptions(ids);
        visibleRules.push(
          ...opRows(batch.data).filter((r) => ids.includes(identity(r.subscriber))),
        );
        if (batch.continuation) warnings.push('La liste des abonnements de groupes est partielle.');
      } catch {
        warnings.push('Certains abonnements de groupes sont indisponibles.');
        break;
      }
    }
    for (const rule of visibleRules) {
      if (
        !['enabled', 'enabledOnProbation'].includes(String(rule.status)) ||
        opObject(rule.userSettings).optedOut === true ||
        opObject(rule.subscriptionUserSettings).optedOut === true
      )
        continue;
      const subscriber = identity(rule.subscriber);
      if (!guid.test(subscriber)) continue;
      if (subscriber !== me) {
        if (!groups.has(subscriber) && !/(group|team)Subscription/i.test(opText(rule.flags)))
          continue;
        if (!groups.has(subscriber))
          groups.set(subscriber, name(rule.subscriber) || 'Groupe Azure');
        subscribed.add(subscriber);
      }
      const label = opText(rule.description || opObject(rule.filter).eventType, 150);
      if (label)
        subscriptions.push((subscriber === me ? 'Moi' : groups.get(subscriber)) + ' · ' + label);
    }
    if (rules.value.continuation) warnings.push('La liste des abonnements est partielle.');
  } catch {
    warnings.push('Abonnements indisponibles. Vérifie le droit Notifications en lecture.');
  }
  return { groups, subscribed, subscriptions: [...new Set(subscriptions)], warnings };
}

export function mentionedIds(comment: Row): string[] {
  const ids = new Set<string>();
  for (const mention of rows(comment.mentions)) {
    const id = opText(mention.targetId || mention.artifactId).toLowerCase();
    if (guid.test(id)) ids.add(id);
  }
  const input = opText(comment.text || comment.content, 100000);
  for (const m of input.matchAll(
    /(?:@(?:<|&lt;)|data-vss-mention\s*=\s*["'](?:version:[\d.]+,\s*)?)([0-9a-f-]{36})(?:>|&gt;|["'])/gi,
  )) {
    if (guid.test(m[1])) ids.add(m[1].toLowerCase());
  }
  return [...ids];
}

async function batches<T>(items: T[], read: (item: T) => Promise<void>, retry?: (item: T) => void) {
  let partial = false;
  for (let i = 0; i < items.length; i += 3) {
    const results = await Promise.allSettled(items.slice(i, i + 3).map(read));
    for (const [j, result] of results.entries())
      if (result.status === 'rejected') {
        if (
          result.reason instanceof AzureDevOpsHttpError &&
          [401, 403, 429].includes(result.reason.status)
        )
          throw result.reason;
        partial = true;
        retry?.(items[i + j]);
      }
  }
  return partial;
}

export class AzureNotifications {
  private cache = new Map<string, { until: number; audience: Audience }>();
  clear() {
    this.cache.clear();
  }
  async collect(
    reader: NotificationReader,
    preferences: CenterPreferences,
    cursors: Record<string, SourceCursor>,
    now = new Date(),
    manual = false,
    ticketProjects = new Map<string, SourceCursor>(),
  ) {
    const { ops } = reader;
    const { organization, project, repository } = ops.config;
    const me = (await reader.me()).id.toLowerCase();
    if (!guid.test(me)) throw Error('Identité Azure invalide.');
    const key = (...parts: (string | number)[]) =>
      sha256(JSON.stringify([organization.toLowerCase(), me, ...parts]));
    const org = key('directory'),
      cache = this.cache.get(org);
    const audience =
      cache && !manual && cache.until > now.getTime()
        ? cache.audience
        : await azureAudience(reader, me);
    this.cache.set(org, {
      audience,
      until: now.getTime() + (audience.warnings.length ? 5 : 30) * 60000,
    });
    const targets = new Map(
      [...audience.groups].filter(
        ([id]) =>
          preferences.groups === 'all' ||
          (preferences.groups === 'subscriptions' && audience.subscribed.has(id)),
      ),
    );
    targets.set(me, 'En direct');
    const destination = (ids: string[]) =>
      ids.includes(me) ? 'En direct' : ids.map((id) => targets.get(id)).find(Boolean);
    const notices = [...audience.warnings];
    const state: CenterSource = {
      name: project + ' / ' + repository,
      notices,
      groups: [...targets]
        .filter(([id]) => id !== me)
        .map(([, label]) => label)
        .sort(),
      subscriptions: audience.subscriptions,
    };
    const scope = key(project.toLowerCase(), repository.toLowerCase());
    const board = key('board', project.toLowerCase());
    const time = now.toISOString(),
      first = new Date(now.getTime() - 60 * 60000).toISOString();
    const previous = cursors[scope],
      cursor: SourceCursor = previous
        ? { ...previous }
        : {
            since: first,
            lastId: 0,
            firstSeen: first,
            alertSince: time,
            prOffset: 0,
          };
    const entries: CenterEntry[] = [];
    const comment = (
      base: Pick<CenterEntry, 'source' | 'title' | 'reference' | 'url'>,
      row: Row,
      id: string,
    ) => {
      const author = row.author || row.createdBy;
      const via = destination(mentionedIds(row));
      const at = date(
        row.modifiedDate || row.lastUpdatedDate || row.createdDate || row.publishedDate,
      );
      if (!at || at < cursor.firstSeen || !via || row.isDeleted || identity(author) === me) return;
      const detail = devOpsPlainText(
        opText(row.text || row.content, 10000).replace(
          /@(?:<|&lt;)([\da-f-]{36})(?:>|&gt;)/gi,
          (_, id: string) =>
            '@' + (id.toLowerCase() === me ? 'toi' : targets.get(id.toLowerCase()) || 'collègue'),
        ),
      ).slice(0, 2400);
      entries.push({
        ...base,
        project,
        id,
        status: 'pending',
        author: name(author),
        kind: 'mention',
        detail,
        via,
        at,
      });
    };
    const tickets = async () => {
      // Work items are shared by all repositories of the same project.
      const read = ticketProjects.get(board);
      if (read) {
        cursor.since = read.since;
        cursor.lastId = read.lastId;
        cursor.retry = read.retry;
        return;
      }
      const changes = await reader.changed(cursor.since, cursor.lastId);
      if (!Array.isArray(changes.data.workItems)) throw Error();
      const ids = rows(changes.data.workItems)
        .map((item) => opId(item.id))
        .filter((id): id is number => !!id);
      const asOf = date(changes.data.asOf);
      const work = [...new Set([...ids.slice(0, 30), ...(cursor.retry ?? [])])];
      if (!work.length) return;
      const items = opRows(
        (
          await ops.read('wit/workitems', {
            ids: work.join(','),
            errorPolicy: 'omit',
            fields:
              'System.Title,System.ChangedDate,System.AssignedTo,System.CommentCount,System.Rev',
            ...(asOf ? { asOf } : {}),
          })
        ).data,
      );
      const failed: number[] = [];
      const partial = await batches(
        items,
        async (item) => {
          const id = opId(item.id),
            f = opObject(item.fields);
          if (!id) throw Error();
          const base = {
            source: 'ticket' as const,
            reference: '#' + id,
            title: opText(f['System.Title'], 300).trim() || 'Ticket #' + id,
            url: ops.base + '/_workitems/edit/' + id,
          };
          let continuation: string | undefined;
          for (let page = 0; f['System.CommentCount'] !== 0 && page < 3; page++) {
            const res = await ops.read('wit/workItems/' + id + '/comments', {
              'api-version': '7.1-preview.4',
              $top: '50',
              order: 'desc',
              ...(continuation ? { continuationToken: continuation } : {}),
            });
            const comments = rows(res.data.comments);
            for (const row of comments) {
              const cid = opId(row.id);
              if (cid)
                comment(
                  { ...base, url: base.url + '?commentId=' + cid },
                  row,
                  key(project.toLowerCase(), 'ticket', id, cid),
                );
            }
            continuation = opText(res.data.continuationToken) || res.continuation;
            if (!continuation || comments.some((c) => (date(c.createdDate) ?? time) < cursor.since))
              break;
            if (page === 2)
              notices.push('Discussion du ticket #' + id + ' limitée à 150 commentaires.');
          }
          // A changed ticket assigned to me is not necessarily a new assignment.
          const owner = identity(f['System.AssignedTo']);
          const assigned = targets.get(owner);
          const rev = opId(item.rev ?? f['System.Rev']);
          if (!assigned || !rev) return;
          const updates = await ops.read('wit/workitems/' + id + '/updates', {
            $skip: String(Math.max(0, rev - 10)),
            $top: '10',
          });
          const change = opRows(updates.data)
            .reverse()
            .find(
              (update) =>
                Number(update.rev) <= rev && 'System.AssignedTo' in opObject(update.fields),
            );
          if (!change || identity(change.revisedBy) === me) return;
          const fields = opObject(change.fields);
          const when = date(opObject(fields['System.ChangedDate']).newValue);
          if (
            identity(opObject(fields['System.AssignedTo']).newValue) !== owner ||
            !when ||
            when < cursor.firstSeen
          )
            return;
          entries.push({
            ...base,
            project,
            at: when,
            author: name(change.revisedBy),
            id: key(project.toLowerCase(), 'assigned', id, Number(change.rev)),
            kind: 'assigned',
            via: assigned,
            detail:
              'Ce ticket est affecté à ' +
              (assigned === 'En direct' ? 'ton compte' : assigned) +
              '.',
            status: 'pending',
          });
        },
        (item) => {
          const id = opId(item.id);
          if (id) failed.push(id);
        },
      );
      if (partial) notices.push('Certains tickets seront relus au prochain passage.');
      cursor.retry = failed.slice(0, 30);
      if (items.length < work.length) notices.push('Certains tickets ne sont plus accessibles.');
      const last = ids
        .slice(0, 30)
        .reverse()
        .map((id) => items.find((r) => r.id === id))
        .find(Boolean);
      const stamp = date(opObject(last?.fields)['System.ChangedDate']);
      if (stamp && last && failed.length <= 30) {
        cursor.since = stamp;
        cursor.lastId = Number(last.id);
      }
      if (ids.length > 30) notices.push('Rattrapage des tickets en cours, 30 par passage.');
    };
    const prs = async () => {
      const route = 'git/repositories/' + encodeURIComponent(repository) + '/pullrequests';
      const page = opRows(
        (
          await ops.read(route, {
            'searchCriteria.status': 'active',
            $top: '13',
            $skip: String(cursor.prOffset),
          })
        ).data,
      );
      const known = new Set(cursor.seenPrs);
      const partial = await batches(page.slice(0, 12), async (pr) => {
        const id = opId(pr.pullRequestId);
        if (!id) return;
        const base = {
          source: 'pr' as const,
          title: opText(pr.title, 300).trim() || 'PR #' + id,
          reference: 'PR #' + id,
          url: ops.prUrl(id),
        };
        const reviewers = rows(pr.reviewers);
        const via = destination(
          reviewers.filter((r) => r.vote === 0 || r.vote === -5).map(identity),
        );
        if (
          via &&
          !pr.isDraft &&
          identity(pr.createdBy) !== me &&
          !reviewers.some((r) => identity(r) === me && Number(r.vote) > 0)
        ) {
          entries.push({
            ...base,
            project,
            id: key(scope, 'review', id),
            kind: 'review',
            status: 'pending',
            detail: 'Une relecture est demandée sur cette PR.',
            at: known.has(id) ? time : (date(pr.creationDate) ?? time),
            author: name(pr.createdBy),
            via,
          });
        }
        const res = await ops.read(route + '/' + id + '/threads');
        for (const thread of opRows(res.data)) {
          const tid = opId(thread.id);
          if (!tid || thread.isDeleted) continue;
          for (const row of rows(thread.comments)) {
            const cid = opId(row.id);
            if (cid && row.commentType !== 'system')
              comment(
                { ...base, url: base.url + '?discussionId=' + tid },
                row,
                key(scope, 'pr', id, tid, cid),
              );
          }
        }
        if (res.continuation) notices.push('Discussions partielles sur la PR #' + id + '.');
      });
      if (partial) notices.push('Certaines discussions de PR sont indisponibles.');
      for (const pr of page.slice(0, 12)) {
        const id = opId(pr.pullRequestId);
        if (id) known.add(id);
      }
      cursor.seenPrs = [...known].slice(-2000);
      cursor.prOffset = page.length > 12 ? cursor.prOffset + 12 : 0;
      if (cursor.prOffset) notices.push('Parcours des PR actives en cours, 12 par passage.');
    };
    const results = await Promise.allSettled([tickets(), prs()]);
    if (results[0].status === 'fulfilled') ticketProjects.set(board, cursor);
    let throttled = false;
    for (const [index, result] of results.entries())
      if (result.status === 'rejected') {
        const status =
          result.reason instanceof AzureDevOpsHttpError ? result.reason.status : undefined;
        if (status === 429) throttled = true;
        notices.push(
          (index ? 'PR' : 'Tickets') +
            ' indisponibles' +
            (status ? ' (HTTP ' + status + ')' : '') +
            '.',
        );
      }
    if (results.some((r) => r.status === 'fulfilled')) state.syncedAt = time;
    return { entries, state, cursor, scope, throttled, initial: !previous };
  }
}
