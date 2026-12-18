import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, House, Pin, PinOff, Settings2, Users, X } from 'lucide-react';
import type { Feature, FeatureStep, StudioState } from '../src/shared/types';
import { subplanProgressLabel } from '../src/shared/subplans';
import { Avatar } from './Avatar';
import { usePinnedPath } from './FilPreferences';
import { statuses } from './SessionPrimitives';
import { StudioDialog } from './StudioDialog';

export function FilPortraits({
  state,
  steps,
}: {
  state: StudioState;
  steps: { agentId: string; status?: FeatureStep['status'] }[];
}) {
  return (
    <span className="fil-portraits" aria-hidden="true">
      {!steps.length && <Users size={16} />}
      {steps.slice(0, 4).map((s, i) => (
        <Avatar
          key={i}
          agent={state.agents.find((a) => a.id === s.agentId)}
          status={s.status}
          small
        />
      ))}
    </span>
  );
}

/** Wide views keep the thread interactive. Small views use the same accessible dialog as the editors. */
export function FilTeam({
  feature,
  state,
  step,
  select,
  blocked,
  editDisabled,
  edit,
  hq,
}: {
  feature: Feature;
  state: StudioState;
  step?: FeatureStep;
  select: (id: string) => void;
  blocked: boolean;
  editDisabled: boolean;
  edit: () => void;
  hq: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  const pin = usePinnedPath();
  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    setMount(document.getElementById('fil-session-actions'));
    const main = document.querySelector('.main-shell');
    if (!main) return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 1020));
    observer.observe(main);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!open || narrow) return;
    dismiss.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector('[aria-modal=true]')
      )
        close();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open, narrow]);
  const steps = feature.steps;
  const index = step ? steps.indexOf(step) : -1;
  const pick = (id: string) => {
    if (narrow) close();
    select(id);
  };
  const action = (
    <button
      ref={trigger}
      className="fil-team-trigger"
      aria-expanded={open}
      aria-label="Équipe de la session"
      onClick={() => setOpen(!open)}
    >
      <FilPortraits steps={steps} state={state} />
      Équipe{' '}
      {index >= 0 && (
        <span>
          {index + 1}/{steps.length}
        </span>
      )}
    </button>
  );
  const panel = (
    <>
      <div className="fil-team-heading">
        <strong>{feature.workflowName}</strong>
        <button
          className="text-button"
          disabled={editDisabled}
          onClick={() => {
            close();
            edit();
          }}
        >
          <Settings2 size={14} />
          {feature.workChat
            ? 'Passer en équipe'
            : steps.length
              ? 'Modifier la suite'
              : 'Composer mon équipe'}
        </button>
      </div>
      {feature.workChat && (
        <p className="chat-keep">
          Enregistre une équipe pour continuer en session. Le fil, les fichiers et les interventions
          restent disponibles.
        </p>
      )}
      <nav aria-label="Parcours de l’équipe" className="fil-steps">
        {steps.map((s, i) => {
          const agent = state.agents.find((a) => a.id === s.agentId);
          return (
            <button
              key={s.id}
              disabled={blocked}
              aria-current={s.id === step?.id ? 'step' : undefined}
              onClick={() => pick(s.id)}
            >
              <Avatar agent={agent} status={s.status} small />
              <span>
                <strong>
                  {i + 1}. {s.name}
                </strong>
                <span>
                  {s.subplan ? 'Sous-équipe' : agent?.nickname || agent?.name || s.agentId}
                </span>
                <small className={statuses[s.status].tone}>
                  {s.awaitsCorrection
                    ? 'Reprise par correctif'
                    : subplanProgressLabel(s) || statuses[s.status].label}
                  {s.optional && ' · Facultative'}
                </small>
              </span>
              <ChevronRight size={14} />
            </button>
          );
        })}
      </nav>
      {steps.length > 0 && (
        <>
          <button
            className="text-button"
            aria-pressed={pin.value}
            onClick={() => pin.choose(!pin.value)}
          >
            {pin.value ? <PinOff size={15} /> : <Pin size={15} />}
            {pin.value ? 'Détacher le parcours' : 'Épingler le parcours'}
          </button>
          {pin.temporary && <span role="status">Choix temporaire pour cet onglet</span>}
          <button
            className="button secondary"
            disabled={blocked}
            onClick={() => {
              close();
              hq();
            }}
          >
            <House size={16} />
            Ouvrir le QG
          </button>
        </>
      )}
    </>
  );
  return (
    <>
      {mount ? createPortal(action, mount) : action}
      {open &&
        (narrow ? (
          <StudioDialog className="fil-team-modal" title="Équipe" onClose={close}>
            {panel}
          </StudioDialog>
        ) : (
          <aside className="fil-drawer" aria-label="Équipe de la session">
            <header>
              <h2>Équipe · {steps.length}</h2>
              <button
                className="icon-button"
                aria-label="Fermer l’équipe"
                ref={dismiss}
                onClick={close}
              >
                <X size={16} />
              </button>
            </header>
            {panel}
          </aside>
        ))}
      {steps.length > 0 && pin.value && (
        <nav aria-label="Parcours épinglé" className="fil-pinned">
          {steps.map((s, i) => (
            <button
              key={s.id}
              disabled={blocked}
              title={s.name + ' · ' + statuses[s.status].label}
              aria-current={s.id === step?.id ? 'step' : undefined}
              onClick={() => pick(s.id)}
            >
              <Avatar
                agent={state.agents.find((a) => a.id === s.agentId)}
                small
                status={s.status}
              />
              {i + 1}. {s.name}
            </button>
          ))}
          <button onClick={() => pin.choose(false)} aria-label="Détacher le parcours">
            <PinOff size={14} />
          </button>
        </nav>
      )}
    </>
  );
}
