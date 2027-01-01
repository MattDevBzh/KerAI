import type {
  TicketFilters,
  TicketMetadata,
  TicketSearch,
  TicketPreparation,
  TicketDevelopmentPlan,
} from './devopsTickets';
export interface DevOpsConfig {
  provider?: 'azure-devops' | 'github';
  organization: string;
  project: string;
  repository: string;
  remote: string;
}
export interface DevOpsTicket {
  id: number;
  title: string;
  state: string;
  workItemType?: string;
  assignedTo?: string;
  iterationPath?: string;
  areaPath?: string;
  tags?: string[];
  createdDate?: string;
  changedDate?: string;
  url: string;
  description: string;
  acceptanceCriteria: string;
  revision?: number;
  fetchedAt?: string;
  snapshotId?: string;
  detailsLoaded?: boolean;
  detailNotices?: string[];
  extraFields?: { referenceName: string; name: string; value: string }[];
  relations?: {
    name: string;
    kind: 'ticket' | 'pr' | 'attachment' | 'link';
    url?: string;
    reference?: string;
  }[];
  commentsError?: string;
  comments: {
    id: number;
    author: string;
    text: string;
    createdDate?: string;
    modifiedDate?: string;
  }[];
  commentsLoaded?: boolean;
  commentsTruncated?: boolean;
}
export interface DevOpsPullRequest {
  id: number;
  title: string;
  status: string;
  isDraft?: boolean;
  url: string;
  sourceBranch: string;
  targetBranch: string;
  sourceCommit?: string;
  description?: string;
  creationDate?: string;
  closedDate?: string;
  createdBy?: string;
  reviewers?: { id: string; displayName: string; vote: number; isRequired?: boolean }[];
  mergeStatus?: string;
  notices?: string[];
}
export interface DevOpsLink {
  ticketProjectKey?: string;
  targetProjectId?: string;
  featureId: string;
  ticketId?: number;
  ticketUrl?: string;
  projectKey: string;
  pullRequestIds: number[];
  pullRequestUrls?: Record<string, string>;
}
export interface DeliveryFile {
  path: string;
  staged: string;
  unstaged: string;
  untracked: boolean;
  blocked?: string;
}
export interface DeliverySnapshot {
  branch: string;
  head: string;
  fingerprint: string;
  files: DeliveryFile[];
  remote?: string;
  remoteUrl?: string;
  diff: string;
  stagedDiff?: string;
  unstagedDiff?: string;
  untrackedDiff?: string;
  diffTruncated: boolean;
}
export interface DeliveryPreview {
  isDraft?: boolean;
  reviewers?: import('./pullRequestPreparation').PrReviewer[];
  /** Remote target commit used for the displayed PR comparison. */
  targetHead?: string;
  diff?: string;
  diffTruncated?: boolean;
  kind: 'commit' | 'push' | 'pr';
  fingerprint: string;
  branch: string;
  head: string;
  paths: string[];
  title: string;
  description?: string;
  target?: string;
  remote?: string;
  ticketId?: number;
  featureId?: string;
}
export interface DeliveryChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
}
export interface PrInspection {
  sourceBranch?: string;
  assessment?: import('./forgeCompatibility').ForgeCompatibilityEvaluation;
  id: number;
  head: string;
  fetchedAt: string;
  description: string;
  checks: { name: string; status: string; url?: string; head?: string }[];
  comments: { id: string; author: string; text: string; path?: string }[];
  warnings: string[];
}
export interface DevOpsState {
  workspacePath?: string;
  backlog?: import('./devopsBacklog').BacklogState;
  operations?: import('./devopsOperations').DevOpsOperationsState;
  prInspection?: PrInspection;
  prInbox?: { scope: 'mine' | 'review' | 'all'; page: number; hasMore: boolean; status: string };

