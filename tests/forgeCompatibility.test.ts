import { describe, expect, it } from 'vitest';
import {
  evaluateAzureReposCompatibility,
  evaluateForgeCompatibility,
  evaluateGitHubCompatibility,
  worstForgeVerificationState,
  type AzureReposObservation,
  type ForgeMergeCandidate,
  type ForgeObservation,
  type GitHubObservation,
} from '../src/shared/forgeCompatibility';

const HEAD = '1111111111111111111111111111111111111111';
const TARGET = '2222222222222222222222222222222222222222';
const MERGE = '3333333333333333333333333333333333333333';
const OLD = '4444444444444444444444444444444444444444';

const bare: ForgeMergeCandidate = { headSha: HEAD, targetSha: TARGET };
const candidate: ForgeMergeCandidate = { ...bare, mergeSha: MERGE };
const mergeCandidate: ForgeMergeCandidate = { headSha: HEAD, targetSha: TARGET, mergeSha: MERGE };

function codes(verdict: { reasons: { code: string }[] }): string[] {
  return verdict.reasons.map((reason) => reason.code);
}

function azureObservation(): AzureReposObservation {
  return {
    provider: 'azure-repos',
    observedAt: '2026-01-01T00:00:00.000Z',
    pagesComplete: true,
    repository: { id: 'repo-1', project: 'Proj', name: 'Repo' },
    pullRequest: {
      id: 42,
      status: 'active',
      sourceCommitSha: HEAD,
      mergeCommitSha: MERGE,
      targetCommitSha: TARGET,
    },
    iteration: { id: 7, sourceCommitSha: HEAD, targetCommitSha: TARGET },
    policies: [
      {
        id: 'pol-1',
        type: 'Build',
        displayName: 'Build requis',
        status: 'approved',
        blocking: true,
        definitionId: 'def-1',
      },
      {
        id: 'pol-2',
        type: 'Required reviewers',
        displayName: 'Relecteurs requis',
        status: 'approved',
        blocking: true,
      },
    ],
    builds: [
      {
        id: 'b-1',
        definitionId: 'def-1',
        definitionName: 'CI',
        status: 'completed',
        result: 'succeeded',
        sourceSha: MERGE,
        finishedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    votes: [{ reviewerId: 'r-1', displayName: 'Alice', vote: 10, required: true }],
  };
}

function gitHubObservation(): GitHubObservation {
  return {
    provider: 'github',
    observedAt: '2026-01-01T00:00:00.000Z',
    pagesComplete: true,
    repository: { owner: 'acme', name: 'widgets' },
    pullRequest: { number: 12, state: 'open', headSha: HEAD, baseSha: TARGET, testMergeSha: MERGE },
    protection: {
      requiredProducers: [{ context: 'ci/build', producer: 'Acme CI' }, { context: 'ci/test' }],
      requireMergeGroup: false,
      requiredApprovals: 1,
    },
    checks: [
      {
        id: 'c-1',
        name: 'ci/build',
        producer: 'Acme CI',
        status: 'completed',
        conclusion: 'success',
        headSha: MERGE,
        concludedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'c-2',
        name: 'ci/test',
        status: 'completed',
        conclusion: 'success',
        headSha: MERGE,
        concludedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    mergeGroup: null,
    reviews: [{ author: 'alice', state: 'APPROVED', submittedAt: '2026-01-01T00:00:00.000Z' }],
  };
}

describe('Azure Repos — cas nominal et liaisons', () => {
  it('vérifie la compatibilité et les votes, et lie dépôt, PR, itération, politiques et build', () => {
    const evaluation = evaluateAzureReposCompatibility(azureObservation(), candidate);
    expect(evaluation.provider).toBe('azure-repos');
    expect(evaluation.compatibility.state).toBe('verified');
    expect(evaluation.votes.state).toBe('verified');
    const kinds = evaluation.links.map((link) => link.kind);
    expect(kinds).toContain('repository');
    expect(kinds).toContain('pullRequest');
    expect(kinds).toContain('iteration');
    expect(kinds).toContain('policy');
    expect(kinds).toContain('build');
    expect(evaluation.links.find((link) => link.kind === 'repository')?.label).toBe(
      'Dépôt Proj/Repo',
    );
    expect(evaluation.links.find((link) => link.kind === 'pullRequest')?.label).toBe('PR #42');
    expect(evaluation.links.find((link) => link.kind === 'iteration')?.label).toBe('Itération 7');
  });

  it('accepte une preuve portée par le candidat de fusion déclaré', () => {
    const observation = azureObservation();
    observation.pullRequest.mergeCommitSha = MERGE;
    observation.builds![0].sourceSha = MERGE;
    const evaluation = evaluateAzureReposCompatibility(observation, mergeCandidate);
    expect(evaluation.compatibility.state).toBe('verified');
  });
});

describe('Azure Repos — rejets généraux', () => {
  it('rejette une pull request fermée sans affecter les votes', () => {
    const observation = azureObservation();
    observation.pullRequest.status = 'abandoned';
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('failure');
    expect(codes(evaluation.compatibility)).toContain('pr-closed');
    expect(evaluation.compatibility.reasons[0].message).toContain('fermée');
    expect(evaluation.votes.state).toBe('verified');
  });

  it('rejette une tête modifiée', () => {
    const observation = azureObservation();
    observation.pullRequest.sourceCommitSha = OLD;
    observation.iteration!.sourceCommitSha = OLD;
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('head-changed');
  });

  it('rejette une cible modifiée', () => {
    const observation = azureObservation();
    observation.pullRequest.targetCommitSha = OLD;
    observation.iteration!.targetCommitSha = OLD;
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('target-changed');
  });

  it('rejette un candidat de fusion modifié ou non observé', () => {
    const changed = azureObservation();
    changed.pullRequest.mergeCommitSha = OLD;
    const evaluation = evaluateAzureReposCompatibility(changed, mergeCandidate);
    expect(codes(evaluation.compatibility)).toContain('merge-candidate-changed');
    expect(evaluation.compatibility.state).toBe('unknown');

    const missing = azureObservation();
    delete missing.pullRequest.mergeCommitSha;
    const evaluationMissing = evaluateAzureReposCompatibility(missing, mergeCandidate);
    expect(codes(evaluationMissing.compatibility)).toContain('merge-candidate-missing');
  });

  it('rejette des pages incomplètes en citant la raison', () => {
    const observation = azureObservation();
    observation.pagesComplete = false;
    observation.incompleteReason = 'page 2 des politiques manquante';
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('pages-incomplete');
    expect(evaluation.compatibility.reasons[0].message).toContain('page 2 des politiques');
  });
});

describe('Azure Repos — itération, politiques et builds', () => {
  it('rejette une itération inconnue ou décalée', () => {
    const unknown = azureObservation();
    unknown.iteration = null;
    const evaluationUnknown = evaluateAzureReposCompatibility(unknown, candidate);
    expect(codes(evaluationUnknown.compatibility)).toContain('iteration-unknown');

    const shifted = azureObservation();
    shifted.iteration!.sourceCommitSha = OLD;
    const evaluationShifted = evaluateAzureReposCompatibility(shifted, candidate);
    expect(codes(evaluationShifted.compatibility)).toContain('iteration-mismatch');
  });

  it('rejette des politiques inconnues', () => {
    const observation = azureObservation();
    observation.policies = null;
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('policies-unknown');
  });

  it('distingue politique bloquante rejetée, en attente, et non bloquante', () => {
    const rejected = azureObservation();
    rejected.policies![0].status = 'rejected';
    const evaluationRejected = evaluateAzureReposCompatibility(rejected, candidate);
    expect(evaluationRejected.compatibility.state).toBe('failure');
    expect(codes(evaluationRejected.compatibility)).toContain('policy-rejected');

    const pending = azureObservation();
    pending.policies![0].status = 'running';
    const evaluationPending = evaluateAzureReposCompatibility(pending, candidate);
    expect(evaluationPending.compatibility.state).toBe('unknown');
    expect(codes(evaluationPending.compatibility)).toContain('policy-pending');

    const nonBlocking = azureObservation();
    nonBlocking.policies!.push({ ...nonBlocking.policies![0], id: 'also-required' });
    nonBlocking.policies![0].status = 'rejected';
    nonBlocking.policies![0].blocking = false;
    const evaluationNonBlocking = evaluateAzureReposCompatibility(nonBlocking, candidate);
    expect(evaluationNonBlocking.compatibility.state).toBe('verified');
    expect(evaluationNonBlocking.links.find((link) => link.kind === 'policy')?.state).toBe(
      'failure',
    );
  });

  it('rejette des builds inconnus', () => {
    const observation = azureObservation();
    observation.builds = null;
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('builds-unknown');
  });

  it('rejette une définition requise sans build, avec build périmé ou limité à la tête', () => {
    const missing = azureObservation();
    missing.builds = [];
    const evaluationMissing = evaluateAzureReposCompatibility(missing, candidate);
    expect(codes(evaluationMissing.compatibility)).toContain('build-missing');

    const stale = azureObservation();
    stale.builds![0].sourceSha = OLD;
    const evaluationStale = evaluateAzureReposCompatibility(stale, candidate);
    expect(evaluationStale.compatibility.state).toBe('unknown');
    expect(codes(evaluationStale.compatibility)).toContain('proof-stale');

    const headOnly = azureObservation();
    headOnly.pullRequest.mergeCommitSha = MERGE;
    headOnly.builds![0].sourceSha = HEAD;
    const evaluationHeadOnly = evaluateAzureReposCompatibility(headOnly, mergeCandidate);
    expect(evaluationHeadOnly.compatibility.state).toBe('unknown');
    expect(codes(evaluationHeadOnly.compatibility)).toContain('proof-head-only');
  });

  it('évalue le résultat du build à jour : échec ou absence de résultat', () => {
    const failed = azureObservation();
    failed.builds![0].result = 'failed';
    const evaluationFailed = evaluateAzureReposCompatibility(failed, candidate);
    expect(evaluationFailed.compatibility.state).toBe('failure');
    expect(codes(evaluationFailed.compatibility)).toContain('build-failed');

    const running = azureObservation();
    running.builds![0].status = 'inProgress';
    running.builds![0].result = undefined;
    const evaluationRunning = evaluateAzureReposCompatibility(running, candidate);
    expect(evaluationRunning.compatibility.state).toBe('unknown');
    expect(codes(evaluationRunning.compatibility)).toContain('build-pending');
  });
});

describe('Azure Repos — votes distincts de la compatibilité', () => {
  it('rejette un vote requis négatif sans toucher à la compatibilité', () => {
    const observation = azureObservation();
    observation.votes = [{ reviewerId: 'r-1', displayName: 'Alice', vote: -10, required: true }];
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('failure');
    expect(codes(evaluation.votes)).toContain('vote-rejected');
    expect(evaluation.compatibility.state).toBe('verified');
  });

  it('laisse un vote requis en attente dans l’inconnu', () => {
    const observation = azureObservation();
    observation.votes = [{ reviewerId: 'r-1', displayName: 'Alice', vote: 0, required: true }];
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('unknown');
    expect(codes(evaluation.votes)).toContain('vote-pending');
  });

  it('accepte un vote requis approuvé avec suggestions et ignore les votes non requis', () => {
    const observation = azureObservation();
    observation.votes = [
      { reviewerId: 'r-1', displayName: 'Alice', vote: 5, required: true },
      { reviewerId: 'r-2', displayName: 'Bob', vote: -10, required: false },
    ];
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('verified');
  });

  it('rejette des votes inconnus sans toucher à la compatibilité', () => {
    const observation = azureObservation();
    observation.votes = null;
    const evaluation = evaluateAzureReposCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('unknown');
    expect(codes(evaluation.votes)).toContain('votes-unknown');
    expect(evaluation.compatibility.state).toBe('verified');
  });
});

describe('GitHub — cas nominal et liaisons', () => {
  it('vérifie la compatibilité et les votes, et lie dépôt, PR, checks et producteurs requis', () => {
    const evaluation = evaluateGitHubCompatibility(gitHubObservation(), candidate);
    expect(evaluation.provider).toBe('github');
    expect(evaluation.compatibility.state).toBe('verified');
    expect(evaluation.votes.state).toBe('verified');
    const kinds = evaluation.links.map((link) => link.kind);
    expect(kinds).toContain('repository');
    expect(kinds).toContain('pullRequest');
    expect(kinds).toContain('check');
    expect(kinds).toContain('producer');
    // Groupe de fusion non applicable : aucun lien.
    expect(kinds).not.toContain('mergeGroup');
    expect(evaluation.links.find((link) => link.kind === 'repository')?.label).toBe(
      'Dépôt acme/widgets',
    );
  });
});

describe('GitHub — rejets généraux', () => {
  it('rejette une pull request fermée', () => {
    const observation = gitHubObservation();
    observation.pullRequest.state = 'closed';
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('failure');
    expect(codes(evaluation.compatibility)).toContain('pr-closed');
  });

  it('rejette une tête ou une cible modifiée', () => {
    const headChanged = gitHubObservation();
    headChanged.pullRequest.headSha = OLD;
    expect(codes(evaluateGitHubCompatibility(headChanged, candidate).compatibility)).toContain(
      'head-changed',
    );

    const targetChanged = gitHubObservation();
    targetChanged.pullRequest.baseSha = OLD;
    expect(codes(evaluateGitHubCompatibility(targetChanged, candidate).compatibility)).toContain(
      'target-changed',
    );
  });

  it('rejette des pages incomplètes', () => {
    const observation = gitHubObservation();
    observation.pagesComplete = false;
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('pages-incomplete');
  });

  it('rejette des protections inconnues, y compris pour les votes', () => {
    const observation = gitHubObservation();
    observation.protection = null;
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('protection-unknown');
    expect(evaluation.votes.state).toBe('unknown');
    expect(codes(evaluation.votes)).toContain('votes-protection-unknown');
  });
});

describe('GitHub — checks et producteurs requis', () => {
  it('rejette des checks inconnus', () => {
    const observation = gitHubObservation();
    observation.checks = null;
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('checks-unknown');
    expect(
      evaluation.links
        .filter((link) => link.kind === 'producer')
        .every((l) => l.state === 'unknown'),
    ).toBe(true);
  });

  it('rejette une vérification requise absente', () => {
    const observation = gitHubObservation();
    observation.checks = observation.checks!.filter((check) => check.name !== 'ci/test');
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('check-missing');
  });

  it('exige le producteur requis : même contexte mais autre application ne suffit pas', () => {
    const observation = gitHubObservation();
    observation.checks![0].producer = 'Other App';
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('check-missing');
  });

  it('distingue un check en échec, en cours et périmé', () => {
    const failed = gitHubObservation();
    failed.checks![0].conclusion = 'failure';
    const evaluationFailed = evaluateGitHubCompatibility(failed, candidate);
    expect(evaluationFailed.compatibility.state).toBe('failure');
    expect(codes(evaluationFailed.compatibility)).toContain('check-failed');

    const running = gitHubObservation();
    running.checks![0].status = 'in_progress';
    running.checks![0].conclusion = undefined;
    const evaluationRunning = evaluateGitHubCompatibility(running, candidate);
    expect(evaluationRunning.compatibility.state).toBe('unknown');
    expect(codes(evaluationRunning.compatibility)).toContain('check-pending');

    const stale = gitHubObservation();
    stale.checks![0].headSha = OLD;
    const evaluationStale = evaluateGitHubCompatibility(stale, candidate);
    expect(evaluationStale.compatibility.state).toBe('unknown');
    expect(codes(evaluationStale.compatibility)).toContain('proof-stale');
  });

  it('retient la dernière exécution d’un check requis', () => {
    const observation = gitHubObservation();
    observation.checks!.push({
      id: 'c-1b',
      name: 'ci/build',
      producer: 'Acme CI',
      status: 'completed',
      conclusion: 'failure',
      headSha: MERGE,
      concludedAt: '2025-12-31T00:00:00.000Z',
    });
    // L’exécution la plus récente reste celle de succès.
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('verified');
  });
});

describe('GitHub — groupe de fusion', () => {
  function mergeQueueObservation(): GitHubObservation {
    const observation = gitHubObservation();
    observation.protection!.requireMergeGroup = true;
    observation.mergeGroup = {
      headSha: MERGE,
      checks: [
        {
          id: 'g-1',
          name: 'ci/build',
          producer: 'Acme CI',
          status: 'completed',
          conclusion: 'success',
          headSha: MERGE,
          concludedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'g-2',
          name: 'ci/test',
          status: 'completed',
          conclusion: 'success',
          headSha: MERGE,
          concludedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    return observation;
  }

  it('vérifie les checks du groupe de fusion et le lie lorsqu’il est applicable', () => {
    const evaluation = evaluateGitHubCompatibility(mergeQueueObservation(), mergeCandidate);
    expect(evaluation.compatibility.state).toBe('verified');
    const link = evaluation.links.find((item) => item.kind === 'mergeGroup');
    expect(link?.state).toBe('verified');
    expect(link?.label).toContain('Groupe de fusion');
  });

  it('rejette un groupe de fusion requis mais non observé', () => {
    const observation = mergeQueueObservation();
    observation.mergeGroup = null;
    const evaluation = evaluateGitHubCompatibility(observation, mergeCandidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('merge-group-missing');
  });

  it('rejette un candidat de fusion modifié', () => {
    const observation = mergeQueueObservation();
    observation.mergeGroup!.headSha = OLD;
    const evaluation = evaluateGitHubCompatibility(observation, mergeCandidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('merge-candidate-changed');
  });

  it('rejette un groupe de fusion requis sans candidat déclaré', () => {
    const evaluation = evaluateGitHubCompatibility(mergeQueueObservation(), bare);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('merge-candidate-missing');
  });

  it('rejette une preuve limitée à la tête lorsque le groupe de fusion est requis', () => {
    const observation = mergeQueueObservation();
    observation.mergeGroup!.checks = [];
    observation.checks!.forEach((c) => (c.headSha = HEAD));
    const evaluation = evaluateGitHubCompatibility(observation, mergeCandidate);
    expect(evaluation.compatibility.state).toBe('unknown');
    expect(codes(evaluation.compatibility)).toContain('proof-head-only');
  });

  it('ignore le groupe de fusion lorsqu’il n’est pas applicable', () => {
    const observation = gitHubObservation();
    observation.mergeGroup = {
      headSha: MERGE,
      checks: [
        {
          id: 'g-1',
          name: 'ci/build',
          status: 'completed',
          conclusion: 'failure',
          headSha: MERGE,
        },
      ],
    };
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.compatibility.state).toBe('verified');
    expect(evaluation.links.map((link) => link.kind)).not.toContain('mergeGroup');
  });
});

describe('GitHub — votes distincts de la compatibilité', () => {
  it('rejette une revue demandant des modifications sans toucher à la compatibilité', () => {
    const observation = gitHubObservation();
    observation.reviews = [{ author: 'alice', state: 'CHANGES_REQUESTED' }];
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('failure');
    expect(codes(evaluation.votes)).toContain('vote-rejected');
    expect(evaluation.compatibility.state).toBe('verified');
  });

  it('rejette des approbations insuffisantes', () => {
    const observation = gitHubObservation();
    observation.protection!.requiredApprovals = 2;
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('unknown');
    expect(codes(evaluation.votes)).toContain('votes-pending');
  });

  it('ignore une approbation rejetée (DISMISSED) en dernière position', () => {
    const observation = gitHubObservation();
    observation.reviews = [
      { author: 'alice', state: 'APPROVED', submittedAt: '2026-01-01T00:00:00.000Z' },
      { author: 'alice', state: 'DISMISSED', submittedAt: '2026-01-02T00:00:00.000Z' },
    ];
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('unknown');
    expect(codes(evaluation.votes)).toContain('votes-pending');
  });

  it('rejette des votes inconnus sans toucher à la compatibilité', () => {
    const observation = gitHubObservation();
    observation.reviews = null;
    const evaluation = evaluateGitHubCompatibility(observation, candidate);
    expect(evaluation.votes.state).toBe('unknown');
    expect(codes(evaluation.votes)).toContain('votes-unknown');
    expect(evaluation.compatibility.state).toBe('verified');
  });
});

describe('Point d’entrée et utilitaires', () => {
  it('dispatche selon le fournisseur observé', () => {
    const azure = evaluateForgeCompatibility(azureObservation(), candidate);
    expect(azure.provider).toBe('azure-repos');
    const github = evaluateForgeCompatibility(gitHubObservation(), candidate);
    expect(github.provider).toBe('github');
  });

  it('refuse un fournisseur non supporté', () => {
    const unknown = { provider: 'gitlab' } as unknown as ForgeObservation;
    expect(() => evaluateForgeCompatibility(unknown, candidate)).toThrow(
      /Fournisseur non supporté/,
    );
  });

  it('calcule le pire état de vérification', () => {
    expect(worstForgeVerificationState([])).toBe('verified');
    expect(worstForgeVerificationState(['verified', 'unknown'])).toBe('unknown');
    expect(worstForgeVerificationState(['unknown', 'failure', 'verified'])).toBe('failure');
  });
});
it('ne confond jamais un succès de branche et une recette de fusion', () => {
  const az = azureObservation();
  az.builds![0].sourceSha = HEAD;
  const gh = gitHubObservation();
  gh.checks!.forEach((c) => (c.headSha = HEAD));
  for (const x of [az, gh])
    for (const y of [bare, candidate])
      expect(evaluateForgeCompatibility(x, y).compatibility.state).toBe('unknown');
});
it('le commentaire suivant une demande de changement ne l’annule pas', () => {
  const x = gitHubObservation();
  x.reviews = [
    { author: 'a', state: 'CHANGES_REQUESTED' },
    { author: 'a', state: 'COMMENTED' },
  ];
  expect(evaluateForgeCompatibility(x, candidate).votes.state).toBe('failure');
});
