import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { AlignLeft, PanelsTopLeft } from 'lucide-react';
import { isDesktop } from './environment';

// Visual preferences only. Never copy project paths, drafts or session data into localStorage.
function useLocalSwitch(key: string, fallback: boolean) {
  const [value, setValue] = useState(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? fallback : stored === 'true';
    } catch {
      return fallback;
    }
  });
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === key)
        setValue(event.newValue === null ? fallback : event.newValue === 'true');
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [key, fallback]);
  function choose(next: boolean) {
    setValue(next);
    try {
      localStorage.setItem(key, String(next));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }
  return { value, choose, temporary };
}

const Interface = createContext<ReturnType<typeof useLocalSwitch> | null>(null);
export const useFil = () => useContext(Interface)?.value ?? false;
export const usePinnedPath = () => useLocalSwitch('kerai.fil.path', false);

export function InterfaceProvider({ children }: { children: ReactNode }) {
  const preference = useLocalSwitch('kerai.fil', isDesktop);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.interface = preference.value ? 'fil' : 'classic';
    return () => {
      delete root.dataset.interface;
    };
  }, [preference.value]);
  return <Interface.Provider value={preference}>{children}</Interface.Provider>;
}

export function InterfacePicker() {
  const preference = useContext(Interface)!;
  return (
    <section className="settings-card" aria-labelledby="interface-title">
      <h2 id="interface-title">Interface</h2>
      <div className="interface-options" role="group" aria-labelledby="interface-title">
        <button
          type="button"
          className="button secondary"
          aria-pressed={preference.value}
          onClick={() => preference.choose(true)}
        >
          <AlignLeft size={16} />
          Fil
        </button>
        <button
          type="button"
          className="button secondary"
          aria-pressed={!preference.value}
          onClick={() => preference.choose(false)}
        >
          <PanelsTopLeft size={16} />
          Classique
        </button>
      </div>
      <p className="muted">
        {preference.value
          ? 'Accès direct aux projets et aux sessions. Ouvre Équipe dans une session pour suivre le parcours.'
          : 'Navigation par groupes et vue détaillée de la session.'}
      </p>
      {preference.temporary && (
        <p role="status">Le stockage local est indisponible. Ce choix vaut pour cet onglet.</p>
      )}
    </section>
  );
}

/** Keep the same mounted controls, requests and drafts in both layouts. */
export function FilDisclosure({
  children,
  label,
  name,
}: {
  children: ReactNode;
  label: ReactNode;
  name: string;
}) {
  const fil = useFil();
  return fil ? (
    <details className={name}>
      <summary>{label}</summary>
      {children}
    </details>
  ) : (
    <>{children}</>
  );
}
