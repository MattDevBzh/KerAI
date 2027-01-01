/**
 * forgeCompatibility — K14/K15 : compatibilité d’une pull request observée sur
 * Azure Repos ou GitHub.
 *
 * Module pur, sans dépendance et sans effet de bord : aucune action distante,
 * aucune autorisation, aucun merge. L’appelant fournit une observation en lecture
 * seule et un candidat de fusion déclaré ; ce module confronte les deux et rend un
 * verdict argumenté en français.
 *
 * Rejets systématiques :
 * - pull request fermée (verdict « failure ») ;
 * - tête, cible ou candidat de fusion modifiés depuis l’observation ;
 * - pages d’observation incomplètes ;
 * - politiques applicables (Azure) ou protections de branche (GitHub) inconnues ;
 * - preuve limitée à la tête seule ou périmée (produite sur un autre commit).
 *
 * Azure Repos lie : dépôt, pull request, itération, politiques applicables,
 * définition de build et exécutions. GitHub lie : checks, producteurs requis et,
 * seulement lorsqu’il est applicable (groupe de fusion imposé par la protection),
 * le groupe de fusion.
 *
 * Les votes des relecteurs sont évalués séparément de la compatibilité :
 * un vote favorable ne prouve pas la compatibilité, et des vérifications
 * vertes ne valent pas approbation.
 */

export type ForgeProvider = 'azure-repos' | 'github';

export type ForgeVerificationState = 'verified' | 'failure' | 'unknown';

/** Raison française rattachée à un verdict, avec code stable et sévérité. */
export interface ForgeReason {
  code: string;
  state: ForgeVerificationState;
  message: string;
}

export interface ForgeVerdict {
  state: ForgeVerificationState;
  reasons: ForgeReason[];
}

export type ForgeLinkKind =
  | 'repository'
  | 'pullRequest'
  | 'iteration'
  | 'policy'
  | 'build'
  | 'check'
  | 'producer'
  | 'mergeGroup';

/** Entité distante liée à l’évaluation (dépôt, PR, itération, politique, build, check…). */
export interface ForgeLink {
  kind: ForgeLinkKind;
  id: string;
  label: string;
  state: ForgeVerificationState;
  reason?: string;
}

/**
 * Candidat de fusion déclaré par l’appelant : ce que l’on s’apprête à intégrer.
 * `mergeSha` n’est renseigné que lorsqu’un candidat de fusion existe
 * (commit de fusion Azure Repos, tête du groupe de fusion GitHub).
 */
export interface ForgeMergeCandidate {
  /** Tête attendue de la pull request (commit source). */
  headSha: string;
  /** Tête attendue de la branche cible. */
  targetSha: string;
  /** Candidat de fusion attendu, lorsqu’il est applicable. */
  mergeSha?: string;
}

// ---------------------------------------------------------------------------
// Contrats d’observation Azure Repos
// ---------------------------------------------------------------------------

export interface AzureReposRepositoryRef {
  id: string;
  project: string;
  name: string;
}

export interface AzureReposPullRequestRef {
  id: number;
  /** 'active' = ouverte ; 'abandoned' | 'completed' = fermée. */
  status: string;
  /** Tête observée de la pull request (commit source). */
  sourceCommitSha: string;
  /** Tête observée de la branche cible. */
  targetCommitSha: string;
  /** Commit de fusion observé, lorsqu’il existe. */
  mergeCommitSha?: string;
}

export interface AzureReposIterationRef {
  id: number;
  sourceCommitSha: string;
  targetCommitSha: string;
}

export interface AzureReposPolicy {
  id: string;
  type: string;
  displayName: string;
  /** 'approved' | 'rejected' | 'queued' | 'running' | 'notApplicable' | 'broken'… */
  status: string;
  /** Seules les politiques bloquantes conditionnent la compatibilité. */
  blocking: boolean;
  /** Politique de build : identifiant de la définition de build requise. */
  definitionId?: string;
}

export interface AzureReposBuild {
  id: string;
  definitionId: string;
  definitionName: string;
  /** 'completed' | 'inProgress' | 'notStarted'… */
  status: string;
  /** 'succeeded' | 'failed' | 'canceled'… */
  result?: string;
  /** Commit sur lequel ce build a été exécuté. */
  sourceSha: string;
  finishedAt?: string;
}

