import {
  Component,
  createElement,
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from 'react';

function ScreenFailure() {
  return (
    <div className="empty-state" role="alert">
      <p>Cet écran n’a pas pu être chargé. Vos données enregistrées sont conservées.</p>
      <button onClick={() => location.reload()}>Recharger le cockpit</button>
    </div>
  );
}

class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <ScreenFailure /> : this.props.children;
  }
}

/** Load on first visit. A local update shows the screen as soon as the import
 * resolves, without waiting for a Suspense retry or another host publication. */
export function deferred<T extends ComponentType<any>>(load: () => Promise<T>) {
  let loaded: T | undefined;
  let pending: Promise<T> | undefined;
  return function DeferredScreen(props: ComponentProps<T>) {
    const [Screen, setScreen] = useState<T | null | undefined>(() => loaded);
    useEffect(() => {
      if (Screen !== undefined) return;
      let active = true;
      pending ??= load().then((component) => {
        loaded = component;
        return component;
      });
      void pending.then(
        (component) => {
          if (active) setScreen(() => component);
        },
        () => {
          if (active) setScreen(null);
        },
      );
      return () => {
        active = false;
      };
    }, [Screen]);
    if (Screen === null) return <ScreenFailure />;
    if (!Screen)
      return (
        <p className="muted" role="status">
          Chargement de l’écran…
        </p>
      );
    return <ScreenBoundary>{createElement(Screen, props)}</ScreenBoundary>;
  };
}
