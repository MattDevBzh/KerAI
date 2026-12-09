export interface BacklogRelation {
  id: number;
  kind: 'parent' | 'child' | 'predecessor' | 'successor';
}
export interface BacklogItem {
  id: number;
  revision: number;
  title: string;
  type: string;
  state: string;
  url: string;
  description: string;
  acceptanceCriteria: string;
  criteriaSource?: 'field' | 'description';
  relations: BacklogRelation[];
}
export interface BacklogChild {
  type: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
  /** One-based index of an earlier proposal. */
  after?: number;
}
export interface BacklogPlan {
  id: string;
  parentId: number;
  revision: number;
  children: BacklogChild[];
  at: string;
  status: 'prepared' | 'applying' | 'complete' | 'partial';
  created: { index: number; id: number; url: string }[];
  error?: string;
}
export interface CriterionEvidence {
  featureId: string;
  proofId: string;
  fingerprint: string;
  title: string;
}
export interface CriterionReview {
  criterionId: string;
  text: string;
  criteriaDigest: string;
  verdict: 'accepted' | 'rejected' | 'pending';
  note: string;
  at: string;
  evidence: CriterionEvidence[];
}
export interface CriterionSource extends CriterionEvidence {
  featureTitle: string;
  kind: string;
  state: 'observed' | 'failed' | 'pending' | 'recheck';
  content: string;
  reason?: string;
}
export interface CriterionRow {
  id: string;
  text: string;
  review?: CriterionReview;
  status: 'missing' | 'pending' | 'accepted' | 'rejected' | 'stale';
  warnings: string[];
}
export interface CriteriaCoverage {
  source?: 'field' | 'description';
  ticketId: number;
  digest: string;
  rows: CriterionRow[];
  sources: CriterionSource[];
  fetchedAt: string;
  archived: CriterionReview[];
}
export interface BacklogState {
  items: BacklogItem[];
  fetchedAt?: string;
  notices: string[];
  rootId?: number;
  types: string[];
  plan?: BacklogPlan;
  plans: BacklogPlan[];
  criteria?: CriteriaCoverage;
}
export interface BacklogPreferences {
  plans: BacklogPlan[];
  reviews: Record<string, CriterionReview[]>;
}
export type DevOpsBacklogMessage =
  | { type: 'devopsBacklogLoad'; rootId?: number }
  | { type: 'devopsBacklogPreview'; parentId: number; revision: number; children: BacklogChild[] }
  | { type: 'devopsBacklogApply'; planId: string }
  | { type: 'devopsBacklogCriteria'; ticketId: number }
  | {
      type: 'devopsBacklogReview';
      ticketId: number;
      digest: string;
      criterionId: string;
      verdict: CriterionReview['verdict'];
      note: string;
      evidence: { featureId: string; proofId: string }[];
    };
