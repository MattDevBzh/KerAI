import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, MessageSquare, Minimize2, ShieldCheck } from 'lucide-react';
import type { ClientMessage, Feature, HumanRequest } from '../src/shared/types';
import { allFeatures } from '../src/shared/subplans';
import { useDialogAccessibility } from './Ergonomics';
import { subscribe } from './bridge';
import './human-requests.css';

type Dispatch = (message: ClientMessage) => void;
const permissionKinds: Record<string, string> = {
  read: 'lecture',
  write: 'écriture',
  shell: 'commande',
  url: 'accès à une adresse',
  mcp: 'outil MCP',
};
const RequestContext = createContext<{
  answers: Record<string, string>;
  answer: (id: string, value: string) => void;
  foreground?: string;
  highlight: (id: string) => void;
  submit: (id: string, value: string) => void;
  pending: Set<string>;
  requests: HumanRequest[];
} | null>(null);

/** A single queue and draft per request, shared by the chat and the foreground dialog. */
export function HumanRequestProvider({
  requests: liveRequests,
  features,
  className,
  dispatch,
  children,
  presentationOnly = false,
  cinemaFeatureId,
}: {
  requests: HumanRequest[];
  features: Feature[];
  className?: string;
  dispatch: Dispatch;
  children: ReactNode;
  presentationOnly?: boolean;
  cinemaFeatureId?: string;
}) {
  const recovered = allFeatures(features).flatMap((feature) =>
    feature.archived
      ? []
      : feature.steps.flatMap((step) => {
          const attempt = step.attempts.at(-1);
          if (
            !attempt ||
            !['waiting_input', 'interrupted', 'cancelled'].includes(step.status) ||
            liveRequests.some((r) => r.featureId === feature.id && r.stepId === step.id)
          )
            return [];
          return attempt.questions
            .filter((q) => !attempt.answers[q.id]?.trim())
            .map((q) => ({
              id: `recovered:${attempt.id}:${q.id}`,
              featureId: feature.id,
              stepId: step.id,
              kind: 'question' as const,
              question: q.text,
              choices: q.choices,
              allowFreeform: true,
              recovery: { attemptId: attempt.id, questionId: q.id },
            }));
        }),
  );
  const requests = [...liveRequests, ...recovered];
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [reduced, setReduced] = useState(new Set<string>());
  const [selected, setSelected] = useState<string>();
  const [pending, setPending] = useState(new Set<string>());
  const pendingRef = useRef(pending);
  useEffect(() => {
    const ids = new Set(requests.map((request) => request.id));
    setAnswers((current) =>
      Object.keys(current).every((id) => ids.has(id))
        ? current
        : Object.fromEntries(Object.entries(current).filter(([id]) => ids.has(id))),
    );
    setReduced((current) =>
      [...current].every((id) => ids.has(id))
        ? current
        : new Set([...current].filter((id) => ids.has(id))),
    );
    if ([...pendingRef.current].some((id) => !ids.has(id))) {
      pendingRef.current = new Set([...pendingRef.current].filter((id) => ids.has(id)));
      setPending(pendingRef.current);
    }
  }, [requests]);
  const family = cinemaFeatureId
    ? allFeatures(features).find((f) => f.id === cinemaFeatureId)
    : undefined;
  const familyIds = family ? new Set(allFeatures([family]).map((f) => f.id)) : undefined;
  const visibleRequests = familyIds ? requests.filter((r) => familyIds.has(r.featureId)) : requests;
  const active =
    visibleRequests.find((r) => r.id === selected) ??
    visibleRequests.find((r) => !reduced.has(r.id));
  const owner = active && allFeatures(features).find((feature) => feature.id === active.featureId);
  const ownerStep = owner && owner.steps.find((step) => step.id === active?.stepId);
  useEffect(
    () =>
      subscribe((message) => {
        if (message.type === 'error') {
          pendingRef.current = new Set();
          setPending(pendingRef.current);
        }
      }),
    [],
  );
  const minimize = () => {
    setReduced((ids) => new Set([...ids, ...requests.map((r) => r.id)]));
    setSelected(undefined);
  };
  return (
    <RequestContext.Provider
      value={{
        answers,
        requests: visibleRequests,
        answer: (id, value) => setAnswers((current) => ({ ...current, [id]: value })),
        foreground: presentationOnly ? undefined : active?.id,
        highlight: setSelected,
        pending,
        submit: (id, value) => {
          if (pendingRef.current.has(id) || !requests.some((r) => r.id === id)) return;
          pendingRef.current = new Set([...pendingRef.current, id]);
          setPending(pendingRef.current);
          const recovery = recovered.find((r) => r.id === id);
          if (recovery)
            dispatch({
              type: 'answerQuestions',
              featureId: recovery.featureId,
              stepId: recovery.stepId,
              expectedAttemptId: recovery.recovery.attemptId,
              answers: { [recovery.recovery.questionId]: value },
            });
          else dispatch({ type: 'answerHumanRequest', requestId: id, answer: value });
        },
      }}
    >
      <div className={className} inert={presentationOnly || Boolean(cinemaFeatureId) || undefined}>
        {children}
      </div>
      {active &&
        !presentationOnly &&
        createPortal(
          <PromptDialog
            key={active.id}
            request={active}
            count={visibleRequests.length}
            cinema={Boolean(cinemaFeatureId)}
            context={owner ? `${owner.title}${ownerStep ? ` · ${ownerStep.name}` : ''}` : undefined}
            minimize={minimize}
            dispatch={dispatch}
          />,
          (cinemaFeatureId && document.getElementById('hq-interactions')) || document.body,
        )}
    </RequestContext.Provider>
  );
}