export interface AzureReposVote {
  reviewerId: string;
  displayName: string;
  /** 10 approuvé, 5 approuvé avec suggestions, 0 sans vote, -5 en attente, -10 rejeté. */
  vote: number;
  required: boolean;
}

export interface AzureReposObservation {
  provider: 'azure-repos';
  observedAt: string;
  /** false lorsque des pages de l’observation n’ont pas été récupérées. */
  pagesComplete: boolean;
  incompleteReason?: string;
  repository: AzureReposRepositoryRef;
  pullRequest: AzureReposPullRequestRef;
  /** null = itération inconnue. */
  iteration: AzureReposIterationRef | null;
  /** null = politiques applicables inconnues. */
  policies: AzureReposPolicy[] | null;
  /** null = définitions de build et exécutions inconnues. */
  builds: AzureReposBuild[] | null;
  /** null = votes inconnus. */
  votes: AzureReposVote[] | null;
}

// ---------------------------------------------------------------------------
// Contrats d’observation GitHub
// ---------------------------------------------------------------------------

export interface GitHubRepositoryRef {
  owner: string;
  name: string;
}

export interface GitHubPullRequestRef {
  number: number;
  /** 'open' | 'closed'. */
  state: string;
  headSha: string;
  baseSha: string;
  testMergeSha?: string;
}

export interface GitHubRequiredProducer {
  /** Contexte de check requis par la protection de branche. */
  context: string;
  /** Application productrice attendue, lorsqu’elle est imposée. */
  producer?: string;
}

export interface GitHubBranchProtection {
  requiredProducers: GitHubRequiredProducer[];
  /** true lorsque la protection impose un groupe de fusion (merge queue). */
  requireMergeGroup: boolean;
  /** Nombre d’approbations requises (0 lorsque la revue n’est pas imposée). */
  requiredApprovals: number;
}

export interface GitHubCheck {
  id: string;
  /** Nom du check (contexte). */
  name: string;
  /** Application productrice du check. */
  producer?: string;
  /** 'completed' | 'in_progress' | 'queued'… */
  status: string;
  /** 'success' | 'failure' | 'neutral' | 'skipped' | 'timed_out' | 'cancelled'… */
  conclusion?: string;
  /** Commit observé par ce check. */
  headSha: string;
  concludedAt?: string;
  url?: string;
}

export interface GitHubMergeGroup {
  headSha: string;
  checks: GitHubCheck[];
}

export interface GitHubReview {
  author: string;
  /** 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING'. */
  state: string;
  submittedAt?: string;
}

export interface GitHubObservation {
  provider: 'github';
  observedAt: string;
  /** false lorsque des pages de l’observation n’ont pas été récupérées. */
  pagesComplete: boolean;
  incompleteReason?: string;
  repository: GitHubRepositoryRef;
  pullRequest: GitHubPullRequestRef;
  /** null = protections de branche inconnues. */
  protection: GitHubBranchProtection | null;
  /** null = checks inconnus. */
  checks: GitHubCheck[] | null;
  /** null = aucun groupe de fusion observé. */
  mergeGroup: GitHubMergeGroup | null;
  /** null = votes (revues) inconnus. */
  reviews: GitHubReview[] | null;
}

export type ForgeObservation = AzureReposObservation | GitHubObservation;

export interface ForgeCompatibilityEvaluation {
  provider: ForgeProvider;
  observedAt: string;
  candidate: ForgeMergeCandidate;
  /** Compatibilité technique : vérifications, politiques, fraîcheur des preuves. */
  compatibility: ForgeVerdict;
  /** Votes des relecteurs, évalués séparément de la compatibilité. */
  votes: ForgeVerdict;
  /** Entités distantes liées à l’évaluation. */
  links: ForgeLink[];
}

// ---------------------------------------------------------------------------
// Utilitaires internes
// ---------------------------------------------------------------------------

const STATE_RANK: Record<ForgeVerificationState, number> = {
  verified: 0,
  unknown: 1,
  failure: 2,
};

/** Pire état parmi ceux fournis : 'failure' > 'unknown' > 'verified'. */
export function worstForgeVerificationState(
  states: ForgeVerificationState[],
): ForgeVerificationState {
  return states.reduce<ForgeVerificationState>(
    (worst, state) => (STATE_RANK[state] > STATE_RANK[worst] ? state : worst),
    'verified',
  );
}

