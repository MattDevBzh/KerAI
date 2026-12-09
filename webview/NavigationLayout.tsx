import { useEffect, useRef, useState } from 'react';
import {
  NAVIGATION_WIDTH,
  normalizeNavigationLayout,
  type NavigationLayoutPreference,
} from '../src/shared/navigationLayout';
import { isDemo, isHosted, send, subscribe } from './bridge';

const demoKey = 'featureStudio.demo.navigation';
function initialLayout() {
  try {
    if (isDemo)
      return normalizeNavigationLayout(JSON.parse(localStorage.getItem(demoKey) ?? 'null'));
  } catch {
    /* Defaults also work when browser storage is unavailable. */
  }
  return normalizeNavigationLayout(undefined);
}

export function useNavigationLayout() {
  const [layout, setLayout] = useState(initialLayout);
  const [error, setError] = useState('');
  const current = useRef(layout);
  const confirmed = useRef(layout);
  const request = useRef<string | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const apply = (next: NavigationLayoutPreference) => {
    current.current = next;
    setLayout(next);
  };
  useEffect(() => {
    const unsubscribe = subscribe((message) => {
      if (message.type !== 'navigationLayoutState') return;
      if (request.current && message.requestId !== request.current) return;
      if (message.requestId && message.requestId !== request.current) return;
      clearTimeout(timer.current);
      request.current = undefined;
      confirmed.current = normalizeNavigationLayout(message.layout);
      apply(confirmed.current);
      setError(message.error ? `Le menu n’a pas été mémorisé : ${message.error}` : '');
    });
    return () => {
      unsubscribe();
      clearTimeout(timer.current);
    };
  }, []);
  const save = (change: Partial<NavigationLayoutPreference>) => {
    const next = normalizeNavigationLayout({ ...current.current, ...change });
    apply(next);
    setError('');
    if (isDemo) {
      try {
        localStorage.setItem(demoKey, JSON.stringify(next));
        confirmed.current = next;
      } catch {
        setError('Le navigateur refuse de mémoriser le menu.');
      }
      return;
    }
    if (!isHosted) return;
    clearTimeout(timer.current);
    const id = crypto.randomUUID();
    request.current = id;
    send({ type: 'setNavigationLayout', layout: next, requestId: id });
    timer.current = setTimeout(() => {
      if (request.current !== id) return;
      request.current = undefined;
      apply(confirmed.current);
      setError('L’enregistrement du menu n’a pas été confirmé. Réessaie.');
    }, 15000);
  };
  return {
    layout,
    error,
    save,
    previewWidth: (width: number) =>
      apply(normalizeNavigationLayout({ ...current.current, width })),
  };
}

export function NavigationResizer({
  width,
  preview,
  save,
}: {
  width: number;
  preview: (width: number) => void;
  save: (width: number) => void;
}) {
  const drag = useRef<{ id: number; x: number; width: number; scale: number } | undefined>(
    undefined,
  );
  const [resizing, setResizing] = useState(false);
  return (
    <div
      className="navigation-resizer"
      role="separator"
      tabIndex={0}
      aria-label="Largeur du menu"
      aria-controls="navigation-panel"
      aria-orientation="vertical"
      aria-valuemin={NAVIGATION_WIDTH.min}
      aria-valuemax={NAVIGATION_WIDTH.max}
      aria-valuenow={width}
      aria-valuetext={`${width} pixels`}
      title="Glisser pour élargir · flèches gauche/droite au clavier · double-clic pour réinitialiser"
      data-resizing={resizing || undefined}
      onDoubleClick={() => save(NAVIGATION_WIDTH.default)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 30 : 10;
        const next =
          event.key === 'ArrowLeft'
            ? width - step
            : event.key === 'ArrowRight'
              ? width + step
              : event.key === 'Home'
                ? NAVIGATION_WIDTH.min
                : event.key === 'End'
                  ? NAVIGATION_WIDTH.max
                  : undefined;
        if (next === undefined) return;
        event.preventDefault();
        save(normalizeNavigationLayout({ width: next }).width);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          width,
          scale: (Number(document.documentElement.dataset.studioZoomEffective) || 100) / 100,
        };
        setResizing(true);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.id === event.pointerId)
          preview(start.width + (event.clientX - start.x) / start.scale);
      }}
      onPointerUp={(event) => {
        const start = drag.current;
        if (start?.id !== event.pointerId) return;
        drag.current = undefined;
        setResizing(false);
        event.currentTarget.releasePointerCapture(event.pointerId);
        save(
          normalizeNavigationLayout({
            width: start.width + (event.clientX - start.x) / start.scale,
          }).width,
        );
      }}
      onLostPointerCapture={() => {
        if (drag.current) preview(drag.current.width);
        drag.current = undefined;
        setResizing(false);
      }}
    />
  );
}
