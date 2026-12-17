import { useEffect, useRef, useState } from 'react';
import { sameTarget, type MissionTarget } from '../src/shared/operationTarget';
import type { ClientMessage } from '../src/shared/types';
import { subscribe } from './bridge';

export interface MissionDraft {
  requestId: string;
  target?: MissionTarget;
}
export interface MissionChannel {
  target?: MissionTarget;
  blocked?: string;
  dispatch: (message: ClientMessage) => void;
  open: (id: string, review: boolean) => void;
}
export function newMission(source?: MissionChannel): MissionDraft {
  return { requestId: crypto.randomUUID(), target: source?.target };
}

/** Freeze the destination before any asynchronous source read. Only a matching receipt closes the form. */
export function useMission(source?: MissionChannel, initial?: MissionDraft) {
  const [draft, setDraft] = useState(() => initial ?? newMission(source));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(source);
  current.current = source;
  const receipt = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => receipt.current?.(), []);
  const matches = (target?: MissionTarget) =>
    sameTarget(target ?? {}, current.current?.target ?? {});
  const begin = () => {
    receipt.current?.();
    const next = newMission(source);
    setDraft(next);
    setPending(false);
    setError('');
    return next;
  };
  const submit = (title: string, description: string, close: () => void, url?: string) => {
    if (!source || receipt.current) return;
    if (!matches(draft.target))
      return setError(
        'Le projet ou la révision a changé. Reviens à la cible d’origine ou prépare une nouvelle demande.',
      );
    if (source.blocked) return setError(source.blocked);
    const { requestId, target } = draft;
    if (!target?.projectId)
      return setError('Sélectionne le projet cible et prépare à nouveau la demande.');
    setError('');
    setPending(true);
    const stop = subscribe((message) => {
      if (message.type !== 'featureCreateResult' || message.requestId !== requestId) return;
      receipt.current?.();
      setPending(false);
      if (message.error || !message.featureId)
        return setError(message.error || 'Création non confirmée. Réessaie.');
      if (!matches(target))
        return setError('Session créée dans le projet d’origine. Retrouve-la dans les sessions.');
      close();
      current.current?.open(message.featureId, Boolean(url));
    });
    const timer = setTimeout(() => {
      receipt.current?.();
      setPending(false);
      setError('Confirmation non reçue. Réessaie avec la même demande.');
    }, 60000);
    receipt.current = () => {
      clearTimeout(timer);
      stop();
      receipt.current = undefined;
    };
    source.dispatch({
      type: 'createFeature',
      requestId,
      title,
      description,
      missionTarget: target,
      projectIds: [target.projectId],
      ...(url ? { reviewTarget: { kind: 'pull-request', url } } : {}),
    });
  };
  return { draft, begin, matches, submit, pending, error };
}
