import type { DevOpsClientMessage } from '../src/shared/devops';
import {
  buildDuration,
  type PipelineDetail,
  type PipelineLog,
  type PipelineStep,
} from '../src/shared/devopsOperations';
import { StudioDialog } from './StudioDialog';
import { OperationStatus } from './DevOpsOperationsUI';
import { devOpsDate } from './DevOpsUI';

export function PipelineStepDialog({
  step,
  detail,
  log,
  busy,
  error,
  dispatch,
  onSelect,
  onClose,
}: {
  step: PipelineStep;
  detail: PipelineDetail;
  log?: PipelineLog;
  busy: boolean;
  error?: string;
  dispatch: (message: DevOpsClientMessage) => void;
  onSelect: (step: PipelineStep) => void;
  onClose: () => void;
}) {
  const currentLog = log?.buildId === detail.build.id && log.logId === step.logId ? log : undefined;
  const children = detail.steps.filter((s) => s.parentId === step.id);
  const parent = detail.steps.find((s) => s.id === step.parentId);
  const read = (startLine?: number) =>
    step.logId &&
    dispatch({
      type: 'devopsOperationsLog',
      buildId: detail.build.id,
      logId: step.logId,
      startLine,
    });
  return (
    <StudioDialog
      title={step.name}
      subtitle={`${detail.build.pipeline} · #${detail.build.number} · ${step.type}`}
      onClose={onClose}
      className="pipeline-step-dialog"
    >
      {parent && <button onClick={() => onSelect(parent)}>← {parent.name}</button>}
      <div className="operations-section-heading">
        <OperationStatus status={step.result || step.state} />
        <span>{buildDuration(step)}</span>
      </div>
      <p>
        Début : {devOpsDate(step.startTime)} · Fin : {devOpsDate(step.finishTime)}
      </p>
      {step.issues.map((issue, i) => (
        <p className="operations-issue" key={i}>
          {issue}
        </p>
      ))}
      {children.length > 0 && (
        <section aria-label="Sous-étapes">
          <h3>Sous-étapes</h3>
          {children.map((child) => (
            <button className="pipeline-step" key={child.id} onClick={() => onSelect(child)}>
              <strong>{child.name}</strong>
              <OperationStatus status={child.result || child.state} />
              <span>Ouvrir →</span>
            </button>
          ))}
        </section>
      )}
      {step.logId ? (
        <section className="operations-log" aria-label="Journal consulté" aria-busy={busy}>
          <div className="operations-section-heading">
            <h3>Journal #{step.logId}</h3>
            <button disabled={busy} onClick={() => read()}>
              Actualiser le journal
            </button>
          </div>
          {busy && <p role="status">Chargement du journal…</p>}
          {error && (
            <p role="alert" className="operations-error">
              {error}
            </p>
          )}
          {currentLog ? (
            <>
              <p>
                À partir de la ligne {currentLog.startLine + 1} · lecture du{' '}
                {devOpsDate(currentLog.fetchedAt)}
              </p>
              <pre>{currentLog.text || 'Aucune ligne reçue.'}</pre>
              <div className="devops-actions">
                {currentLog.startLine > 0 && (
                  <button
                    disabled={busy}
                    onClick={() => read(Math.max(0, currentLog.startLine - 500))}
                  >
                    Lignes précédentes
                  </button>
                )}
                {currentLog.nextLine !== undefined && (
                  <button disabled={busy} onClick={() => read(currentLog.nextLine)}>
                    Lignes suivantes
                  </button>
                )}
              </div>
            </>
          ) : (
            !busy && <p>Journal non chargé. Utilise « Actualiser le journal » pour réessayer.</p>
          )}
          <small>
            Extrait limité à 500 lignes et 100 000 caractères. Les journaux ne sont pas enregistrés
            dans les préférences.
          </small>
        </section>
      ) : (
        <p>
          Aucun journal associé à cette étape.
          {children.length
            ? ' Ouvre une sous-étape pour consulter son journal.'
            : ' Azure ne fournit pas de journal pour cet élément.'}
        </p>
      )}
    </StudioDialog>
  );
}