function PromptDialog({
  cinema = false,
  request,
  count,
  context,
  minimize,
  dispatch,
}: {
  cinema?: boolean;
  request: HumanRequest;
  count: number;
  context?: string;
  minimize: () => void;
  dispatch: Dispatch;
}) {
  const ref = useRef<HTMLElement>(null);
  useDialogAccessibility(ref, minimize);
  return (
    <div className={`human-prompt-backdrop ${cinema ? 'cinema-prompt' : ''}`}>
      <section
        className="human-prompt-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Votre réponse est attendue"
        ref={ref}
        tabIndex={-1}
      >
        <header>
          <div>
            <h2>À toi de jouer</h2>
            {context && <p className="human-prompt-context">{context}</p>}
            <p>
              {count > 1
                ? `${count} demandes en attente`
                : 'L’agent attend ta réponse pour continuer.'}
            </p>
          </div>
          <button className="button secondary small" onClick={minimize}>
            <Minimize2 size={14} /> {cinema ? 'Plus tard' : 'Réduire au chat'}
          </button>
        </header>
        <RequestCard request={request} dispatch={dispatch} popup />
      </section>
    </div>
  );
}

export function OpenRequestButton({
  requestId,
  openSession,
}: {
  requestId: string;
  openSession?: () => void;
}) {
  const queue = useContext(RequestContext);
  return (
    <button
      className="text-button"
      onClick={() => (openSession ? openSession() : queue?.highlight(requestId))}
    >
      Ouvrir la demande <ArrowUpRight size={13} />
    </button>
  );
}

export function PendingRequestLauncher() {
  const queue = useContext(RequestContext);
  if (!queue?.requests.length) return null;
  return (
    <button className="button primary" onClick={() => queue.highlight(queue.requests[0].id)}>
      <MessageSquare size={16} /> {queue.requests.length} demande
      {queue.requests.length > 1 ? 's' : ''} en attente
    </button>
  );
}

export function HumanRequests({
  requests,
  dispatch,
}: {
  requests: HumanRequest[];
  dispatch: Dispatch;
}) {
  return (
    <div className="human-requests">
      {requests.map((request) => (
        <RequestCard key={request.id} request={request} dispatch={dispatch} />
      ))}
    </div>
  );
}