function sameSha(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function shortSha(sha: string | undefined): string {
  if (!sha) return 'inconnu';
  const trimmed = sha.trim();
  return trimmed.length > 8 ? trimmed.slice(0, 8) : trimmed;
}

/** Dernier élément sur la clé (les ex æquo profitent au plus tard dans le tableau). */
function latestBy<T>(items: T[], key: (item: T) => string): T {
  return items.reduce((best, item) => (key(item) >= key(best) ? item : best));
}

interface VerdictCollector {
  add(state: ForgeVerificationState, code: string, message: string): void;
  verdict(successCode: string, successMessage: string): ForgeVerdict;
}

function createCollector(): VerdictCollector {
  const reasons: ForgeReason[] = [];
  return {
    add(state, code, message) {
      if (reasons.some((reason) => reason.code === code && reason.message === message)) return;
      reasons.push({ code, state, message });
    },
    verdict(successCode, successMessage) {
      if (reasons.length === 0) {
        return {
          state: 'verified',
          reasons: [{ code: successCode, state: 'verified', message: successMessage }],
        };
      }
      return {
        state: worstForgeVerificationState(reasons.map((reason) => reason.state)),
        reasons,
      };
    },
  };
}

function incompleteMessage(observation: {
  pagesComplete: boolean;
  incompleteReason?: string;
}): string | undefined {
  return observation.pagesComplete
    ? undefined
    : `Observation incomplète : ${observation.incompleteReason ?? 'des pages n’ont pas été récupérées'}.`;
}

// ---------------------------------------------------------------------------
// Évaluation Azure Repos
// ---------------------------------------------------------------------------

function azurePolicyState(status: string): ForgeVerificationState {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'approved' || normalized === 'notapplicable') return 'verified';
  if (normalized === 'rejected' || normalized === 'broken') return 'failure';
  return 'unknown';
}

function azureBuildState(build: AzureReposBuild): ForgeVerificationState {
  const result = (build.result ?? '').trim().toLowerCase();
  if (build.status.toLowerCase() !== 'completed') return 'unknown';
  if (result === 'succeeded') return 'verified';
  if (result === 'failed' || result === 'canceled' || result === 'cancelled') return 'failure';
  return 'unknown';
}

type ProofScope = 'fresh' | 'head-only' | 'stale';

function proofScope(
  sourceSha: string,
  candidate: ForgeMergeCandidate,
  evidenceSha: string,
): ProofScope {
  if (sameSha(sourceSha, evidenceSha)) return 'fresh';
  if (!sameSha(evidenceSha, candidate.headSha) && sameSha(sourceSha, candidate.headSha)) {
    return 'head-only';
  }
  return 'stale';
}

