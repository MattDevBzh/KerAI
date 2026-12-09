import { FolderGit2, GitPullRequest, Send, Tickets, Workflow, Rocket, Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DevOpsState } from '../src/shared/devops';

export function DevOpsHeading({
  kind,
  title,
  subtitle,
  state,
  children,
}: {
  kind:
    | 'overview'
    | 'tickets'
    | 'prs'
    | 'delivery'
    | 'pipelines'
    | 'production'
    | 'inbox'
    | 'backlog';
  title: string;
  subtitle: string;
  state: DevOpsState;
  children?: ReactNode;
}) {
  const Icon = {
    overview: FolderGit2,
    tickets: Tickets,
    prs: GitPullRequest,
    delivery: Send,
    pipelines: Workflow,
    production: Rocket,
    inbox: Inbox,
    backlog: Tickets,
  }[kind];
  return (
    <header className={`ops-heading ops-heading-${kind}`}>
      <div className="ops-heading-main">
        <span className="ops-heading-icon">
          <Icon size={28} strokeWidth={1.6} aria-hidden="true" />
        </span>
        <div>
          <span className="devops-eyebrow">
            {state.config?.provider === 'github' ? 'GITHUB' : 'AZURE DEVOPS'}
            <span aria-hidden="true"> / </span>
            {state.config?.repository || 'TON ESPACE DEVOPS'}
          </span>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
      </div>
      <div className="ops-heading-actions">{children}</div>
    </header>
  );
}
