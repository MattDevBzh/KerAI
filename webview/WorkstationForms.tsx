import { useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import type {
  DevDiscovery,
  DevProject,
  DevProjectSettings,
  LaunchProfile,
  LocalServiceConfig,
  WorkstationConfig,
} from '../src/shared/workstation';
import { StudioDialog } from './StudioDialog';
const Button = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
  <button type="button" className="button secondary" onClick={onClick}>
    {children}
  </button>
);
export function WorkstationProjectDialog({
  project,
  config,
  busy,
  error,
  onClose,
  onSave,
  discover,
}: {
  project: DevProject;
  config: WorkstationConfig;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (settings: DevProjectSettings, services: LocalServiceConfig[]) => Promise<boolean>;
  discover: () => Promise<DevDiscovery | undefined>;
}) {
  const [settings, setSettings] = useState(structuredClone(project.settings));
  const [tags, setTags] = useState(project.settings.tags.join(', '));
  const [discovery, setDiscovery] = useState<DevDiscovery>();
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <StudioDialog
      title={`Réglages · ${project.name}`}
      subtitle="Ton éditeur, tes liens et les commandes que tu choisis de lancer."
      className="ws-dialog"
      onClose={onClose}
    >
      {error && (
        <p className="ws-alert error" role="alert">
          {error}
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const services = discovery?.suggestions.filter((s) => selected.includes(s.id)) || [];
          if (
            await onSave(
              {
                ...settings,
                tags: [
                  ...new Set(
                    tags
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean),
                  ),
                ],
              },
              services,
            )
          )
            onClose();
        }}
      >
        <div className="ws-form-grid">
          <label>
            Éditeur préféré
            <select
              value={settings.editor}
              onChange={(e) =>
                setSettings({ ...settings, editor: e.target.value as DevProjectSettings['editor'] })
              }
            >
              <option value="default">Éditeur configuré dans KerAI</option>
              <option value="code">VS Code</option>
              <option value="visualStudio">Visual Studio (Windows)</option>
            </select>
          </label>
          <label>
            Tags, séparés par des virgules
            <input
              value={tags}
              maxLength={350}
              onChange={(e) => setTags(e.target.value)}
              placeholder="client, perso, backend"
            />
          </label>
          <label className="ws-full">
            Solution ou espace de travail
            <input
              value={settings.target}
              onChange={(e) => setSettings({ ...settings, target: e.target.value })}
              list="ws-solutions"
              placeholder="Chemin relatif : MonProjet.sln ou espace.code-workspace"
            />
            <datalist id="ws-solutions">
              {discovery?.targets.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <small>
              Laisse vide pour ouvrir le dossier avec VS Code. Visual Studio demande une solution ou
              un projet.
            </small>
          </label>
          <label>
            Adresse de l’application
            <input
              type="url"
              value={settings.url}
              onChange={(e) => setSettings({ ...settings, url: e.target.value })}
              placeholder="http://localhost:3000"
            />
          </label>
          <label>
            Documentation / Swagger
            <input
              type="url"
              value={settings.swagger}
              onChange={(e) => setSettings({ ...settings, swagger: e.target.value })}
              placeholder="http://localhost:5000/swagger"
            />
          </label>
        </div>
        <section className="ws-discovery">
          <div className="ws-section-title">
            <h3>Découvrir le projet</h3>
            <Button onClick={async () => setDiscovery(await discover())}>
              <Search size={15} /> Rechercher les commandes
            </Button>
          </div>
          <p>
            Les scripts détectés sont des propositions. Coche ceux à ajouter ; tu les lanceras
            ensuite depuis Services.
          </p>
          {discovery?.notes.map((note) => (
            <p key={note} className="ws-note">
              {note}
            </p>
          ))}
          {discovery?.suggestions.map((s) => {
            const exists = config.services.some(
              (current) =>
                current.projectId === s.projectId &&
                current.executable === s.executable &&
                JSON.stringify(current.args) === JSON.stringify(s.args),
            );
            return (
              <label className="ws-check" key={s.id}>
                <input
                  type="checkbox"
                  disabled={exists}
                  checked={selected.includes(s.id) || exists}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id),
                    )
                  }
                />
                <span>
                  <strong>
                    {s.name}
                    {exists ? ' · déjà ajouté' : ''}
                  </strong>
                  <code>
                    {s.executable} {s.args.join(' ')}
                  </code>
                </span>
              </label>
            );
          })}
          {discovery && !discovery.suggestions.length && (
            <p>Aucune commande standard trouvée. Tu peux ajouter un service manuellement.</p>
          )}
        </section>
        <footer>
          <Button onClick={onClose}>Annuler</Button>
          <button className="button primary" disabled={busy}>
            Enregistrer
          </button>
        </footer>
      </form>
    </StudioDialog>
  );
}
export function WorkstationServiceDialog({
  service,
  services,
  projects,
  busy,
  error,
  onClose,
  onSave,
  onDelete,
}: {
  service?: LocalServiceConfig;
  services: LocalServiceConfig[];
  projects: DevProject[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (service: LocalServiceConfig) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<LocalServiceConfig>(
    service
      ? structuredClone(service)
      : {
          id: crypto.randomUUID(),
          projectId: projects[0]?.id || '',
          name: '',
          executable: '',
          args: [],
          directory: '',
          healthUrl: '',
          dependencies: [],
        },
  );
  const [args, setArgs] = useState(draft.args.join('\n'));
  return (
    <StudioDialog
      title={service ? `Service · ${service.name}` : 'Nouveau service'}
      subtitle="Une commande au premier plan, un dossier de travail, et les vérifications utiles."
      className="ws-dialog"
      onClose={onClose}
    >
      {error && (
        <p className="ws-alert error" role="alert">
          {error}
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onSave({ ...draft, args: args ? args.split('\n') : [] })) onClose();
        }}
      >
        <div className="ws-form-grid">
          <label>
            Nom du service
            <input
              required
              maxLength={100}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="API catalogue"
            />
          </label>
          <label>
            Projet
            <select
              required
              value={draft.projectId}
              onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Exécutable
            <input
              required
              value={draft.executable}
              onChange={(e) => setDraft({ ...draft, executable: e.target.value })}
              placeholder="npm, dotnet, node ou chemin absolu"
            />
          </label>
          <label>
            Dossier de travail
            <input
              value={draft.directory}
              onChange={(e) => setDraft({ ...draft, directory: e.target.value })}
              placeholder="Racine du projet, ou sous-dossier relatif"
            />
          </label>
          <label className="ws-full">
            Arguments, un par ligne
            <textarea
              rows={4}
              value={args}
              onChange={(e) => setArgs(e.target.value)}
              placeholder={'run\ndev'}
            />
            <small>
              Chaque ligne est un argument complet, sans guillemets supplémentaires. Les opérateurs
              de shell ne sont pas interprétés.
            </small>
          </label>
          <label>
            Port attendu
            <input
              type="number"
              min="1"
              max="65535"
              value={draft.port || ''}
              onChange={(e) =>
                setDraft({ ...draft, port: e.target.value ? Number(e.target.value) : undefined })
              }
              placeholder="3000"
            />
          </label>
          <label>
            Sonde de disponibilité
            <input
              type="url"
              value={draft.healthUrl}
              onChange={(e) => setDraft({ ...draft, healthUrl: e.target.value })}
              placeholder="http://localhost:3000/health"
            />
            <small>Une réponse HTTP 2xx autorise le lancement des services dépendants.</small>
          </label>
        </div>
        <fieldset>
          <legend>Dépendances à démarrer avant ce service</legend>
          {services.filter((s) => s.id !== draft.id).length ? (
            services
              .filter((s) => s.id !== draft.id)
              .map((s) => (
                <label className="ws-check" key={s.id}>
                  <input
                    type="checkbox"
                    checked={draft.dependencies.includes(s.id)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        dependencies: e.target.checked
                          ? [...draft.dependencies, s.id]
                          : draft.dependencies.filter((id) => id !== s.id),
                      })
                    }
                  />
                  {s.name}
                </label>
              ))
          ) : (
            <p>Aucun autre service configuré.</p>
          )}
        </fieldset>
        <footer>
          {service && (
            <Button
              onClick={async () => {
                if (await onDelete(service.id)) onClose();
              }}
            >
              <Trash2 size={15} /> Supprimer
            </Button>
          )}
          <span />
          <Button onClick={onClose}>Annuler</Button>
          <button className="button primary" disabled={busy || !projects.length}>
            Enregistrer
          </button>
        </footer>
      </form>
    </StudioDialog>
  );
}
export function WorkstationProfilesDialog({
  config,
  projects,
  busy,
  error,
  onClose,
  onSave,
}: {
  config: WorkstationConfig;
  projects: DevProject[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (profiles: LaunchProfile[]) => Promise<boolean>;
}) {
  const [profiles, setProfiles] = useState(structuredClone(config.profiles));
  return (
    <StudioDialog
      title="Profils de lancement"
      subtitle="Compose un environnement avec les services de plusieurs projets. Leurs dépendances sont incluses."
      className="ws-dialog"
      onClose={onClose}
    >
      {error && (
        <p className="ws-alert error" role="alert">
          {error}
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onSave(profiles)) onClose();
        }}
      >
        {profiles.map((p, index) => (
          <fieldset key={p.id}>
            <div className="ws-profile-edit">
              <label>
                Nom du profil
                <input
                  required
                  maxLength={100}
                  value={p.name}
                  onChange={(e) =>
                    setProfiles(
                      profiles.map((v, i) => (i === index ? { ...v, name: e.target.value } : v)),
                    )
                  }
                />
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label={`Supprimer le profil ${p.name}`}
                onClick={() => setProfiles(profiles.filter((v) => v.id !== p.id))}
              >
                <Trash2 size={17} />
              </button>
            </div>
            {config.services.map((s) => (
              <label className="ws-check" key={s.id}>
                <input
                  type="checkbox"
                  checked={p.serviceIds.includes(s.id)}
                  onChange={(e) =>
                    setProfiles(
                      profiles.map((v) =>
                        v.id === p.id
                          ? {
                              ...v,
                              serviceIds: e.target.checked
                                ? [...v.serviceIds, s.id]
                                : v.serviceIds.filter((id) => id !== s.id),
                            }
                          : v,
                      ),
                    )
                  }
                />
                {s.name}
                <small>{projects.find((project) => project.id === s.projectId)?.name}</small>
              </label>
            ))}
            {!p.serviceIds.length && <p>Sélectionne au moins un service.</p>}
          </fieldset>
        ))}
        <Button
          onClick={() =>
            setProfiles([...profiles, { id: crypto.randomUUID(), name: '', serviceIds: [] }])
          }
        >
          <Plus size={15} /> Ajouter un profil
        </Button>
        <footer>
          <Button onClick={onClose}>Annuler</Button>
          <button
            className="button primary"
            disabled={busy || profiles.some((p) => !p.serviceIds.length)}
          >
            Enregistrer
          </button>
        </footer>
      </form>
    </StudioDialog>
  );
}
