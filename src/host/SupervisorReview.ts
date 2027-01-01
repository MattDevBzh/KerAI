import type { PrInspection } from '../shared/devops';
import type { ReviewLink, ReviewPoint } from '../shared/supervisor';
import { fingerprint } from './MissionEvidence';

export const reviewKey = (l: ReviewLink) =>
  JSON.stringify([l.owner, l.repository, l.pr, l.featureId]);
type Slot = { point: ReviewPoint; failures: number; timer?: NodeJS.Timeout; end: number };
export function summarizeReview(
  link: ReviewLink,
  detail: PrInspection,
  watching: boolean,
): ReviewPoint {
  const a = detail.assessment;
  const point: ReviewPoint = {
    ...link,
    watching,
    at: detail.fetchedAt,
    head: detail.head,
    label: 'Compatibilité inconnue',
  };
  if (!a || detail.id !== link.pr || detail.head !== a.candidate.headSha || !a.candidate.mergeSha)
    return point;
  const reasons = [...a.compatibility.reasons, ...a.votes.reasons];
  const closed = reasons.some((r) => r.code === 'pr-closed');
  const incomplete = reasons.some(
    (r) =>
      r.state === 'unknown' && /pages|iteration|changed|stale|incomplete|candidate/.test(r.code),
  );
  const failing = reasons.filter(
    (r) =>
      r.state === 'failure' && ['build-failed', 'check-failed', 'vote-rejected'].includes(r.code),
  );
  point.label = closed
    ? 'PR fermée'
    : incomplete
      ? 'Observation partielle'
      : failing.length
        ? 'Retour de revue'
        : a.compatibility.state === 'verified'
          ? 'Compatibilité vérifiée'
          : 'Vérification en attente';
  if (!closed && !incomplete && detail.sourceBranch && failing.length) {
    point.failure = failing
      .map((r) => r.message)
      .join(' · ')
      .slice(0, 800);
    point.signature = fingerprint([
      reviewKey(link),
      a.provider,
      detail.sourceBranch,
      a.candidate,
      failing,
      a.links.filter((l) => l.state === 'failure'),
    ]);
  }
  if (closed) point.watching = false;
  return point;
}
/** Subscription lives only while the cockpit stays open. Never replay a missed tick. */
export class ReviewMonitor {
  private slots = new Map<string, Slot>();
  private reads = new Map<string, Promise<PrInspection>>();
  constructor(
    private read: (l: ReviewLink) => Promise<PrInspection>,
    private publish: () => void,
  ) {}
  list(links: ReviewLink[]) {
    const visible = new Map(links.map((l) => [reviewKey(l), l]));
    for (const [key, slot] of this.slots) if (!visible.has(key)) this.stop(slot.point);
    return [...visible].map(([key, l]) => this.slots.get(key)?.point ?? { ...l, watching: false });
  }
  stop(link: ReviewLink) {
    const key = reviewKey(link);
    clearTimeout(this.slots.get(key)?.timer);
    this.slots.delete(key);
  }
  clear() {
    for (const slot of this.slots.values()) this.stop(slot.point);
  }
  async monitor(link: ReviewLink, mode: 'watch' | 'once' | 'stop') {
    const key = reviewKey(link),
      old = this.slots.get(key);
    this.stop(link);
    if (mode === 'stop') return;
    const watching = mode === 'watch' || !!old?.point.watching;
    if (watching && [...this.slots.values()].filter((s) => s.point.watching).length >= 6)
      throw Error('Six PR sont déjà suivies.');
    const slot: Slot = {
      point: { ...link, watching },
      failures: 0,
      end: old?.point.watching ? old.end : Date.now() + 3600000,
    };
    this.slots.set(key, slot);
    const refresh = async () => {
      if (this.slots.get(key) !== slot) return;
      if (Date.now() >= slot.end) {
        slot.point = { ...link, watching: false, label: 'Suivi expiré' };
        this.publish();
        return;
      }
      try {
        let request = this.reads.get(key);
        if (!request) {
          request = this.read(link).finally(() => this.reads.delete(key));
          this.reads.set(key, request);
        }
        const result = await request;
        if (this.slots.get(key) !== slot) return;
        slot.point = summarizeReview(link, result, watching);
        slot.failures = 0;
      } catch {
        if (this.slots.get(key) !== slot) return;
        slot.failures++;
        slot.point = { ...link, watching, label: 'Lecture indisponible' };
      }
      if (slot.point.watching) {
        slot.timer = setTimeout(
          () => void refresh(),
          Math.min(600000, 60000 * 2 ** slot.failures, Math.max(1, slot.end - Date.now())),
        );
        slot.timer.unref?.();
      }
      this.publish();
    };
    await refresh();
  }
}
