import { useEffect, useRef, useState } from 'react';
import {
  availableStarters,
  localStarter,
  type SessionStarterId,
  type StarterDecision,
} from '../src/shared/sessionStarters';
import type { ClientMessage, StudioState } from '../src/shared/types';
import { isHosted, subscribe } from './bridge';

export function StarterHint({
  title,
  state,
  dispatch,
  choose,
}: {
  title: string;
  state: StudioState;
  dispatch: (message: ClientMessage) => void;
  choose: (id: SessionStarterId) => void;
}) {
  const choices = availableStarters(state);
  const [pending, setPending] = useState(false);
  const [answer, setAnswer] = useState<{
    title: string;
    result?: StarterDecision;
    error?: string;
  }>();
  const request = useRef({ id: '', title: '' });
  useEffect(
    () =>
      subscribe((m) => {
        if (m.type !== 'starterResult' || m.requestId !== request.current.id) return;
        setPending(false);
        setAnswer({ title: request.current.title, result: m.decision, error: m.error });
        request.current = { id: '', title: '' };
      }),
    [],
  );
  const result = answer?.title === title ? answer.result : undefined;
  const suggestion = (id?: SessionStarterId) => {
    const choice = choices.find((c) => c.id === id);
    return choice ? (
      <button type="button" className="text-button" onClick={() => choose(choice.id)}>
        Choisir « {choice.label} »
      </button>
    ) : (
      'Aucun parcours évident.'
    );
  };
  return (
    <details className="starter-hint">
      <summary>Aide au choix du parcours</summary>
      <div>
        <strong>Suggestion locale</strong> · {suggestion(localStarter(title))}
      </div>
      <p>
        Copilot peut aussi classer le titre uniquement. Un appel hors session, potentiellement
        facturé. Le montant en crédits est inconnu.
      </p>
      <button
        type="button"
        className="button secondary"
        disabled={
          !title.trim() ||
          !isHosted ||
          !state.workspace.trusted ||
          state.runtime.state !== 'ready' ||
          pending ||
          choices.length < 2
        }
        onClick={() => {
          const requestId = crypto.randomUUID();
          request.current = { id: requestId, title };
          setAnswer(undefined);
          setPending(true);
          dispatch({ type: 'suggestStarter', title, requestId });
        }}
      >
        {pending ? 'Demande en cours…' : 'Demander un avis à Copilot'}
      </button>
      {state.runtime.state !== 'ready' && <small>Connexion à Copilot requise.</small>}
      {answer?.title === title && (
        <div role="status">
          {answer.error ??
            (result && (
              <>
                <strong>{result.model}</strong> · {suggestion(result.starter)}
                <small>
                  {result.inputTokens ?? '—'} tokens entrants · {result.outputTokens ?? '—'}{' '}
                  sortants
                </small>
              </>
            ))}
        </div>
      )}
      {answer && answer.title !== title && <p>Titre modifié. L’avis précédent est écarté.</p>}
    </details>
  );
}