export function evaluateAzureReposCompatibility(
  observation: AzureReposObservation,
  candidate: ForgeMergeCandidate,
): ForgeCompatibilityEvaluation {
  const compatibility = createCollector();
  const votes = createCollector();
  const links: ForgeLink[] = [];
  const { repository, pullRequest: pr } = observation;

  // Dépôt et pull request :
  links.push({
    kind: 'repository',
    id: repository.id,
    label: `Dépôt ${repository.project}/${repository.name}`,
    state: 'verified',
  });
  const prOpen = pr.status.trim().toLowerCase() === 'active';
  links.push({
    kind: 'pullRequest',
    id: String(pr.id),
    label: `PR #${pr.id}`,
    state: prOpen ? 'verified' : 'failure',
    ...(prOpen ? {} : { reason: `Statut « ${pr.status} ».` }),
  });

  // Rejets généraux :
  if (!prOpen) {
    compatibility.add(
      'failure',
      'pr-closed',
      `Pull request fermée (statut « ${pr.status} ») : aucune fusion n’est possible.`,
    );
  }
  const incomplete = incompleteMessage(observation);
  if (incomplete) compatibility.add('unknown', 'pages-incomplete', incomplete);
  if (!sameSha(pr.sourceCommitSha, candidate.headSha)) {
    compatibility.add(
      'unknown',
      'head-changed',
      `Tête modifiée : la pull request pointe sur ${shortSha(pr.sourceCommitSha)} alors que le candidat attend ${shortSha(candidate.headSha)}.`,
    );
  }
  if (!sameSha(pr.targetCommitSha, candidate.targetSha)) {
    compatibility.add(
      'unknown',
      'target-changed',
      `Cible modifiée : la branche cible pointe sur ${shortSha(pr.targetCommitSha)} alors que le candidat attend ${shortSha(candidate.targetSha)}.`,
    );
  }
  if (candidate.mergeSha !== undefined) {
    if (!pr.mergeCommitSha) {
      compatibility.add(
        'unknown',
        'merge-candidate-missing',
        `Candidat de fusion ${shortSha(candidate.mergeSha)} déclaré mais aucun commit de fusion n’est observé.`,
      );
    } else if (!sameSha(pr.mergeCommitSha, candidate.mergeSha)) {
      compatibility.add(
        'unknown',
        'merge-candidate-changed',
        `Candidat de fusion modifié : ${shortSha(pr.mergeCommitSha)} observé au lieu de ${shortSha(candidate.mergeSha)}.`,
      );
    }
  }

  // Itération : elle identifie le diff exact sous revue.
  const iteration = observation.iteration;
  if (!iteration) {
    links.push({
      kind: 'iteration',
      id: '',
      label: 'Itération inconnue',
      state: 'unknown',
      reason: 'Aucune itération observée.',
    });
    compatibility.add(
      'unknown',
      'iteration-unknown',
      'Itération inconnue : le diff exact sous revue n’est pas établi.',
    );
  } else {
    const matches =
      sameSha(iteration.sourceCommitSha, pr.sourceCommitSha) &&
      sameSha(iteration.targetCommitSha, pr.targetCommitSha);
    links.push({
      kind: 'iteration',
      id: String(iteration.id),
      label: `Itération ${iteration.id}`,
      state: matches ? 'verified' : 'unknown',
      ...(matches
        ? {}
        : { reason: 'Ne correspond plus à la tête et à la cible de la pull request.' }),
    });
    if (!matches) {
      compatibility.add(
        'unknown',
        'iteration-mismatch',
        `L’itération ${iteration.id} ne correspond plus à la tête et à la cible actuelles de la pull request.`,
      );
    }
  }

  // Politiques applicables :
  const policies = observation.policies;
  if (policies === null) {
    compatibility.add(
      'unknown',
      'policies-unknown',
      'Politiques applicables inconnues : les protections de la branche cible n’ont pas été observées.',
    );
  } else {
    for (const policy of policies) {
      const state = azurePolicyState(policy.status);
      links.push({
        kind: 'policy',
        id: policy.id,
        label: `Politique « ${policy.displayName} »`,
        state,
        ...(state === 'verified' ? {} : { reason: `Statut « ${policy.status} ».` }),
      });
      if (!policy.blocking || state === 'verified') continue;
      if (state === 'failure') {
        compatibility.add(
          'failure',
          'policy-rejected',
          `Politique bloquante « ${policy.displayName} » en échec (statut « ${policy.status} »).`,
        );
      } else {
        compatibility.add(
          'unknown',
          'policy-pending',
          `Politique bloquante « ${policy.displayName} » sans verdict (statut « ${policy.status} »).`,
        );
      }
    }
  }

  // Définitions de build et exécutions :
  if (!candidate.mergeSha || sameSha(candidate.mergeSha, candidate.headSha))
    compatibility.add(
      'unknown',
      'proof-head-only',
      'La tête seule ne démontre pas la compatibilité avec la cible.',
    );
  if (!policies?.some((p) => p.blocking && p.definitionId))
    compatibility.add(
      'unknown',
      'definition-unknown',
      'Aucune définition de build requise établie.',
    );
  const evidenceSha = candidate.mergeSha ?? candidate.headSha;
  const builds = observation.builds;
  if (builds === null) {
    compatibility.add('unknown', 'builds-unknown', 'Définitions de build et exécutions inconnues.');
  } else {
    for (const build of builds) {
      const scope = proofScope(build.sourceSha, candidate, evidenceSha);
      const state = scope === 'fresh' ? azureBuildState(build) : 'unknown';
      const reason =
        scope === 'head-only'
          ? 'Preuve limitée à la tête : le candidat de fusion n’est pas couvert.'
          : scope === 'stale'
            ? `Preuve périmée : produite sur ${shortSha(build.sourceSha)}.`
            : state === 'verified'
              ? undefined
              : `Statut « ${build.status} »${build.result ? `, résultat « ${build.result} »` : ''}.`;
      links.push({
        kind: 'build',
        id: build.id,
        label: `Build ${build.definitionName} #${build.id}`,
        state,
        ...(reason ? { reason } : {}),
      });
    }

    const fresh = builds.filter((build) => sameSha(build.sourceSha, evidenceSha));
    // Candidat de fusion déclaré : les preuves doivent le couvrir, pas la tête seule.
    const generalProofRejected =
      candidate.mergeSha !== undefined && builds.length > 0 && fresh.length === 0;
    if (generalProofRejected) {
      const headOnly = builds.some((build) => sameSha(build.sourceSha, candidate.headSha));
      compatibility.add(
        'unknown',
        headOnly ? 'proof-head-only' : 'proof-stale',
        headOnly
          ? `Preuve limitée à la tête : aucun build ne couvre le candidat de fusion ${shortSha(evidenceSha)}.`
          : `Preuve périmée : aucun build ne couvre le candidat de fusion ${shortSha(evidenceSha)}.`,
      );
    }

    // Définitions requises par une politique bloquante :
    const requiredDefinitions = new Map<string, string>();
    for (const policy of policies ?? []) {
      if (policy.blocking && policy.definitionId) {
        requiredDefinitions.set(policy.definitionId, policy.displayName);
      }
    }
    for (const [definitionId, policyName] of requiredDefinitions) {
      const definitionBuilds = builds.filter((build) => build.definitionId === definitionId);
      const definitionName = definitionBuilds[0]?.definitionName ?? definitionId;
      const label = `définition « ${definitionName} » requise par la politique « ${policyName} »`;
      if (definitionBuilds.length === 0) {
        compatibility.add('unknown', 'build-missing', `Aucun build observé pour la ${label}.`);
        continue;
      }
      const definitionFresh = definitionBuilds.filter((build) =>
        sameSha(build.sourceSha, evidenceSha),
      );
      if (definitionFresh.length === 0) {
        if (generalProofRejected) continue; // raison générale déjà levée
        const headOnly =
          !sameSha(evidenceSha, candidate.headSha) &&
          definitionBuilds.some((build) => sameSha(build.sourceSha, candidate.headSha));
        compatibility.add(
          'unknown',
          headOnly ? 'proof-head-only' : 'proof-stale',
          headOnly
            ? `Preuve limitée à la tête : aucun build à jour sur le candidat de fusion pour la ${label}.`
            : `Preuve périmée : aucun build sur le commit attendu ${shortSha(evidenceSha)} pour la ${label}.`,
        );
        continue;
      }
      const latest =
        definitionFresh.find((b) => b.status.toLowerCase() !== 'completed') ??
        latestBy(definitionFresh, (build) => build.finishedAt ?? '');
      const state = azureBuildState(latest);
      if (state === 'failure') {
        compatibility.add(
          'failure',
          'build-failed',
          `Build « ${latest.definitionName} » en échec sur le candidat (résultat « ${latest.result ?? 'inconnu'} »).`,
        );
      } else if (state === 'unknown') {
        compatibility.add(
          'unknown',
          'build-pending',
          `Build « ${latest.definitionName} » sans résultat exploitable sur le candidat (statut « ${latest.status} »).`,
        );
      }
    }
  }

  // Votes des relecteurs (distincts de la compatibilité) :
  if (incomplete) votes.add('unknown', 'votes-incomplete', incomplete);
  const azureVotes = observation.votes;
  let votesSuccess = 'Tous les votes requis sont favorables.';
  if (azureVotes === null) {
    votes.add('unknown', 'votes-unknown', 'Votes des relecteurs inconnus.');
  } else {
    const required = azureVotes.filter((vote) => vote.required);
    if (required.length === 0) {
      votesSuccess = 'Aucun relecteur requis : les votes ne conditionnent pas la fusion.';
    }
    for (const vote of required) {
      if (vote.vote === -10) {
        votes.add(
          'failure',
          'vote-rejected',
          `Relecteur requis « ${vote.displayName} » a rejeté la pull request.`,
        );
      } else if (vote.vote < 5) {
        votes.add(
          'unknown',
          'vote-pending',
          `Vote en attente du relecteur requis « ${vote.displayName} » (vote ${vote.vote}).`,
        );
      }
    }
  }

  return {
    provider: 'azure-repos',
    observedAt: observation.observedAt,
    candidate,
    compatibility: compatibility.verdict(
      'compatibility-verified',
      'Compatibilité vérifiée : aucune politique bloquante en échec et preuves requises à jour sur le candidat.',
    ),
    votes: votes.verdict('votes-verified', votesSuccess),
    links,
  };
}

