import type { PrBlocker, PrReadiness } from '../shared/devopsOperations';
import { AzureOperations, opId, opNow, opObject, opRows, opText } from './AzureOperations';

export async function inspectPrReadiness(ops: AzureOperations, id: number): Promise<PrReadiness> {
  const route = `${await ops.repoRoute()}/pullrequests/${id}`;
  const current = (await ops.read(route)).data;
  const head = opText(opObject(current.lastMergeSourceCommit).commitId);
  const targetHead = opText(opObject(current.lastMergeTargetCommit).commitId);
  const mergeHead = opText(opObject(current.lastMergeCommit).commitId);
  if (!/^[a-f0-9]{40}$/i.test(head) || !/^[a-f0-9]{40}$/i.test(targetHead))
    throw new Error('Les commits source et cible de la PR sont indisponibles.');
  const result: PrReadiness = {
    id,
    head,
    targetHead,
    fetchedAt: opNow(),
    status: 'unknown',
    blockers: [],
    notices: [],
  };
  const add = (
    name: string,
    status: PrBlocker['status'],
    detail: string,
    action: string,
    key: string,
  ) => result.blockers.push({ id: key, name, status, detail, action, url: ops.prUrl(id) });
  if (current.status !== 'active') {
    result.status = 'closed';
    add(
      'État de la PR',
      'optional',
      current.status === 'completed'
        ? 'Cette PR est déjà fusionnée.'
        : 'Cette PR n’est pas active.',
      'Consulter la PR',
      'state',
    );
    return result;
  }
  if (current.isDraft)
    add('Brouillon', 'blocked', 'La PR doit être prête pour la revue.', 'Ouvrir la PR', 'draft');
  if (current.mergeStatus === 'conflicts')
    add(
      'Conflits',
      'blocked',
      'La branche source et la cible sont en conflit.',
      'Examiner les conflits',
      'merge',
    );
  else if (current.mergeStatus !== 'succeeded')
    add(
      'Calcul de fusion',
      current.mergeStatus === 'queued' ? 'pending' : 'unknown',
      'Azure n’a pas confirmé une fusion sans conflit.',
      'Consulter le calcul',
      'merge',
    );
  else
    add(
      'Fusion technique',
      'passed',
      'Azure ne signale pas de conflit sur les commits consultés.',
      'Consulter la PR',
      'merge',
    );
  const reviewers = Array.isArray(current.reviewers) ? current.reviewers.map(opObject) : [];
  for (const reviewer of reviewers.slice(0, 100)) {
    if (reviewer.isRequired && reviewer.vote !== 10 && reviewer.vote !== 5)
      add(
        `Avis de ${opText(reviewer.displayName)}`,
        'blocked',
        Number(reviewer.vote) < 0
          ? 'Un relecteur obligatoire demande des modifications.'
          : 'Un relecteur obligatoire n’a pas approuvé.',
        'Voir les relecteurs',
        `reviewer:${opText(reviewer.id)}`,
      );
  }
  try {
    const response = await ops.read('policy/evaluations', {
      'api-version': '7.1-preview.1',
      artifactId: `vstfs:///CodeReview/CodeReviewId/${(await ops.scope()).projectId}/${id}`,
      includeNotApplicable: 'true',
      $top: '101',
    });
    const rows = opRows(response.data);
    if (rows.length > 100 || response.continuation)
      result.notices.push('Politiques partiellement chargées : consulte Azure avant une fusion.');
    for (const row of rows.slice(0, 100)) {
      const config = opObject(row.configuration),
        context = opObject(row.context);
      const enabled = config.isEnabled !== false && config.isDeleted !== true;
      const blocking = config.isBlocking;
      const name = opText(opObject(config.type).displayName) || 'Règle de branche';
      const status = opText(row.status).toLowerCase();
      const optional = !enabled || blocking === false || status === 'notapplicable';
      const check: PrBlocker = {
        id: opText(row.evaluationId) || `policy:${config.id}`,
        name,
        status: optional
          ? 'optional'
          : status === 'approved'
            ? 'passed'
            : status === 'rejected'
              ? 'blocked'
              : ['queued', 'running'].includes(status)
                ? 'pending'
                : 'unknown',
        detail: !enabled
          ? 'Règle désactivée.'
          : status === 'notapplicable'
            ? 'Règle non applicable à cette PR.'
            : `Évaluation Azure : ${status || 'indisponible'}${blocking === false ? ' · informative' : ''}.`,
        action: 'Voir la règle dans Azure',
        url: ops.prUrl(id),
      };
      if (blocking === undefined && enabled) check.status = 'unknown';
      const settings = opObject(config.settings);
      if (enabled && status !== 'notapplicable') {
        const minimum = opId(settings.minimumApproverCount);
        if (minimum) {
          check.name = 'Approbations requises';
          check.detail = `Azure exige au moins ${minimum} approbation(s). ${status === 'approved' ? 'Règle satisfaite.' : 'Le nombre ou les conditions des approbations ne sont pas encore validés.'}`;
          check.action = 'Voir les avis et les conditions';
        } else if (opId(settings.buildDefinitionId)) {
          check.name = opText(settings.displayName) || 'Validation du build';
          check.detail =
            status === 'approved'
              ? 'Azure indique une validation approuvée.'
              : status === 'rejected'
                ? 'Le build requis n’est pas validé. Consulte le résultat et les étapes en échec.'
                : 'Azure attend une validation du build requis.';
        } else if (/comment/i.test(name)) {
          check.name = 'Discussions à résoudre';
          check.detail =
            status === 'approved'
              ? 'La règle de résolution des discussions est satisfaite.'
              : 'Azure attend la résolution des discussions requises sur cette PR.';
          check.action = 'Voir les discussions';
        } else if (/work.?item/i.test(name)) {
          check.name = 'Tickets associés';
          check.detail =
            status === 'approved'
              ? 'La règle de liaison des tickets est satisfaite.'
              : 'Azure attend la liaison d’un ticket à cette PR.';
          check.action = 'Associer un ticket dans Azure';
        } else if (Array.isArray(settings.requiredReviewerIds)) {
          check.name = 'Relecteurs obligatoires';
          const names = reviewers
            .filter((r) => (settings.requiredReviewerIds as unknown[]).includes(r.id))
            .map((r) => opText(r.displayName));
          check.detail = `${status === 'approved' ? 'Avis obligatoires validés' : 'Avis obligatoires attendus'}${names.length ? ` : ${names.join(', ')}` : '.'}`;
          check.action = 'Voir les relecteurs';
        }
        if (context.isExpired === true) {
          if (!optional) check.status = 'pending';
          check.detail = 'Cette validation a expiré. Azure attend un nouveau résultat.';
        }
      }
      const buildId = opId(context.buildId);
      if (buildId) {
        check.buildId = buildId;
        check.action = 'Voir la validation';
        check.url = ops.buildUrl(buildId);
        try {
          const build = await ops.build(buildId);
          if (
            !optional &&
            status === 'approved' &&
            (build.result !== 'succeeded' || ![head, mergeHead].includes(build.commit))
          ) {
            check.status = 'unknown';
            check.detail =
              'La validation reçue ne correspond pas à un succès sur les commits consultés. Actualise les politiques dans Azure.';
          }
        } catch {
          if (!optional) {
            check.status = 'unknown';
            check.detail = 'Le build de validation est inaccessible : succès non vérifié.';
          }
        }
      } else if (
        !optional &&
        status === 'approved' &&
        opObject(config.type).id === '0609b952-1397-4640-95ec-e00a01b2c241'
      ) {
        check.status = 'unknown';
        check.detail =
          'Azure indique une validation approuvée, mais le build correspondant est absent.';
      }
      result.blockers.push(check);
    }
    if (!rows.length)
      result.notices.push(
        'Aucune politique retournée. Les permissions de fusion restent contrôlées par Azure.',
      );
  } catch {
    result.notices.push('Politiques de branche indisponibles : état de fusion incomplet.');
  }
  const latest = (await ops.read(route)).data;
  if (
    opText(opObject(latest.lastMergeSourceCommit).commitId) !== head ||
    opText(opObject(latest.lastMergeTargetCommit).commitId) !== targetHead ||
    latest.status !== current.status ||
    latest.isDraft !== current.isDraft
  )
    throw new Error('La PR ou sa cible a changé pendant la lecture. Actualise les blocages.');
  result.status = result.blockers.some((b) => b.status === 'blocked')
    ? 'blocked'
    : result.notices.some((n) => !n.startsWith('Aucune politique')) ||
        result.blockers.some((b) => b.status === 'unknown')
      ? 'unknown'
      : result.blockers.some((b) => b.status === 'pending')
        ? 'pending'
        : 'clear';
  return result;
}