  deliveryProgress?: { kind: DeliveryPreview['kind']; message: string };
  deliveryResults?: Partial<
    Record<
      DeliveryPreview['kind'],
      {
        status: 'success' | 'cancelled' | 'error';
        message: string;
        head?: string;
        branch?: string;
      }
    >
  >;
  prAdministration?: import('./prAdministration').PrAdministrationState;
  deliverySession?: import('./pullRequestPreparation').DeliverySession;
  prSettings?: import('./pullRequestPreparation').PullRequestSettings;
  prGenerating?: boolean;
  prProgress?: string;
  prGeneration?: import('./pullRequestPreparation').PrGeneration;
  reviewerResults?: import('./pullRequestPreparation').PrReviewer[];
  existingPr?: DevOpsPullRequest;
  ticketFilters?: TicketFilters;
  ticketMetadata?: TicketMetadata;
  ticketSearch?: TicketSearch;
  ticketDetail?: DevOpsTicket;
  ticketDetailError?: { ticketId: number; message: string };
  ticketPreparation?: TicketPreparation;
  ticketCreateResult?: { requestId: string; featureId?: string; error?: string };
  config?: DevOpsConfig;
  authenticated: boolean;
  account?: string;
  busy: boolean;
  error?: string;
  errorAction?: DevOpsClientMessage['type'];
  notices: string[];
  tickets: DevOpsTicket[];
  pullRequests: DevOpsPullRequest[];
  links: DevOpsLink[];
  history: DeliveryChatEntry[];
  snapshot?: DeliverySnapshot;
  preview?: DeliveryPreview;
  refreshedAt?: string;
  truncated?: boolean;
}
export type DevOpsClientMessage =
  | import('./devopsBacklog').DevOpsBacklogMessage
  | import('./devopsOperations').DevOpsOperationsMessage
  | { type: 'devopsAuthenticate'; method?: 'cli' | 'token' }
  | {
      type: 'devopsUpdateTicket';
      ticketId: number;
      snapshotId: string;
      sourceProjectKey: string;
      title: string;
      description: string;
      acceptanceCriteria: string;
    }
  | {
      type: 'devopsSearchPrs';
      scope: 'mine' | 'review' | 'all';
      page: number;
      status: 'active' | 'completed' | 'abandoned' | 'all';
    }
  | { type: 'devopsInspectPr'; id: number }
  | { type: 'devopsReplyPr'; id: number; head: string; text: string }
  | import('./prAdministration').PrAdministrationMessage
  | { type: 'deliverySelectSession'; featureId?: string }
  | {
      type: 'deliverySavePrSettings';
      settings: import('./pullRequestPreparation').PullRequestSettings;
    }
  | { type: 'deliveryGeneratePr'; featureId: string; target: string }
  | { type: 'deliveryCancelGeneration' }
  | { type: 'deliverySearchReviewers'; query: string }
  | { type: 'devopsRefresh' | 'devopsDisconnect' | 'deliveryInspect' }
  | { type: 'devopsConfigure'; config: DevOpsConfig }
  | { type: 'devopsLoadTicket'; ticketId: number }
  | { type: 'devopsLinkFeature'; featureId: string; ticketId: number }
  | {
      type: 'devopsLinkPullRequest';
      pullRequestId: number;
      featureId: string;
      ticketId?: number;
      replaces?: { featureId: string; ticketId?: number };
    }
  | { type: 'devopsUnlinkPullRequest'; pullRequestId: number; featureId: string; ticketId?: number }
  | {
      type: 'devopsSearchTickets';
      sourceProjectKey: string;
      filters: TicketFilters;
      more?: boolean;
    }
  | { type: 'devopsPrepareTicket'; ticketId: number; sourceProjectKey?: string }
  | { type: 'devopsCreateFeature'; ticketId: number; plan: TicketDevelopmentPlan }
  | { type: 'deliveryChat'; text: string }
  | { type: 'deliveryPreviewCommit'; paths: string[]; title?: string; intent?: string }
  | { type: 'deliveryCommit'; paths: string[]; title: string; fingerprint: string }
  | { type: 'deliveryPreviewPush'; remote: string }
  | {
      type: 'deliveryPreviewPr';
      isDraft?: boolean;
      reviewers?: import('./pullRequestPreparation').PrReviewer[];
      title: string;
      description: string;
      target: string;
      ticketId?: number;
      featureId?: string;
    }
  | { type: 'deliveryExecute'; kind: 'commit' | 'push' | 'pr'; fingerprint: string };