// ---------------------------------------------------------------------------
// Évaluation GitHub
// ---------------------------------------------------------------------------

const GITHUB_CHECK_OK = ['success'];
const GITHUB_CHECK_FAILED = [
  'failure',
  'timed_out',
  'cancelled',
  'canceled',
  'action_required',
  'startup_failure',
];

function gitHubCheckState(check: GitHubCheck): ForgeVerificationState {
  if (check.status.trim().toLowerCase() !== 'completed') return 'unknown';
  const conclusion = (check.conclusion ?? '').trim().toLowerCase();
  if (GITHUB_CHECK_OK.includes(conclusion)) return 'verified';
  if (GITHUB_CHECK_FAILED.includes(conclusion)) return 'failure';
  return 'unknown';
}

function producerId(required: GitHubRequiredProducer): string {
  return required.producer ? `${required.context}@${required.producer}` : required.context;
}

function producerLabel(required: GitHubRequiredProducer): string {
  return `Producteur requis « ${required.context} »${required.producer ? ` (${required.producer})` : ''}`;
}

export function evaluateGitHubCompatibility(
  observation: GitHubObservation,
  candidate: ForgeMergeCandidate,
): ForgeCompatibilityEvaluation {
  const compatibility = createCollector();
  const votes = createCollector();
  const links: ForgeLink[] = [];
  const { repository, pullRequest: pr } = observation;
  const protection = observation.protection;
  const mergeGroup = observation.mergeGroup;
  const checks = observation.checks;
  const mergeRequired = protection?.requireMergeGroup ?? false;

  // Dépôt et pull request :
  links.push({
    kind: 'repository',
    id: `${repository.owner}/${repository.name}`,
    label: `Dépôt ${repository.owner}/${repository.name}`,
    state: 'verified',
  });
  const prOpen = pr.state.trim().toLowerCase() === 'open';
  links.push({
    kind: 'pullRequest',
    id: String(pr.number),
    label: `PR #${pr.number}`,
    state: prOpen ? 'verified' : 'failure',
    ...(prOpen ? {} : { reason: `État « ${pr.state} ».` }),
  });

  // Rejets généraux :
  if (!prOpen) {
    compatibility.add(
      'failure',
      'pr-closed',
      `Pull request fermée (état « ${pr.state} ») : aucune fusion n’est possible.`,
    );
  }
  const incomplete = incompleteMessage(observation);
  if (incomplete) compatibility.add('unknown', 'pages-incomplete', incomplete);
  if (!sameSha(pr.headSha, candidate.headSha)) {
    compatibility.add(
      'unknown',
      'head-changed',
      `Tête modifiée : la pull request pointe sur ${shortSha(pr.headSha)} alors que le candidat attend ${shortSha(candidate.headSha)}.`,
    );
  }
  if (!sameSha(pr.baseSha, candidate.targetSha)) {
    compatibility.add(
      'unknown',
      'target-changed',
      `Cible modifiée : la branche de base pointe sur ${shortSha(pr.baseSha)} alors que le candidat attend ${shortSha(candidate.targetSha)}.`,
    );
  }
  if (protection === null) {
    compatibility.add(
      'unknown',
      'protection-unknown',
      'Protections de branche inconnues : les vérifications requises ne peuvent pas être établies.',
    );
  }

  // Candidat de fusion et groupe de fusion :
  if (mergeRequired && !mergeGroup) {
    compatibility.add(
      'unknown',
      'merge-group-missing',
      'Groupe de fusion requis par la protection de branche mais non observé.',
    );
  }
  if (!mergeRequired) {
    if (!candidate.mergeSha || sameSha(candidate.mergeSha, candidate.headSha))
      compatibility.add('unknown', 'proof-head-only', 'Le commit de fusion testé est inconnu.');
    else if (!sameSha(candidate.mergeSha, pr.testMergeSha))
      compatibility.add(
        'unknown',
        'merge-candidate-changed',
        'Le commit de fusion ne correspond plus à la PR.',
      );
  } else if (candidate.mergeSha !== undefined && mergeGroup) {
    if (!sameSha(mergeGroup.headSha, candidate.mergeSha)) {
      compatibility.add(
        'unknown',
        'merge-candidate-changed',
        `Candidat de fusion modifié : groupe de fusion ${shortSha(mergeGroup.headSha)} observé au lieu de ${shortSha(candidate.mergeSha)}.`,
      );
    }
  } else if (candidate.mergeSha !== undefined && !mergeRequired) {
    compatibility.add(
      'unknown',
      'merge-candidate-missing',
      `Candidat de fusion ${shortSha(candidate.mergeSha)} déclaré mais aucun groupe de fusion n’est observé.`,
    );
  }
  if (mergeRequired && candidate.mergeSha === undefined) {
    compatibility.add(
      'unknown',
      'merge-candidate-missing',
      'Groupe de fusion requis par la protection de branche : aucun candidat de fusion n’est déclaré.',
    );
  }

  // Lien du groupe de fusion, seulement lorsqu’il est applicable :
  if (mergeRequired && mergeGroup) {
    const matches =
      candidate.mergeSha !== undefined && sameSha(mergeGroup.headSha, candidate.mergeSha);
    links.push({
      kind: 'mergeGroup',
      id: mergeGroup.headSha,
      label: `Groupe de fusion ${shortSha(mergeGroup.headSha)}`,
      state: matches ? 'verified' : 'unknown',
      ...(matches ? {} : { reason: 'Ne correspond pas au candidat de fusion déclaré.' }),
    });
  }

  // Checks observés : liés dans tous les cas, ils ne conditionnent que s’ils sont requis.
  const allChecks = [...(checks ?? []), ...(mergeGroup?.checks ?? [])];
  for (const check of allChecks) {
    const state = gitHubCheckState(check);
    links.push({
      kind: 'check',
      id: check.id,
      label: `Check « ${check.name} »${check.producer ? ` (${check.producer})` : ''} sur ${shortSha(check.headSha)}`,
      state,
      ...(state === 'verified'
        ? {}
        : {
            reason: `Statut « ${check.status} »${check.conclusion ? `, conclusion « ${check.conclusion} »` : ''}.`,
          }),
    });
  }

  // Producteurs requis par la protection de branche :
  if (protection !== null) {
    if (!protection.requiredProducers.length)
      compatibility.add('unknown', 'checks-missing', 'Aucun contrôle obligatoire identifié.');
    const expectedSha = candidate.mergeSha ?? candidate.headSha;
    const pool = mergeRequired ? (mergeGroup?.checks ?? []) : (checks ?? []);
    const evidenceKnown = mergeRequired
      ? mergeGroup !== null && expectedSha !== undefined
      : checks !== null;
    if (!evidenceKnown) {
      if (!mergeRequired) {
        compatibility.add(
          'unknown',
          'checks-unknown',
          'Vérifications (checks) inconnues : les contrôles requis ne peuvent pas être évalués.',
        );
      }
      for (const required of protection.requiredProducers) {
        links.push({
          kind: 'producer',
          id: producerId(required),
          label: producerLabel(required),
          state: 'unknown',
          reason: mergeRequired
            ? 'Groupe de fusion ou candidat de fusion non observé.'
            : 'Vérifications inconnues.',
        });
      }
    } else {
      for (const required of protection.requiredProducers) {
        if (expectedSha === undefined) break; // garanti par evidenceKnown
        const producedBy = (check: GitHubCheck): boolean =>
          check.name === required.context &&
          (required.producer === undefined || check.producer === required.producer);
        const onCandidate = pool
          .filter(producedBy)
          .filter((check) => sameSha(check.headSha, expectedSha));
        let state: ForgeVerificationState = 'verified';
        let reason: string | undefined;
        if (onCandidate.length > 0) {
          const latest =
            onCandidate.find((c) => c.status !== 'completed') ??
            latestBy(onCandidate, (check) => check.concludedAt ?? '');
          state = gitHubCheckState(latest);
          if (state === 'failure') {
            reason = `Conclusion « ${latest.conclusion ?? 'inconnue'} ».`;
            compatibility.add(
              'failure',
              'check-failed',
              `Vérification requise « ${required.context} » en échec (conclusion « ${latest.conclusion ?? 'inconnue'} »).`,
            );
          } else if (state === 'unknown') {
            reason = `Statut « ${latest.status} »${latest.conclusion ? `, conclusion « ${latest.conclusion} »` : ''}.`;
            compatibility.add(
              'unknown',
              'check-pending',
              `Vérification requise « ${required.context} » sans verdict (statut « ${latest.status} »).`,
            );
          }
        } else if (!allChecks.some(producedBy)) {
          state = 'unknown';
          reason = 'Vérification absente de l’observation.';
          compatibility.add(
            'unknown',
            'check-missing',
            `Vérification requise « ${required.context} » absente${mergeRequired ? ' du groupe de fusion' : ' des checks observés'}.`,
          );
        } else if (
          allChecks.some((check) => producedBy(check) && sameSha(check.headSha, candidate.headSha))
        ) {
          state = 'unknown';
          reason = 'Présente sur la tête seule, absente du groupe de fusion.';
          compatibility.add(
            'unknown',
            'proof-head-only',
            `Preuve limitée à la tête : « ${required.context} » n’a pas été exécutée sur le groupe de fusion ${shortSha(expectedSha)}.`,
          );
        } else {
          state = 'unknown';
          reason = `Absente du commit attendu ${shortSha(expectedSha)}.`;
          compatibility.add(
            'unknown',
            'proof-stale',
            `Preuve périmée : « ${required.context} » n’a pas été exécutée sur le commit attendu ${shortSha(expectedSha)}.`,
          );
        }
        links.push({
          kind: 'producer',
          id: producerId(required),
          label: producerLabel(required),
          state,
          ...(reason ? { reason } : {}),
        });
      }
    }
  }

  // Votes (revues), distincts de la compatibilité :
  if (incomplete) votes.add('unknown', 'votes-incomplete', incomplete);
  const reviews = observation.reviews;
  let votesSuccess = 'Aucune revue bloquante et approbations requises satisfaites.';
  if (reviews === null) {
    votes.add('unknown', 'votes-unknown', 'Votes (revues) inconnus.');
  } else {
    // Dernière revue par auteur ; une revue DISMISSED annule les précédentes de cet auteur.
    const latestByAuthor = new Map<string, GitHubReview>();
    for (const review of reviews) {
      if (['COMMENTED', 'PENDING'].includes(review.state)) continue;
      const current = latestByAuthor.get(review.author);
      if (!current || (review.submittedAt ?? '') >= (current.submittedAt ?? '')) {
        latestByAuthor.set(review.author, review);
      }
    }
    const effective = [...latestByAuthor.values()].filter((review) => review.state !== 'DISMISSED');
    const blocking = effective.filter((review) => review.state === 'CHANGES_REQUESTED');
    for (const review of blocking) {
      votes.add(
        'failure',
        'vote-rejected',
        `Revue de ${review.author} : des modifications sont demandées (CHANGES_REQUESTED).`,
      );
    }
    if (blocking.length === 0) {
      if (protection === null) {
        votes.add(
          'unknown',
          'votes-protection-unknown',
          'Protections de branche inconnues : le nombre d’approbations requises ne peut pas être vérifié.',
        );
      } else {
        const approvals = effective.filter((review) => review.state === 'APPROVED').length;
        const required = protection.requiredApprovals;
        if (approvals < required) {
          votes.add(
            'unknown',
            'votes-pending',
            `Approbations insuffisantes : ${approvals} sur ${required} requise${required > 1 ? 's' : ''}.`,
          );
        } else {
          votesSuccess = `Approbations suffisantes : ${approvals} sur ${required} requise${required > 1 ? 's' : ''}, aucune revue bloquante.`;
        }
      }
    }
  }

  return {
    provider: 'github',
    observedAt: observation.observedAt,
    candidate,
    compatibility: compatibility.verdict(
      'compatibility-verified',
      'Compatibilité vérifiée : vérifications requises réussies sur le candidat déclaré.',
    ),
    votes: votes.verdict('votes-verified', votesSuccess),
    links,
  };
}

// ---------------------------------------------------------------------------
// Point d’entrée unique
// ---------------------------------------------------------------------------

export function evaluateForgeCompatibility(
  observation: ForgeObservation,
  candidate: ForgeMergeCandidate,
): ForgeCompatibilityEvaluation {
  if (observation.provider === 'azure-repos') {
    return evaluateAzureReposCompatibility(observation, candidate);
  }
  if (observation.provider === 'github') {
    return evaluateGitHubCompatibility(observation, candidate);
  }
  // Défense en profondeur pour un appelant JavaScript non typé.
  throw new Error(
    `Fournisseur non supporté : ${String((observation as { provider?: unknown }).provider)}.`,
  );
}
