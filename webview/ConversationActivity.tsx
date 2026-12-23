import { useState, type ReactNode } from 'react';
import {
  Check,
  ChevronRight,
  CircleAlert,
  CirclePause,
  LoaderCircle,
  ListChecks,
} from 'lucide-react';
import type { NativeActivity } from '../src/shared/native';
import { actionStatus, activitySummary, describeAction } from './actionLabels';

const statusText = {
  running: 'En cours',
  failed: 'Échec',
  interrupted: 'Interrompu',
  completed: 'Terminé',
};

function StatusIcon({ status }: { status: NativeActivity['status'] }) {
  const Icon = {
    running: LoaderCircle,
    failed: CircleAlert,
    interrupted: CirclePause,
    completed: Check,
  }[status];
  return (
    <Icon size={15} aria-hidden="true" className={status === 'running' ? 'spin' : undefined} />
  );
}

export function ConversationTool({ tool }: { tool: NativeActivity }) {
  const action = describeAction(tool);
  const status = actionStatus(tool);
  const paths = tool.files?.length ? tool.files : action.path ? [action.path] : [];
  return (
    <details className="conversation-tool">
      <summary>
        <span className={'activity-status ' + status}>
          <StatusIcon status={status} />
          {statusText[status]}
        </span>
        {action.title}
        <ChevronRight className="activity-chevron" size={14} aria-hidden="true" />
      </summary>
      <div className="activity-details">
        {paths.map((path) => (
          <code key={path}>{path}</code>
        ))}
        {tool.command && <pre>{tool.command}</pre>}
        <small>
          {tool.tool}
          {tool.exitCode !== undefined && ' · code de sortie ' + tool.exitCode} · {tool.directory}
        </small>
        {tool.output && (
          <details>
            <summary>Sortie de l’outil{tool.truncated ? ' (extrait)' : ''}</summary>
            <pre>{tool.output}</pre>
          </details>
        )}
      </div>
    </details>
  );
}

export function ConversationActivity({
  tools,
  children,
  thinking,
}: {
  tools: NativeActivity[];
  children: () => ReactNode;
  thinking: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const { title, extra, attention, status } = activitySummary(tools);
  return (
    <section className="conversation-intermediate" aria-label="Messages intermédiaires">
      <button
        type="button"
        className="text-button intermediate-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="sr-only">
          {expanded
            ? 'Masquer les messages intermédiaires'
            : 'Afficher les messages intermédiaires'}
        </span>
        <span className={'activity-status ' + status}>
          {tools.length ? (
            <StatusIcon status={status} />
          ) : (
            <ListChecks size={15} aria-hidden="true" />
          )}
          {extra && <strong>{extra}</strong>}
        </span>
        <span>{title || (thinking ? 'Réflexion de l’agent' : 'Suivi du travail')}</span>
        {attention && <strong className="activity-warning">{attention}</strong>}
        <ChevronRight className="activity-chevron" size={14} aria-hidden="true" />
      </button>
      {expanded && <div className="intermediate-content">{children()}</div>}
    </section>
  );
}
