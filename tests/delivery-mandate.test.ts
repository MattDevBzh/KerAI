import { it, expect, vi } from 'vitest';
import { DeliveryMandate, type EffectScope } from '../src/host/DeliveryMandate';

function setup() {
  const gate = new DeliveryMandate();
  const expires = Date.now() + 60000;
  const trial = {
    provider: 'azure-devops' as const,
    repository: 'org/project/repo',
    pilot: { responseLoss: true, targetMoved: true, revocation: true, reference: 'fixture' },
    candidateChecks: true,
    expires,
  };
  const scope: EffectScope = {
    provider: trial.provider,
    repository: trial.repository,
    checkout: '/tmp/fixture',
    featureId: 'f',
    preview: {
      kind: 'push',
      title: 'Publier',
      paths: [],
      remote: 'origin',
      head: 'f'.repeat(40),
      branch: 'feat',
      fingerprint: 'a'.repeat(64),
    },
  };
  return { gate, trial, scope, expires };
}
it('sépare les qualifications Azure et GitHub, le consentement et chaque appel', () => {
  const { gate, scope, trial, expires } = setup();
  expect(() => gate.approve(scope, 'Matt', expires)).toThrow();
  gate.qualify(trial);
  expect(gate.claim(scope)).toBeUndefined();
  expect(() => gate.approve({ ...scope, provider: 'github' }, 'Matt', expires)).toThrow();
  expect(() => gate.qualify({ ...trial, provider: 'github', candidateChecks: false })).toThrow();
  gate.approve(scope, 'Matt', expires);
  const permit = gate.claim(scope)!;
  expect(gate.claim(scope)).toBeUndefined();
  expect(() => permit({ ...scope, checkout: '/other' }, true)).toThrow();
  permit(scope, true);
  expect(() => permit(scope, true)).toThrow();
});
it('révoquer après commit interdit un push déjà réservé', () => {
  const { gate, scope, trial, expires } = setup();
  gate.qualify(trial);
  const commit: EffectScope = {
    ...scope,
    preview: { ...scope.preview, kind: 'commit', paths: ['src/test.ts'] },
  };
  gate.approve(commit, 'Matt', expires);
  gate.claim(commit)!(commit, true);
  gate.approve(scope, 'Matt', expires);
  const push = gate.claim(scope)!;
  push(scope);
  gate.revoke(scope.provider);
  expect(() => push(scope, true)).toThrow();
});
it('refuse la PR prête, les actions secondaires, le déplacement de cible et un mandat expiré', () => {
  vi.useFakeTimers();
  try {
    const { gate, scope, trial, expires } = setup();
    gate.qualify(trial);
    const draft: EffectScope = {
      ...scope,
      preview: {
        ...scope.preview,
        kind: 'pr',
        target: 'main',
        targetHead: 'a'.repeat(40),
        isDraft: true,
      },
    };
    for (const edit of [{ isDraft: false }, { ticketId: 1 }])
      expect(() =>
        gate.approve({ ...draft, preview: { ...draft.preview, ...edit } }, 'Matt', expires),
      ).toThrow();
    gate.approve(draft, 'Matt', expires);
    const permit = gate.claim(draft)!;
    expect(() =>
      permit({ ...draft, preview: { ...draft.preview, targetHead: 'b'.repeat(40) } }, true),
    ).toThrow();
    vi.advanceTimersByTime(61000);
    expect(() => permit(draft, true)).toThrow();
  } finally {
    vi.useRealTimers();
  }
});