function RequestCard({
  request: r,
  dispatch,
  popup = false,
}: {
  request: HumanRequest;
  dispatch: Dispatch;
  popup?: boolean;
}) {
  const shared = useContext(RequestContext);
  const [localAnswer, setLocalAnswer] = useState('');
  const answer = shared?.answers[r.id] ?? localAnswer;
  const setAnswer = (value: string) =>
    shared ? shared.answer(r.id, value) : setLocalAnswer(value);
  const foreground = !popup && shared?.foreground === r.id;
  const pending = shared?.pending.has(r.id) ?? false;
  const submit = (value: string) =>
    shared
      ? shared.submit(r.id, value)
      : dispatch({ type: 'answerHumanRequest', requestId: r.id, answer: value });
  return (
    <section className={`human-request ${r.kind}`}>
      <div className="human-request-heading">
        <span className="eyebrow">
          {r.kind !== 'question' ? <ShieldCheck size={13} /> : <MessageSquare size={13} />}{' '}
          {r.kind === 'native-permission'
            ? 'AUTORISATION COPILOT · CETTE DEMANDE'
            : r.kind === 'mcp-permission'
              ? 'AUTORISATION MCP'
              : 'VOTRE RÉPONSE EST NÉCESSAIRE'}
        </span>
        {!popup && shared && (
          <button className="text-button" onClick={() => shared.highlight(r.id)}>
            <ArrowUpRight size={14} /> Mettre en avant le prompt
          </button>
        )}
      </div>
      <h3>{r.question}</h3>
      {r.details && <pre>{r.details}</pre>}
      {foreground ? (
        <p className="field-help">Réponse ouverte dans la popin. Réduis-la pour répondre ici.</p>
      ) : (
        <fieldset className="human-response" disabled={pending}>
          {r.kind !== 'question' ? (
            <div className="human-actions">
              <button className="button secondary small" onClick={() => submit('deny')}>
                Refuser
              </button>
              <button className="button primary small" onClick={() => submit('allow')}>
                <ShieldCheck size={13} /> Autoriser cette demande
              </button>
              {r.choices?.includes('allow-workspace-read') && (
                <button
                  className="button secondary small"
                  onClick={() => submit('allow-workspace-read')}
                >
                  Autoriser les lectures dans cette solution
                </button>
              )}
              {r.choices?.includes('allow-kind') && (
                <button className="button secondary small" onClick={() => submit('allow-kind')}>
                  Autoriser ce type pour la session
                </button>
              )}
            </div>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (answer.trim()) submit(answer.trim());
              }}
            >
              <div className="human-choices">
                {r.choices?.map((choice) => (
                  <button
                    type="button"
                    key={choice}
                    className={`button small ${answer === choice ? 'primary' : 'secondary'}`}
                    onClick={() => setAnswer(choice)}
                  >
                    {choice}
                  </button>
                ))}
              </div>
              {r.allowFreeform && (
                <label className="field">
                  <span>Votre réponse</span>
                  <textarea
                    aria-label="Votre réponse"
                    rows={3}
                    maxLength={30000}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                  />
                </label>
              )}
              <button className="button primary small" disabled={!answer.trim()}>
                Transmettre la réponse <Check size={14} />
              </button>
            </form>
          )}
          {r.choices?.includes('allow-kind') && (
            <p className="field-help">
              Type : {permissionKinds[r.permissionKind ?? ''] ?? r.permissionKind}.{' '}
              {r.permissionKind === 'read' &&
                'L’accord par type couvre aussi les lectures hors de la solution. '}
              Accord valable pour cette session et ses sous-équipes, jusqu’à la fermeture du projet
              ou au changement de mode de permissions.
            </p>
          )}
          {pending && <p role="status">Réponse en cours de transmission…</p>}
        </fieldset>
      )}
    </section>
  );
}
