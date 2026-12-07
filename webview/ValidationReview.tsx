import { useEffect, useState } from 'react';
import type { ClientMessage, Feature, StudioState } from '../src/shared/types';
import { featureStateKey } from '../src/shared/collaboration';
import { subscribe } from './bridge';
import { CorrectionPanel, FinalSummary } from './CollaborationUI';
import { Modal } from './SessionPrimitives';
import { StepPanel } from './StepPanel';
import { OptionalStepChoice } from './OptionalStepsUI';

/** The inbox uses the same approval, editing and correction contracts as a session. */
export function ValidationReview({
  feature,
  stepId,
  state,
  dispatch,
  onOpen,
  onDirtyChange,
}: {
  feature: Feature;
  stepId: string;
  state: StudioState;
  dispatch: (message: ClientMessage) => void;
  onOpen: (featureId: string, stepId: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [selectedStep, setSelectedStep] = useState(stepId);
  const [dirty, setDirty] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    description: string;
    action: () => void;
  }>();
  const [correction, setCorrection] = useState<{
    sourceStepId: string;
    initialFeedback: string;
    findingIds?: string[];
    commentIds?: string[];
    rootStepIds?: string[];
  }>();
  const [finalPending, setFinalPending] = useState(false);
  const [finalError, setFinalError] = useState('');
  useEffect(() => {
    onDirtyChange(dirty || Boolean(correction));
  }, [dirty, correction]);
  const step = feature.steps.find((s) => s.id === selectedStep) ?? feature.steps.at(-1);
  useEffect(
    () =>
      subscribe((message) => {
        if (message.type === 'featureFinalizationResult' && message.featureId === feature.id) {
          setFinalPending(false);
          setFinalError(message.error ?? '');
        }
      }),
    [feature.id],
  );
  const changeStep = (id: string) => {
    if (dirty || correction) return;
    setSelectedStep(id);
  };
  return (
    <section className="validation-inspector" aria-label={`Relecture intégrée · ${feature.title}`}>
      {confirmation && (
        <Modal
          title={confirmation.title}
          subtitle={confirmation.description}
          onClose={() => setConfirmation(undefined)}
        >
          <div className="modal-actions">
            <button className="button secondary" onClick={() => setConfirmation(undefined)}>
              Annuler
            </button>
            <button
              className="button primary"
              onClick={() => {
                confirmation.action();
                setConfirmation(undefined);
              }}
            >
              Confirmer
            </button>
          </div>
        </Modal>
      )}
      {correction && (
        <CorrectionPanel
          feature={feature}
          state={state}
          {...correction}
          dispatch={dispatch}
          onClose={() => setCorrection(undefined)}
        />
      )}
      {step && feature.optionalRequest?.stepId === step.id && (
        <OptionalStepChoice
          feature={feature}
          step={step}
          state={state}
          dispatch={dispatch}
          automatic
          busy={dirty || Boolean(correction)}
        />
      )}
      {feature.status === 'awaiting_final_validation' && (
        <FinalSummary
          feature={feature}
          state={state}
          busy={finalPending || dirty || Boolean(correction)}
          error={finalError}
          finalized={false}
          token=""
          onFinalize={() => {
            setFinalPending(true);
            setFinalError('');
            dispatch({
              type: 'finalizeFeature',
              featureId: feature.id,
              expectedStateKey: featureStateKey(feature),
            });
          }}
          onCorrection={() => step && setCorrection({ sourceStepId: step.id, initialFeedback: '' })}
        />
      )}
      {step && (
        <StepPanel
          key={`${feature.id}:${step.id}`}
          feature={feature}
          step={step}
          state={state}
          dispatch={dispatch}
          selectStep={changeStep}
          configureTeam={() => onOpen(feature.id, step.id)}
          openPair={() => onOpen(feature.id, step.id)}
          confirm={(title, description, action) => setConfirmation({ title, description, action })}
          onDirtyChange={setDirty}
          onCorrection={(sourceStepId, initialFeedback = '', findingIds, commentIds, rootStepIds) =>
            setCorrection({ sourceStepId, initialFeedback, findingIds, commentIds, rootStepIds })
          }
        />
      )}
    </section>
  );
}
