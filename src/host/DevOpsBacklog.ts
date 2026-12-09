import { createHash, randomUUID } from 'node:crypto';
import type {
  BacklogPreferences,
  BacklogState,
  CriteriaCoverage,
  CriterionSource,
  DevOpsBacklogMessage,
} from '../shared/devopsBacklog';
import type { ProofEntry } from '../shared/proofs';
import type { AzureBacklog } from './AzureBacklog';
import { devOpsErrorMessage } from './DevOpsErrors';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export interface BacklogContext {
  api: AzureBacklog;
  state: BacklogState;
  preferences: BacklogPreferences;
  sources: (ticketId: number) => CriterionSource[];
  save: () => Promise<void>;
  publish: () => void;
  guard: () => void;
  confirm: (title: string, detail: string) => Promise<boolean>;
}
export function criterionSource(
  featureId: string,
  featureTitle: string,
  proof: ProofEntry,
): CriterionSource {
  return {
    featureId,
    featureTitle,
    proofId: proof.id,
    title: proof.title.slice(0, 1000),
    kind: proof.kind,
    state: proof.state,
    content: proof.content.slice(0, 2000),
    reason: proof.reason,
    fingerprint: hash(
      JSON.stringify([
        proof.id,
        proof.at,
        proof.kind,
        proof.content,
        proof.digest,
        proof.state,
        proof.reason,
        proof.image,
      ]),
    ),
  };
}
export function criteriaCoverage(
  ticketId: number,
  text: string,
  sources: CriterionSource[],
  reviews: BacklogPreferences['reviews'][string] = [],
): CriteriaCoverage {
  const digest = hash(text),
    occurrences = new Map<string, number>();
  const lines = text
    .split('\n')
    .map((s) => s.replace(/^\s*(?:[•*\-]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 100);
  const rows = lines.map((text) => {
    const occurrence = (occurrences.get(text) ?? 0) + 1;
    occurrences.set(text, occurrence);
    const id = hash(`${text}:${occurrence}`),
      review = reviews.find((r) => r.criterionId === id),
      warnings: string[] = [];
    if (review?.criteriaDigest !== digest && review)
      warnings.push('Les critères Azure ont changé depuis cette revue.');
    for (const binding of review?.evidence ?? []) {
      const source = sources.find(
        (s) => s.featureId === binding.featureId && s.proofId === binding.proofId,
      );
      if (!source) warnings.push(`Preuve absente : ${binding.title}`);
      else if (source.fingerprint !== binding.fingerprint || source.state === 'recheck')
        warnings.push(`Preuve à revérifier : ${binding.title}`);
      else if (source.state === 'failed' && review?.verdict !== 'rejected')
        warnings.push(`Preuve en échec : ${binding.title}`);
      else if (source.state === 'pending') warnings.push(`Preuve incomplète : ${binding.title}`);
    }
    const status = !review ? 'missing' : warnings.length ? 'stale' : review.verdict;
    return { id, text, review, status, warnings } as CriteriaCoverage['rows'][number];
  });
  return {
    ticketId,
    digest,
    rows,
    sources,
    fetchedAt: new Date().toISOString(),
    archived: reviews.filter((r) => !rows.some((row) => row.id === r.criterionId)),
  };
}
export async function handleDevOpsBacklog(message: DevOpsBacklogMessage, context: BacklogContext) {
  const { api, state, preferences, save, publish, guard, confirm, sources } = context;
  const coverage = async (id: number) => {
    const ticket = await api.item(id);
    return {
      ...criteriaCoverage(
        id,
        ticket.acceptanceCriteria,
        sources(id),
        preferences.reviews[String(id)],
      ),
      source: ticket.criteriaSource,
    };
  };
  switch (message.type) {
    case 'devopsBacklogLoad': {
      Object.assign(state, await api.load(message.rootId));
      state.plans = structuredClone(preferences.plans);
      if (state.criteria) state.criteria = await coverage(state.criteria.ticketId);
      break;
    }
    case 'devopsBacklogPreview': {
      const parent = await api.item(message.parentId);
      if (parent.revision !== message.revision)
        throw new Error('Le parent a changé. Actualise le backlog avant de préparer le découpage.');
      for (const [index, child] of message.children.entries()) {
        if (!state.types.includes(child.type))
          throw new Error('Choisis un type disponible dans ce projet et actualise le backlog.');
        if (child.after && child.after > index)
          throw new Error('Une dépendance doit viser une proposition précédente.');
        await api.create(parent.id, child, undefined, true);
      }
      const plan = {
        id: randomUUID(),
        parentId: parent.id,
        revision: parent.revision,
        children: structuredClone(message.children),
        status: 'prepared' as const,
        created: [],
        at: new Date().toISOString(),
      };
      // Never discard an interrupted or completed creation receipt to make room for a preview.
      preferences.plans = preferences.plans.filter((p) => p.status !== 'prepared');
      if (preferences.plans.length >= 100)
        throw new Error(
          'Le journal contient déjà 100 créations. Archive les préférences avant de créer un nouveau lot.',
        );
      preferences.plans.push(plan);
      state.plan = plan;
      state.plans = structuredClone(preferences.plans);
      break;
    }
    case 'devopsBacklogApply': {
      const plan = preferences.plans.find((p) => p.id === message.planId);
      if (!plan || plan.status !== 'prepared')
        throw new Error(
          'Ce lot a déjà été tenté ou n’est plus disponible. Consulte son journal pour éviter les doublons.',
        );
      const parent = await api.item(plan.parentId);
      if (parent.revision !== plan.revision)
        throw new Error('Le parent a changé. Prépare un nouvel aperçu.');
      if (
        !(await confirm(
          `Créer ${plan.children.length} tickets dans Azure DevOps ?`,
          `Parent #${parent.id} · ${parent.title}\n\n${plan.children.map((c, i) => `${i + 1}. [${c.type}] ${c.title}\n${c.description}\nCritères : ${c.acceptanceCriteria || 'aucun'}${c.after ? `\nDépend de la proposition ${c.after}.` : ''}`).join('\n\n')}\n\nChaque ticket sera lié à ce parent. Une interruption peut laisser une création partielle, consignée dans KerAI.`,
        ))
      )
        return;
      guard();
      if ((await api.item(parent.id)).revision !== plan.revision)
        throw new Error('Le parent a changé pendant la confirmation. Recharge-le.');
      plan.status = 'applying';
      state.plan = plan;
      state.plans = structuredClone(preferences.plans);
      await save();
      publish();
      try {
        for (const [index, child] of plan.children.entries()) {
          const predecessor = child.after
            ? plan.created.find((c) => c.index === child.after! - 1)?.id
            : undefined;
          if (child.after && !predecessor)
            throw new Error('Le ticket précédent est absent du journal.');
          const created = await api.create(parent.id, child, predecessor);
          if (!created) throw new Error('Réponse de création absente.');
          plan.created.push({ index, id: created.id, url: created.url });
          state.plans = structuredClone(preferences.plans);
          await save();
          publish();
        }
        plan.status = 'complete';
      } catch (error) {
        plan.status = 'partial';
        plan.error =
          `${devOpsErrorMessage(error)} Vérifie Azure avant de préparer les éléments manquants : la dernière demande peut avoir abouti malgré une réponse perdue.`.slice(
            0,
            3000,
          );
      }
      state.plans = structuredClone(preferences.plans);
      await save();
      break;
    }
    case 'devopsBacklogCriteria':
      state.criteria = await coverage(message.ticketId);
      break;
    case 'devopsBacklogReview': {
      const current = await coverage(message.ticketId);
      state.criteria = current;
      const row = current.rows.find((row) => row.id === message.criterionId);
      if (current.digest !== message.digest || !row)
        throw new Error('Les critères ont changé. Relis leur nouvelle version avant de valider.');
      const selected = message.evidence.map((ref) => {
        const source = current.sources.find(
          (s) => s.featureId === ref.featureId && s.proofId === ref.proofId,
        );
        if (!source)
          throw new Error('Une preuve est absente ou sa session n’est plus liée à ce ticket.');
        if (message.verdict === 'accepted' && source.state !== 'observed')
          throw new Error(
            'Une preuve est en échec, incomplète ou à revérifier. Ouvre son dossier de preuves avant de valider ce critère.',
          );
        return {
          featureId: source.featureId,
          proofId: source.proofId,
          fingerprint: source.fingerprint,
          title: source.title,
        };
      });
      if (message.verdict !== 'pending' && !message.note.trim())
        throw new Error('Décris ta validation manuelle ou ton constat avant de l’enregistrer.');
      const review = {
        criterionId: row.id,
        text: row.text,
        criteriaDigest: current.digest,
        verdict: message.verdict,
        note: message.note.trim(),
        evidence: selected,
        at: new Date().toISOString(),
      };
      const existing = preferences.reviews[String(message.ticketId)] ?? [];
      if (existing.length >= 200 && !existing.some((r) => r.criterionId === row.id))
        throw new Error('La grille contient déjà 200 critères historiques.');
      preferences.reviews[String(message.ticketId)] = [
        ...existing.filter((r) => r.criterionId !== row.id),
        review,
      ];
      state.criteria = await coverage(message.ticketId);
      break;
    }
  }
}
