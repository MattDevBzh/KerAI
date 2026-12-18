import { ChatTools, useChatRecipient } from './WorkChat';
import { chatName, isMainChat, type ChatAccess } from '../src/shared/workChat';
import { useFil, FilDisclosure } from './FilPreferences';
import { sessionView, saveSessionView } from './bridge';
import { TaskConversationHistory } from './TaskConversationHistory';
import { savedPairAttachments, savePairAttachments } from './bridge';
import type { CodeSelection } from '../src/shared/codeSelection';
import { SessionRecovery } from './SessionRecovery';
import { ImagePicker, ImageGallery, useImageDraft } from './Images';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Bot, Check, FileText, Pause, Play, Users } from 'lucide-react';
import { ConversationMarkdown } from './ConversationMarkdown';
import { NativeCitations } from './NativeCitations';
import type {
  Attempt,
  ClientMessage,
  Feature,
  FeatureStep,
  StudioState,
} from '../src/shared/types';
import { canDiscussResult, nextPairBlock, pairPlan, type PairAction } from '../src/shared/pair';
import { permissionLabels } from '../src/shared/native';
import { Avatar } from './Avatar';
import { NativeContextPanel } from './NativeContextPanel';
import { HumanRequests } from './ExecutionUI';
import { PairPreferencesUI } from './PairPreferencesUI';
import { savedPairDraft, savePairDraft, subscribe } from './bridge';
import './conversation.css';
import './work-focus.css';

const paceLabels = {
  small: 'Pas à pas',
  blocks: 'Par blocs',
  oneshot: 'En une fois après cadrage',
};
const visibleText = (text: string) =>
  text.replace(/```feature-studio-pair-(?:plan|result)[\s\S]*?(?:```|$)/g, '').trim();

