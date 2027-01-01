import type { DeliveryPreview } from '../shared/devops';
import { createHash } from 'node:crypto';

type Provider = 'github' | 'azure-devops';
export interface EffectScope {
  provider: Provider;
  repository: string;
  featureId: string;
  checkout: string;
  preview: DeliveryPreview;
}
interface Qualification {
  provider: Provider;
  repository: string;
  expires: number;
  pilot: { responseLoss: boolean; targetMoved: boolean; revocation: boolean; reference: string };
  candidateChecks: boolean;
}
const stamp = (scope: EffectScope) =>
  createHash('sha256').update(JSON.stringify(scope)).digest('hex');

/** Host only. A pilot report and an explicit per-effect consent are separate.
 * Neither is accepted from a webview, a model output, or a previous process. */
export class DeliveryMandate {
  private trials = new Map<Provider, Qualification>();
  private grants = new Map<string, { until: number; actor: string }>();
  private epoch = 0;
  qualify(q: Qualification) {
    const t = q.pilot;
    if (
      !t.reference.trim() ||
      !t.responseLoss ||
      !t.targetMoved ||
      !t.revocation ||
      !q.candidateChecks ||
      !q.repository ||
      !Number.isFinite(q.expires) ||
      q.expires <= Date.now()
    )
      throw Error('Essai technique incomplet.');
    this.revoke(q.provider);
    this.trials.set(q.provider, structuredClone(q));
  }
  revoke(provider?: Provider) {
    this.epoch++;
    this.grants.clear();
    if (provider) this.trials.delete(provider);
    else this.trials.clear();
  }
  private check(s: EffectScope) {
    const trial = this.trials.get(s.provider),
      p = s.preview;
    if (!trial || trial.repository !== s.repository || trial.expires <= Date.now())
      throw Error('Fournisseur non qualifié pour ce dépôt.');
    if (
      !s.featureId ||
      !s.checkout ||
      !p.branch ||
      !p.head ||
      !p.fingerprint ||
      (p.featureId && p.featureId !== s.featureId)
    )
      throw Error('Périmètre incomplet.');
    if (
      (p.kind === 'push' && !p.remote) ||
      (p.kind === 'pr' &&
        (!p.targetHead || !p.target || p.isDraft !== true || p.reviewers?.length || p.ticketId))
    )
      throw Error('Seule une PR brouillon sans autre effet est autorisée.');
  }
  approve(scope: EffectScope, actor: string, until: number) {
    this.check(scope);
    if (
      !actor.trim() ||
      !Number.isFinite(until) ||
      until <= Date.now() ||
      until > Date.now() + 15 * 60000
    )
      throw Error('Accord hors limites.');
    this.grants.set(stamp(scope), { until, actor });
  }
  // A missing grant always uses the existing native confirmation dialog.
  claim(scope: EffectScope) {
    const key = stamp(scope),
      grant = this.grants.get(key);
    if (!grant) return;
    this.grants.delete(key);
    const epoch = this.epoch;
    let used = false;
    return (current: EffectScope, consume = false) => {
      this.check(current);
      if (used || epoch !== this.epoch || stamp(current) !== key || grant.until <= Date.now())
        throw Error('Autorisation expirée, modifiée ou retirée.');
      if (consume) used = true;
    };
  }
}
