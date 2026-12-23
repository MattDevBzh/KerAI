import { createHash } from 'node:crypto';
import type {
  DevOpsInboxItem,
  DevOpsInboxReceipt,
  OperationsPage,
} from '../shared/devopsOperations';
import type { AzureDevOps } from './AzureDevOps';
import { opNow, opObject, opRows, opText } from './AzureOperations';

export function applyInboxReceipts(
  items: DevOpsInboxItem[],
  receipts: Record<string, DevOpsInboxReceipt>,
) {
  return items.map((item) => {
    const receipt = receipts[item.id];
    return {
      ...item,
      read: receipt?.revision === item.revision ? receipt.read : false,
      snoozedUntil: receipt?.revision === item.revision ? receipt.snoozedUntil : undefined,
    };
  });
}
export async function collectDevOpsInbox(
  api: AzureDevOps,
): Promise<OperationsPage<DevOpsInboxItem>> {
  const identity = await api.currentIdentity(),
    ops = api.operations(),
    now = opNow();
  const items: DevOpsInboxItem[] = [],
    notices: string[] = [];
  const reads = await Promise.allSettled([
    api.searchPullRequests('mine', 1, 'active'),
    api.searchPullRequests('review', 1, 'active'),
    ops.builds(),
  ]);
  const [mine, review, builds] = reads;
  const own = mine.status === 'fulfilled' ? mine.value.pullRequests : [];
  if (mine.status === 'rejected') notices.push('Tes PR sont inaccessibles.');
  else if (mine.value.hasMore || own.length > 10)
    notices.push('Suivi des discussions limité aux dix premières PR actives dont tu es l’auteur.');
  if (review.status === 'fulfilled') {
    if (review.value.hasMore)
      notices.push('Demandes de revue partielles : première page de 50 PR.');
    for (const pr of review.value.pullRequests) {
      const vote = pr.reviewers?.find((r) => r.id === identity.id)?.vote;
      if (pr.isDraft || own.some((created) => created.id === pr.id) || (vote !== 0 && vote !== -5))
        continue;
      items.push({
        id: `review:${pr.id}`,
        revision: createHash('sha256')
          .update(
            JSON.stringify([pr.sourceCommit, pr.title, pr.description, pr.targetBranch, vote]),
          )
          .digest('hex'),
        kind: 'review',
        title: `PR #${pr.id} à relire`,
        detail: pr.title,
        url: pr.url,
        prId: pr.id,
        observedAt: now,
        read: false,
      });
    }
  } else notices.push('Demandes de revue inaccessibles.');
  const ownBranches = new Set(own.map((pr) => pr.sourceBranch));
  if (builds.status === 'fulfilled') {
    for (const build of builds.value.items) {
      if (
        !['failed', 'partiallySucceeded'].includes(build.result) ||
        (build.requestedForId !== identity.id && !ownBranches.has(build.branch))
      )
        continue;
      items.push({
        id: `build:${build.id}`,
        revision: `${build.commit}:${build.result}:${build.finishTime ?? ''}`,
        kind: 'build',
        title: `${build.pipeline} · ${build.result === 'failed' ? 'échec' : 'résultat partiel'}`,
        detail: `${build.number} · ${build.branch.replace('refs/heads/', '')}`,
        url: build.url,
        buildId: build.id,
        observedAt: build.finishTime ?? now,
        read: false,
      });
    }
    notices.push(
      'Builds : 20 dernières exécutions du dépôt, demandées pour ton compte ou sur tes branches de PR actives.',
    );
  } else notices.push('Exécutions des pipelines inaccessibles.');
  const repo = await ops.repoRoute();
  for (let offset = 0; offset < Math.min(own.length, 10); offset += 3) {
    const batch = own.slice(offset, Math.min(offset + 3, 10));
    const results = await Promise.allSettled(
      batch.map(async (pr) => {
        const head = opText(
          opObject((await ops.read(`${repo}/pullrequests/${pr.id}`)).data.lastMergeSourceCommit)
            .commitId,
        );
        const negative = pr.reviewers?.filter((r) => r.vote < 0) ?? [];
        const found: DevOpsInboxItem[] = [];
        if (negative.length)
          found.push({
            id: `changes:${pr.id}`,
            revision: `${head}:${negative
              .map((r) => `${r.id}:${r.vote}`)
              .sort()
              .join(',')}`.slice(0, 1000),
            kind: 'changes',
            title: `PR #${pr.id} · modifications demandées`,
            detail: negative.map((r) => r.displayName).join(', '),
            url: pr.url,
            prId: pr.id,
            observedAt: now,
            read: false,
          });
        const response = await ops.read(`${repo}/pullrequests/${pr.id}/threads`);
        const threads = opRows(response.data).filter((t) => !t.isDeleted);
        const comments: Record<string, unknown>[] = threads.slice(0, 100).flatMap((t) =>
          Array.isArray(t.comments)
            ? t.comments
                .map(opObject)
                .filter((c) => !c.isDeleted && (c.commentType === 'text' || c.commentType === 1))
                .map((c) => ({ ...c, threadId: t.id }))
            : [],
        );
        const timestamp = (c: Record<string, unknown>) =>
          Date.parse(opText(c.lastUpdatedDate || c.publishedDate)) || 0;
        const latest = comments.sort((a, b) => timestamp(b) - timestamp(a))[0];
        if (
          latest &&
          opText(opObject(latest.author).id) &&
          opObject(latest.author).id !== identity.id
        )
          found.push({
            id: `reply:${pr.id}`,
            revision: `${latest.threadId}:${latest.id}:${opText(latest.lastUpdatedDate || latest.publishedDate)}`,
            kind: 'reply',
            title: `PR #${pr.id} · commentaire à consulter`,
            detail: `${opText(opObject(latest.author).displayName)} : ${opText(latest.content, 250)}`,
            url: pr.url,
            prId: pr.id,
            observedAt: opText(latest.lastUpdatedDate || latest.publishedDate) || now,
            read: false,
          });
        return { found, partial: threads.length > 100 || !!response.continuation };
      }),
    );
    results.forEach((value, i) => {
      if (value.status === 'fulfilled') {
        items.push(...value.value.found);
        if (value.value.partial)
          notices.push(`Discussions de la PR #${batch[i].id} partiellement chargées.`);
      } else notices.push(`Suivi de la PR #${batch[i].id} inaccessible.`);
    });
  }
  return {
    items: items.sort((a, b) => b.observedAt.localeCompare(a.observedAt)),
    fetchedAt: now,
    notices: [...new Set(notices)],
  };
}