/** The same persisted conversation is shown in solo and pair; only the human controls change. */
export function SessionConversation({
  feature,
  step,
  attempt,
  state,
  dispatch,
  showArtifact,
  decision,
}: {
  feature: Feature;
  step: FeatureStep;
  attempt: Attempt;
  state: StudioState;
  dispatch: (message: ClientMessage) => void;
  showArtifact: () => void;
  decision?: ReactNode;
}) {
  const fil = useFil();
  const imageDraft = useImageDraft(savedPairAttachments(attempt.id)?.images);
  const [selection, setSelection] = useState<CodeSelection | undefined>(
    savedPairAttachments(attempt.id)?.selection,
  );
  useEffect(
    () => savePairAttachments(attempt.id, { images: imageDraft.images, selection }),
    [attempt.id, imageDraft.images, selection],
  );
  const pair = attempt.pair!;
  const historic = step.attempts.at(-1)?.id !== attempt.id;
  const locked =
    historic ||
    feature.archived ||
    ['approved', 'stale'].includes(step.status) ||
    !state.workspace.trusted;
  const mode = pair.requestedMode ?? pair.mode;
  const [draft, setDraft] = useState(() => savedPairDraft(attempt.id));
  const chat = isMainChat(feature, step) && pair.origin === 'solo' && mode === 'solo';
  const helper = chat
    ? feature.steps.find((s) => s.id !== step.id && s.status === 'running')
    : undefined;
  const recipient = useChatRecipient(state.agents, step.agentId, draft);
  const [access, setAccess] = useState<ChatAccess>();
  const changed = Boolean(access && JSON.stringify(access) !== JSON.stringify(feature.workChat));
  const chatBusy = chat && Boolean(pair.busy || helper || state.workspaceOperation);
  const direct = recipient.direct && !changed && !selection && !imageDraft.images.length;
  const [preferences, setPreferences] = useState(pair.preferences);
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState('');
  const [stopPending, setStopPending] = useState<string>();
  const stopRequest = useRef<{ id: string; draft?: string } | undefined>(undefined);
  const sent = useRef<{ id: string; draft?: string } | undefined>(undefined);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const feed = useRef<HTMLDivElement>(null),
    follow = useRef(sessionView(attempt.id)?.follow ?? true);
  const requests = (state.humanRequests ?? []).filter(
    (r) => r.featureId === feature.id && (r.stepId === step.id || r.stepId === helper?.id),
  );
  const unanswered = attempt.questions.filter(
    (q) => !attempt.answers[q.id]?.trim() && !requests.some((r) => r.id === q.id),
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  useEffect(
    () =>
      subscribe((message) => {
        if (
          message.type === 'sessionQuote' &&
          message.attemptId === attempt.id &&
          message.featureId === feature.id
        ) {
          setError(message.error ?? '');
          if (message.selection) setSelection(message.selection);
          return;
        }
        if (message.type !== 'pairActionResult') return;
        if (message.requestId === stopRequest.current?.id) {
          setStopPending(undefined);
          setError(message.error ?? '');
          if (!message.error && stopRequest.current.draft === draftRef.current) {
            setDraft('');
            savePairDraft(attempt.id, '');
          }
          stopRequest.current = undefined;
          return;
        }
        if (message.requestId !== sent.current?.id) return;
        setPending(undefined);
        setError(message.error ?? '');
        if (!message.error && sent.current.draft === draftRef.current) {
          setDraft('');
          recipient.reset();
          setAccess(undefined);
          imageDraft.setImages([]);
          setSelection(undefined);
          savePairDraft(attempt.id, '');
        }
        sent.current = undefined;
      }),
    [attempt.id],
  );
  useEffect(() => {
    setPreferences(pair.preferences);
  }, [pair.preferences]);
  useEffect(() => {
    const saved = sessionView(attempt.id);
    if (feed.current && saved?.scroll !== undefined) feed.current.scrollTop = saved.scroll;
  }, [attempt.id]);
  const latestMessage = pair.messages.at(-1);
  useEffect(() => {
    if (follow.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [latestMessage?.content, pair.messages.length, attempt.nativeActivity?.length]);
  const act = (action: PairAction['action'], content?: string, messageId?: string) => {
    if (action === 'message' && chatBusy) return;
    const stopping = action === 'pause' || action === 'redirect';
    if (locked || (stopping ? stopPending : pending || imageDraft.loading)) return;
    const id = crypto.randomUUID();
    if (stopping) {
      stopRequest.current = { id, draft: action === 'redirect' ? draft : undefined };
      setStopPending(id);
    } else {
      sent.current = { id, draft: action === 'message' ? draft : content };
      setPending(id);
    }
    setError('');
    dispatch({
      type: 'pairAction',
      featureId: feature.id,
      stepId: step.id,
      attemptId: attempt.id,
      expectedVersion: pair.version,
      requestId: id,
      action,
      ...(action === 'message' && chat && recipient.agent
        ? { delegateId: recipient.agent.id, delegateOnly: direct }
        : {}),
      ...(action === 'message' && chat && changed ? { chatAccess: access } : {}),
      ...(action === 'message' && selection ? { selection } : {}),
      ...(action === 'message' && imageDraft.images.length ? { images: imageDraft.images } : {}),
      ...(content?.trim() ? { content: content.trim() } : {}),
      ...(messageId ? { messageId } : {}),
      ...(action === 'preferences' ? { preferences } : {}),
    });
  };
  const plan = pairPlan(pair),
    next = nextPairBlock(pair);
  const accepted = Boolean(plan?.acceptedAt && pair.approvedRevision === plan.revision);
  const idleDisabled = Boolean(locked || pending || pair.busy || state.workspaceOperation);
  const timeline = useMemo(
    () =>
      [
        ...pair.messages.map((message) => ({
          kind: 'message' as const,
          at: message.at,
          id: message.id,
          message,
        })),
        ...(attempt.nativeActivity ?? []).map((tool) => ({
          kind: 'tool' as const,
          at: tool.startedAt,
          id: tool.id,
          tool,
        })),
      ].sort((a, b) => a.at.localeCompare(b.at)),
    [pair.messages, attempt.nativeActivity],
  );
  const renderEntry = (entry: (typeof timeline)[number]) =>
    entry.kind === 'tool' ? (
      <details className="conversation-tool" key={entry.id}>
        <summary>
          <strong>{entry.tool.tool}</strong>
          <span>
            {entry.tool.status === 'running'
              ? 'En cours'
              : entry.tool.status === 'completed'
                ? 'Terminé'
                : entry.tool.status === 'interrupted'
                  ? 'Interrompu'
                  : 'Échec'}
            {entry.tool.exitCode !== undefined && ` · code ${entry.tool.exitCode}`}
          </span>
        </summary>
        <small>Source : Copilot · {entry.tool.directory}</small>
        <pre>{entry.tool.command ?? entry.tool.arguments}</pre>
        {entry.tool.output && <pre>{entry.tool.output}</pre>}
        {entry.tool.truncated && (
          <small>Extrait tronqué ; événements conservés dans l’archive.</small>
        )}
      </details>
    ) : (
      <article
        key={entry.id}
        className={`conversation-message ${entry.message.role} ${entry.message.delegateStepId ? 'chat-report' : entry.message.kind === 'reasoning' || entry.message.role === 'system' ? 'technical' : ''}`}
      >
        <div className="conversation-message-meta">
          <strong>
            {entry.message.delegateStepId
              ? 'Renfort de l’Atelier'
              : entry.message.role === 'user'
                ? 'Toi'
                : entry.message.role === 'system'
                  ? 'Suivi du travail'
                  : (attempt.agentName ?? pair.snapshot.agent.name)}
          </strong>
          <time dateTime={entry.at}>
            {new Date(entry.at).toLocaleTimeString('fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        </div>
        {!locked && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              const quote = `À propos du message ${entry.message.id} (${step.name}, tentative ${attempt.id}) :\n${entry.message.content
                .slice(0, 6000)
                .split('\n')
                .map((line) => `> ${line}`)
                .join('\n')}\n\n`;
              const value = `${draftRef.current}${draftRef.current ? '\n\n' : ''}${quote}`;
              setDraft(value);
              savePairDraft(attempt.id, value);
            }}
          >
            Répondre à ce passage
          </button>
        )}
        <ImageGallery images={entry.message.images} />
        {entry.message.kind === 'reasoning' ? (
          <details className="conversation-reasoning">
            <summary>Réflexion transmise par Copilot</summary>
            <div className="markdown">
              <ConversationMarkdown>{entry.message.content}</ConversationMarkdown>
            </div>
          </details>
        ) : (
          <div className="markdown">
            <ConversationMarkdown>
              {visibleText(entry.message.content) ||
                (entry.message.status === 'streaming'
                  ? 'La réponse arrive…'
                  : 'Organisation proposée ci-dessous.')}
            </ConversationMarkdown>
          </div>
        )}
        <NativeCitations citations={entry.message.citations} />
        {entry.message.status === 'interrupted' && (
          <small>Réponse interrompue · contenu conservé</small>
        )}
        {entry.message.delivery && (
          <small className="conversation-delivery">
            {
              {
                pending: 'En attente de transmission',
                sent: 'Transmission en cours',
                received: 'Reçu par Copilot',
                uncertain: 'Transmission à vérifier · message conservé',
                skipped: 'Conservé sans renvoi',
              }[entry.message.delivery]
            }
          </small>
        )}
        {!locked && entry.message.delivery === 'uncertain' && (
          <div className="conversation-next">
            <small>
              Copilot a peut-être déjà traité ce message. Relis sa réponse avant de choisir.
            </small>
            <button
              className="button secondary small"
              disabled={idleDisabled}
              onClick={() => act('retry-message', undefined, entry.message.id)}
            >
              Renvoyer explicitement
            </button>
            <button
              className="button secondary small"
              disabled={idleDisabled}
              onClick={() => act('keep-message', undefined, entry.message.id)}
            >
              Garder sans renvoyer
            </button>
          </div>
        )}
      </article>
    );
  const [query, setQuery] = useState('');
  const [historyPage, setHistoryPage] = useState(0);
  const historyPages = Math.max(1, Math.ceil(timeline.length / 100));
  const currentHistoryPage = Math.min(historyPage, historyPages - 1);
  const windowEnd = timeline.length - currentHistoryPage * 100;
  const matchingTimeline = query.trim()
    ? timeline.filter((entry) =>
        (entry.kind === 'message'
          ? entry.message.content
          : `${entry.tool.tool} ${entry.tool.command ?? ''}`
        )
          .toLocaleLowerCase('fr')
          .includes(query.trim().toLocaleLowerCase('fr')),
      )
    : timeline;
  const visibleTimeline = matchingTimeline.slice(
    Math.max(0, (query ? matchingTimeline.length : windowEnd) - 100),
    query ? matchingTimeline.length : windowEnd,
  );
  const groups: { id: string; intermediate: boolean; entries: typeof timeline }[] = [];
  for (const entry of visibleTimeline) {
    const intermediate =
      entry.kind === 'tool' ||
      entry.message.kind === 'reasoning' ||
      (entry.message.role === 'system' && !entry.message.delegateStepId);
    const previous = groups.at(-1);
    if (intermediate && previous?.intermediate) previous.entries.push(entry);
    else groups.push({ id: `${entry.kind}:${entry.id}`, intermediate, entries: [entry] });
  }
  return (
    <section className="session-conversation" aria-label="Conversation de l’étape">
      <header className="conversation-header">
        <Avatar agent={pair.snapshot.agent} small status={pair.busy ? 'running' : attempt.status} />
        <div className="conversation-identity">
          <strong>{attempt.agentName ?? pair.snapshot.agent.name}</strong>
          <span>
            {chat
              ? 'Chat de travail'
              : step.subplan
                ? `Orchestrateur · ${step.subplan.mode === 'pair' ? 'Découpage accompagné' : 'Découpage automatique'}`
                : `${mode === 'pair' ? 'Pair' : 'Solo'} · ${paceLabels[pair.preferences.pace]}`}
          </span>
          <small>
            {feature.execution &&
              `Permissions : ${permissionLabels[feature.execution.permissionMode]}`}
          </small>
        </div>
        {!locked && (
          <div className="conversation-controls">
            {chat ? null : mode === 'solo' ? (
              <button
                className="button secondary small"
                disabled={Boolean(pending)}
                onClick={() => act('pair')}
              >
                <Users size={14} /> Passer en pair
              </button>
            ) : (
              (pair.phase === 'review' ||
                (accepted && (next || pair.busy)) ||
                (!plan && pair.turn?.kind === 'solo')) && (
                <button
                  className="button secondary small"
                  disabled={Boolean(pending || requests.length)}
                  onClick={() => act('solo')}
                >
                  <Bot size={14} />{' '}
                  {pair.phase === 'review' ? 'Passer en solo' : 'Confier la suite'}
                </button>
              )
            )}
            {helper && (
              <button
                className="button secondary small"
                onClick={() => dispatch({ type: 'cancelRun', featureId: feature.id })}
              >
                <Pause size={14} /> Arrêter le renfort
              </button>
            )}
            {(pair.busy ||
              (step.subplanState && !step.subplanState.paused && pair.phase !== 'review')) && (
              <button
                className="button secondary small"
                disabled={Boolean(stopPending || pair.pauseRequested)}
                onClick={() => act('pause')}
              >
                <Pause size={14} /> Arrêter
              </button>
            )}
          </div>
        )}
      </header>
      <div className="conversation-state" role="status">
        {helper
          ? (helper.attempts.at(-1)?.agentName || helper.name) + ' travaille sur ta demande…'
          : locked
            ? historic
              ? 'Tentative antérieure · consultation'
              : step.status === 'approved'
                ? 'Étape validée · conversation conservée en lecture seule'
                : 'Conversation en lecture seule'
            : pair.pauseRequested && pair.busy
              ? 'Arrêt demandé · attends la confirmation avant de modifier les fichiers'
              : pair.requestedMode
                ? `Passage en ${pair.requestedMode} demandé · le travail actuel continue jusqu’au point de contrôle`
                : requests.length
                  ? 'Une réponse de ta part est attendue'
                  : pair.busy
                    ? pair.turn?.kind === 'work' || pair.turn?.kind === 'solo'
                      ? 'L’agent travaille'
                      : 'L’agent examine le contexte et répond'
                    : pair.phase === 'paused'
                      ? 'À toi · exécution arrêtée, travail conservé'
                      : pair.phase === 'interrupted'
                        ? 'Exécution interrompue · reprise explicite nécessaire'
                        : pair.phase === 'review' && chat
                          ? 'Prêt pour la suite'
                          : pair.phase === 'review'
                            ? 'Résultat prêt · pose tes questions, demande un ajustement ou relis le livrable'
                            : pair.phase === 'checkpoint'
                              ? 'Point de contrôle · à toi de décider de la suite'
                              : 'Convenons de l’organisation'}
      </div>
      <SessionRecovery feature={feature} step={step} attempt={attempt} dispatch={dispatch} />
      <ImageGallery images={feature.images} />
      <FilDisclosure
        name="fil-history"
        label={query ? 'Recherche active · ' + query : 'Rechercher · Historique et compétences'}
      >
        <TaskConversationHistory
          locked={locked}
          feature={feature}
          currentAttemptId={attempt.id}
          quote={(text) => {
            if (locked) return;
            const value = `${draftRef.current}${draftRef.current ? '\n\n' : ''}${text}`;
            setDraft(value);
            savePairDraft(attempt.id, value);
          }}
        />
        <p className="conversation-recipient">
          Message adressé à {attempt.agentName ?? pair.snapshot.agent.name} · {step.name}
          {historic ? ' · consultation d’une ancienne tentative' : ''}
        </p>
        <NativeContextPanel loads={attempt.nativeContextLoads ?? []} />
        <div className="conversation-navigation">
          <input
            aria-label="Rechercher dans l’échange actuel"
            type="search"
            placeholder="Rechercher un échange…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setQuery('');
              setHistoryPage(0);
              follow.current = true;
              if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
            }}
          >
            Derniers messages
          </button>
        </div>
      </FilDisclosure>
      <div
        className="conversation-feed"
        role="log"
        aria-label="Historique de la conversation"
        ref={feed}
        onScroll={() => {
          const el = feed.current;
          if (el) {
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
            saveSessionView(attempt.id, { scroll: el.scrollTop, follow: follow.current });
          }
        }}
      >
        {historyPages > 1 && (
          <nav className="work-pagination" aria-label="Pages de la conversation">
            <button
              className="button secondary small"
              disabled={currentHistoryPage + 1 >= historyPages}
              onClick={() => {
                follow.current = false;
                setHistoryPage(currentHistoryPage + 1);
              }}
            >
              Plus anciens
            </button>
            <span>
              {Math.max(0, windowEnd - 100) + 1}–{windowEnd} / {timeline.length} événements
              conservés
            </span>
            <button
              className="button secondary small"
              disabled={currentHistoryPage === 0}
              onClick={() => {
                follow.current = true;
                setHistoryPage(0);
              }}
            >
              Derniers événements
            </button>
          </nav>
        )}
        {groups.map((group, index) =>
          group.intermediate ? (
            <IntermediateMessages
              key={group.id}
              active={index === groups.length - 1}
              count={group.entries.length}
            >
              {group.entries.map(renderEntry)}
            </IntermediateMessages>
          ) : (
            group.entries.map(renderEntry)
          ),
        )}
      </div>
      {plan && (
        <section className="conversation-plan" aria-label="Organisation proposée">
          <strong>
            {accepted ? 'Organisation convenue' : 'Proposition à valider'} ·{' '}
            {paceLabels[pair.preferences.pace]}
          </strong>
          <p>{plan.summary}</p>
          <ol>
            {plan.blocks.map((block) => (
              <li key={block.id}>
                <strong>{block.title}</strong>{' '}
                {pair.results.some(
                  (r) => r.planRevision === plan.revision && r.blockId === block.id,
                )
                  ? '· Terminé'
                  : next?.id === block.id
                    ? '· Prochaine étape'
                    : ''}
                <p>{block.description}</p>
              </li>
            ))}
          </ol>
          {!locked && pair.phase === 'planning' && (
            <button
              className="button primary"
              disabled={idleDisabled || Boolean(pair.error)}
              onClick={() => act('approve-plan')}
            >
              <Check size={14} />{' '}
              {step.subplan
                ? 'Valider le découpage et lancer la sous-équipe'
                : 'Valider l’organisation et démarrer'}
            </button>
          )}
        </section>
      )}
      {!locked && (
        <div className="conversation-next">
          {!plan &&
            ['checkpoint', 'planning'].includes(pair.phase) &&
            attempt.questions.length > 0 && (
              <button
                className="button primary"
                disabled={idleDisabled || unanswered.length > 0}
                onClick={() => act('resume')}
              >
                <Play size={14} /> Poursuivre après mes réponses
              </button>
            )}
          {!step.subplan && pair.phase === 'checkpoint' && accepted && next && (
            <button
              className="button primary"
              disabled={idleDisabled || unanswered.length > 0}
              onClick={() => act('continue')}
            >
              <Play size={14} />{' '}
              {pair.preferences.pace === 'small'
                ? 'Continuer avec le prochain pas'
                : 'Continuer avec le prochain bloc'}
            </button>
          )}
          {['paused', 'interrupted'].includes(pair.phase) && (
            <button
              className="button primary"
              disabled={idleDisabled || unanswered.length > 0}
              onClick={() => act('resume')}
            >
              <Play size={14} />{' '}
              {pair.pendingMessages.length
                ? 'Reprendre avec mes consignes'
                : 'Reprendre le travail'}
            </button>
          )}
          {attempt.artifact && (
            <button className="button secondary" onClick={showArtifact}>
              <FileText size={14} /> Relire le livrable
            </button>
          )}
        </div>
      )}
      {!locked && <HumanRequests requests={requests} dispatch={dispatch} />}
      {!locked && unanswered.length > 0 && (
        <form
          className="conversation-questions"
          onSubmit={(event) => {
            event.preventDefault();
            dispatch({ type: 'answerQuestions', featureId: feature.id, stepId: step.id, answers });
          }}
        >
          <strong>Questions conservées avant l’interruption</strong>
          {unanswered.map((q) => (
            <label className="field" key={q.id}>
              <span>{q.text}</span>
              <textarea
                required
                value={answers[q.id] ?? ''}
                onChange={(event) => setAnswers({ ...answers, [q.id]: event.target.value })}
              />
            </label>
          ))}
          <button
            className="button secondary"
            disabled={unanswered.some((q) => !answers[q.id]?.trim())}
          >
            Enregistrer mes réponses
          </button>
        </form>
      )}
      {(error || pair.error) && (
        <p className="inline-error" role="alert">
          {error || pair.error}
        </p>
      )}
      {chat && decision ? (
        <details className="chat-approval">
          <summary>Validation du travail</summary>
          {decision}
        </details>
      ) : (
        decision
      )}
      {!chat && !locked && !step.subplan && (
        <details className="conversation-preferences">
          <summary>
            {paceLabels[pair.preferences.pace]} · Ajuster le rythme et les explications
          </summary>
          <PairPreferencesUI
            value={preferences}
            onChange={setPreferences}
            disabled={idleDisabled}
          />
          <p className="field-help">
            Un nouveau rythme peut demander une nouvelle organisation du travail restant. Ce qui est
            déjà fait est conservé.
          </p>
          <button
            className="button secondary"
            disabled={idleDisabled}
            onClick={() => act('preferences')}
          >
            Appliquer mes préférences
          </button>
        </details>
      )}
      {!locked &&
        (chat || mode === 'pair' || canDiscussResult(step.status, pair) ? (
          <form
            className="conversation-composer"
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.trim() || imageDraft.images.length || selection)
                act(
                  'message',
                  draft.trim() ||
                    (selection ? 'Analyse la sélection jointe.' : 'Analyse les images jointes.'),
                );
            }}
          >
            <label className="field">
              <span>Ton message à l’agent</span>
              <textarea
                rows={fil ? 2 : 3}
                maxLength={30000}
                value={draft}
                onPaste={imageDraft.onPaste}
                disabled={Boolean(pending)}
                placeholder={
                  fil
                    ? 'Écrire à ' + (attempt.agentName ?? pair.snapshot.agent.name) + '…'
                    : 'Une question sur son choix, une précision, une correction…'
                }
                onChange={(event) => {
                  setDraft(event.target.value);
                  savePairDraft(attempt.id, event.target.value);
                }}
                onKeyDown={(event) => {
                  if (
                    (event.ctrlKey || event.metaKey || (chat && !event.shiftKey)) &&
                    !event.nativeEvent.isComposing &&
                    event.key === 'Enter' &&
                    (draft.trim() || imageDraft.images.length || selection)
                  ) {
                    event.preventDefault();
                    act(
                      'message',
                      draft.trim() ||
                        (selection
                          ? 'Analyse la sélection jointe.'
                          : 'Analyse les images jointes.'),
                    );
                  }
                }}
              />
            </label>
            <ImagePicker draft={imageDraft} disabled={Boolean(pending)} />
            <button
              type="button"
              className="text-button"
              disabled={Boolean(pending)}
              onClick={() =>
                dispatch({
                  type: 'quoteEditorSelection',
                  featureId: feature.id,
                  stepId: step.id,
                  attemptId: attempt.id,
                })
              }
            >
              Joindre la sélection de code
            </button>
            {selection && (
              <aside>
                <strong>
                  {selection.path}:{selection.startLine}–{selection.endLine}
                </strong>
                <pre>{selection.text}</pre>
                <small>Extrait figé ; la version du fichier sera vérifiée à l’envoi.</small>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setSelection(undefined)}
                >
                  Retirer la sélection
                </button>
              </aside>
            )}
            {chat && feature.workChat && (
              <div className="chat-row">
                <ChatTools
                  state={state}
                  agent={pair.snapshot.agent}
                  access={access ?? feature.workChat}
                  change={setAccess}
                />
                {recipient.control}
                {changed && (
                  <small>
                    Les nouveaux accès s’appliqueront à l’envoi dans un nouveau contexte Copilot.
                  </small>
                )}
                {recipient.agent && (
                  <small>
                    {direct ? 'Intervention directe' : 'Après la réponse'} · Profil du renfort sans
                    les MCP du chat.
                  </small>
                )}
              </div>
            )}
            <div className="conversation-composer-actions">
              {pair.busy && !chat && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={Boolean(stopPending || pair.pauseRequested || !draft.trim())}
                  onClick={() => act('redirect', draft.trim())}
                >
                  Arrêter et réorienter
                </button>
              )}
              <small hidden={chat ? !chatBusy : fil && !pair.busy}>
                {chat
                  ? 'Tu peux préparer ton prochain message pendant le travail.'
                  : pair.busy
                    ? 'Le message est conservé et transmis pendant le travail si Copilot l’accepte ; son état reste visible.'
                    : 'Une question conserve le livrable. Les corrections restent à relire avant validation.'}
              </small>
              <button
                className="button primary"
                disabled={
                  Boolean(pending) ||
                  chatBusy ||
                  imageDraft.loading ||
                  (!draft.trim() && !imageDraft.images.length && !selection)
                }
              >
                <ArrowUp size={15} />{' '}
                {chat && recipient.agent
                  ? (direct ? 'Envoyer à ' : 'Envoyer puis ') + chatName(recipient.agent)
                  : 'Envoyer'}
              </button>
            </div>
          </form>
        ) : (
          <div className="conversation-readonly">
            <Bot size={18} />
            <p>
              Tu suis le travail en solo. Passe en pair pour poser une question ou demander un
              ajustement.
            </p>
            <button
              className="button secondary"
              disabled={Boolean(pending)}
              onClick={() => act('pair')}
            >
              Intervenir en pair
            </button>
          </div>
        ))}
      <footer className="conversation-footnote">
        {pair.calls} appel{pair.calls > 1 ? 's' : ''} · même conversation ·{' '}
        {attempt.changedFiles.length} fichier(s) observé(s)
        <details>
          <summary>Contexte et organisations précédentes</summary>
          <pre>{pair.snapshot.prompt}</pre>
          {pair.plans.slice(0, -1).map((p) => (
            <p key={p.revision}>
              Organisation {p.revision} : {p.summary}
            </p>
          ))}
        </details>
      </footer>
    </section>
  );
}

function IntermediateMessages({
  active,
  count,
  children,
}: {
  active: boolean;
  count: number;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="conversation-intermediate" aria-label="Messages intermédiaires">
      <button
        className="text-button intermediate-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? 'Masquer les messages intermédiaires' : 'Afficher les messages intermédiaires'}{' '}
        <span>· {count}</span>
      </button>
      {expanded && <div className="intermediate-content">{children}</div>}
    </section>
  );
}
