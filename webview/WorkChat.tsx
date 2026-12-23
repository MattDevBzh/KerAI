import { useState, useEffect, useRef } from 'react';
import {
  ArrowUp,
  ChevronDown,
  Folder,
  Plug,
  AtSign,
  MessageCircle,
  X,
  BookOpen,
} from 'lucide-react';
import type { StudioState, ClientMessage, AgentProfile } from '../src/shared/types';
import { chatName, chatReadOnly, suggestDelegate, type ChatAccess } from '../src/shared/workChat';
import { orderedAgents } from '../src/shared/team';
import { ModelSelect } from './SessionPrimitives';
import { StudioDialog } from './StudioDialog';
import { Avatar } from './Avatar';
import { hasActiveRun } from './GitWorkspaceUI';
import { McpPicker } from './ExecutionUI';
import { subscribe, isHosted } from './bridge';
import { ImagePicker, useImageDraft } from './Images';
import './work-chat.css';

export function useChatRecipient(
  agents: AgentProfile[],
  primary: string,
  content: string,
  first = false,
) {
  const [picked, setPicked] = useState<string>();
  const [when, setWhen] = useState<'now' | 'after'>();
  const automatic = suggestDelegate(content, agents, primary);
  const candidates = agents.filter((a) => a.id !== primary);
  const agent = candidates.find((a) => a.id === (picked ?? automatic?.agentId));
  const direct = Boolean(
    agent && !first && (when ? when === 'now' : picked ? true : automatic?.direct),
  );
  const reset = () => {
    setPicked(undefined);
    setWhen(undefined);
  };
  const control = candidates.length > 0 && (
    <div className="chat-recipient">
      <label className={agent ? 'chosen' : ''}>
        <AtSign size={14} />
        <select
          aria-label="Déléguer à un agent"
          value={agent?.id ?? ''}
          onChange={(event) => {
            setPicked(event.target.value);
            setWhen(undefined);
          }}
        >
          <option value=""> {agent ? 'Aucun renfort' : 'Déléguer'}</option>
          {candidates.map((a) => (
            <option key={a.id} value={a.id}>
              {a.id === agent?.id ? chatName(a) : chatName(a) + (a.nickname ? ' · ' + a.name : '')}
            </option>
          ))}
        </select>
      </label>
      {agent &&
        (first ? (
          <small>Après la réponse</small>
        ) : (
          <select
            aria-label="Moment de la délégation"
            value={direct ? 'now' : 'after'}
            onChange={(e) => setWhen(e.target.value === 'now' ? 'now' : 'after')}
          >
            <option value="now">Maintenant</option>
            <option value="after">Après la réponse</option>
          </select>
        ))}
      {agent && (
        <button
          type="button"
          className="icon-button"
          aria-label="Retirer le renfort"
          onClick={() => setPicked('')}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
  return {
    agent,
    direct,
    reset,
    control,
    label: agent ? (direct ? 'Envoyer à ' : 'Envoyer puis ') + chatName(agent) : 'Envoyer',
  };
}

export function ChatTools({
  state,
  agent,
  access,
  change,
}: {
  state: StudioState;
  agent: AgentProfile;
  access: ChatAccess;
  change: (value: ChatAccess) => void;
}) {
  const [query, setQuery] = useState('');
  const ids = access.skillIds;
  const filtered = state.skills.filter((s) =>
    [s.name, s.id, s.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <details className="chat-tools">
      <summary>
        <Plug size={14} /> MCP {access.mcpServerIds.length} <span>·</span> <BookOpen size={14} />{' '}
        Skills {ids.length} <ChevronDown size={13} />
      </summary>
      {chatReadOnly(agent) ? (
        <p>Profil en lecture seule. Les connexions MCP sont désactivées.</p>
      ) : (
        <McpPicker
          label="Connexions MCP du chat"
          state={state}
          selected={access.mcpServerIds}
          onChange={(mcpServerIds) => change({ ...access, mcpServerIds })}
        />
      )}
      <fieldset>
        <legend>Skills du chat</legend>
        <input
          type="search"
          aria-label="Rechercher une skill"
          value={query}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher une skill…"
        />
        <div className="chat-skill-list">
          {filtered.map((s) => (
            <label key={s.id} title={s.description}>
              <input
                type="checkbox"
                checked={ids.includes(s.id)}
                onChange={(e) =>
                  change({
                    ...access,
                    skillIds: e.target.checked ? [...ids, s.id] : ids.filter((i) => i !== s.id),
                  })
                }
              />
              {s.name}
            </label>
          ))}
          {!filtered.length && <span>Aucune compétence trouvée</span>}
        </div>
      </fieldset>
    </details>
  );
}

export function NewChat({
  state,
  dispatch,
  close,
}: {
  state: StudioState;
  dispatch: (msg: ClientMessage) => void;
  close: () => void;
}) {
  const agents = orderedAgents(state.agents, state.favoriteAgentIds);
  const [agentId, selectAgent] = useState('');
  const agent =
    agents.find((a) => a.id === agentId) ?? agents.find((a) => a.id === 'fs-dev') ?? agents[0];
  const [model, setModel] = useState('');
  const [custom, setCustom] = useState<ChatAccess>();
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState(false);
  const creating = useRef('');
  const [switching, setSwitching] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const images = useImageDraft();
  const recipient = useChatRecipient(agents, agent?.id ?? '', prompt, true);
  const project = state.projectCatalog?.activeProjectId;
  const access = custom ?? {
    skillIds: agent?.emptyContextByDefault
      ? []
      : (agent?.skills.filter((id) => state.skills.some((s) => s.id === id)) ?? []),
    mcpServerIds: [],
  };
  const busy = Boolean(state.workspaceOperation || hasActiveRun(state));
  const reset = () => {
    setModel('');
    setCustom(undefined);
    recipient.reset();
  };
  useEffect(() => {
    setSwitching('');
    input.current?.focus();
    reset();
    selectAgent('');
  }, [project]);
  useEffect(
    () =>
      subscribe((m) => {
        if (m.type === 'error' && switching) {
          setError(m.message);
          setSwitching('');
          return;
        }
        if (
          !creating.current ||
          m.type !== 'featureCreateResult' ||
          m.requestId !== creating.current
        )
          return;
        creating.current = '';
        if (m.error) {
          setError(m.error);
          setPending(false);
        } else close();
      }),
    [switching, close],
  );
  const blocked =
    !!switching ||
    busy ||
    !state.workspace.trusted ||
    !agent ||
    !prompt.trim() ||
    images.loading ||
    !!pending;
  const send = () => {
    if (blocked || creating.current) return;
    if (!isHosted) {
      setError('Le chat de travail requiert KerAI Desktop ou son extension.');
      return;
    }
    const requestId = crypto.randomUUID();
    creating.current = requestId;
    setPending(true);
    setError('');
    dispatch({
      type: 'createFeature',
      requestId,
      agentId: agent.id,
      model: model || undefined,
      projectIds: project ? [project] : undefined,
      permissionMode: 'manual',
      workChat: access,
      images: images.images,
      isolated: false,
      title: prompt.trim().split('\n')[0].slice(0, 86),
      description: prompt.trim(),
      start: { pair: false, progression: 'guided', delegateId: recipient.agent?.id },
    });
  };
  return (
    <StudioDialog
      title="Nouveau chat"
      className="chat-start"
      onClose={() => {
        if (!pending) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <fieldset disabled={!!pending} className="chat-entry">
          <textarea
            ref={input}
            rows={4}
            maxLength={30000}
            aria-label="Message du nouveau chat"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={images.onPaste}
            placeholder="Pose une question, indique un ticket ou décris la modification…"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <ImagePicker draft={images} disabled={Boolean(pending)} />
          <div className="chat-row">
            {agent && <ChatTools state={state} agent={agent} access={access} change={setCustom} />}
            {recipient.control}
            <button type="submit" className="button primary" disabled={blocked}>
              <ArrowUp size={16} /> {pending ? 'Création…' : recipient.label}
            </button>
          </div>
        </fieldset>
        <div className="chat-choices">
          <label title={state.workspace.path}>
            <Folder size={16} />
            <select
              aria-label="Projet du chat"
              disabled={!project || busy || pending || !!switching}
              value={switching || project || ''}
              onChange={(e) => {
                setSwitching(e.target.value);
                setError('');
                dispatch({ type: 'activateProject', projectId: e.target.value });
              }}
            >
              {project ? (
                state.projectCatalog?.projects
                  .filter((p) => !p.hidden || p.id === project)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))
              ) : (
                <option value="">{state.workspace.name || 'Projet actif'}</option>
              )}
            </select>
          </label>
          <label>
            {agent && <Avatar agent={agent} small />}
            <select
              aria-label="Agent principal"
              disabled={!!pending}
              value={agent?.id ?? ''}
              onChange={(e) => {
                selectAgent(e.target.value);
                reset();
              }}
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {chatName(a)}
                  {a.nickname ? ' · ' + a.name : ''}
                </option>
              ))}
            </select>
          </label>
          <ModelSelect
            state={state}
            value={model}
            label="Modèle du chat"
            emptyLabel={agent?.model || state.settings.defaultModel || 'Modèle automatique'}
            onChange={setModel}
          />
        </div>
        <div className="chat-help">
          <MessageCircle size={14} />
          <span>
            {recipient.agent
              ? chatName(recipient.agent) +
                ' interviendra ensuite avec son profil et ses propres skills, sans reprendre les MCP du chat.'
              : 'Un seul agent dans le dossier courant. Utilise @ pour inviter un renfort.'}
          </span>
        </div>
        {!state.workspace.trusted && (
          <button
            type="button"
            className="button secondary"
            onClick={() => dispatch({ type: 'manageWorkspaceTrust' })}
          >
            Gérer l’approbation du projet
          </button>
        )}
        {switching && <p role="status">Ouverture du projet…</p>}
        {busy && <p role="status">Une opération est en cours. Tu peux déjà préparer ta demande.</p>}
        {!agent && <p role="alert">Aucun agent disponible. Ajoute un profil dans l’Atelier.</p>}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </StudioDialog>
  );
}
