import { useState } from 'react';
import { FilePlus2, FolderOpen, Plus, Trash2 } from 'lucide-react';
import type {
  DiagnosticCommand,
  DiagnosticResult,
  LogInput,
  LogMapping,
} from '../src/shared/diagnostic';
import { StudioDialog } from './StudioDialog';

export function DiagnosticSourceDialog({
  call,
  onImport,
  onClose,
  initial,
}: {
  call: (command: DiagnosticCommand) => Promise<DiagnosticResult>;
  onImport: (command: Extract<DiagnosticCommand, { action: 'import' }>) => void;
  onClose: () => void;
  initial?: Extract<DiagnosticCommand, { action: 'import' }>;
}) {
  const [name, setName] = useState(initial?.name ?? ''),
    [mode, setMode] = useState<'import' | 'linked'>(initial?.mode ?? 'import');
  const [inputs, setInputs] = useState<LogInput[]>(initial?.inputs ?? []),
    [mapping, setMapping] = useState<LogMapping>(initial?.mapping ?? {});
  const [recursive, setRecursive] = useState(initial?.recursive ?? false),
    [offset, setOffset] = useState(initial?.offsetMinutes ?? 0),
    [error, setError] = useState(''),
    [picking, setPicking] = useState(false);
  const pick = async (directory: boolean) => {
    setPicking(true);
    setError('');
    try {
      const result = await call({ action: 'pick', directory });
      const combined = [
        ...inputs,
        ...[...new Set(result.paths ?? [])]
          .filter((p) => !inputs.some((i) => i.path === p))
          .map((path) => ({ path })),
      ];
      if (combined.length > 100) {
        setError(
          'Cette sélection dépasse 100 chemins. Choisis les dossiers qui les contiennent, ou crée plusieurs sources. Aucun fichier de cette sélection n’a été ajouté.',
        );
        return;
      }
      setInputs(combined);
      if (!name && result.paths?.length)
        setName(
          result.paths.length > 1
            ? 'Logs · plusieurs jours'
            : (result.paths[0].split(/[\\/]/).at(-1) ?? 'Journaux'),
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPicking(false);
    }
  };
  return (
    <StudioDialog
      title="Ajouter des sources de logs"
      subtitle="Réunis plusieurs jours et plusieurs serveurs dans une même analyse."
      onClose={onClose}
      className="diagnostic-source-dialog"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const selected = inputs
            .map((i) => ({ path: i.path.trim(), server: i.server?.trim() }))
            .filter((i) => i.path);
          if (!selected.length) {
            setError('Ajoute au moins un fichier ou un dossier.');
            return;
          }
          onImport({
            action: 'import',
            name: name.trim(),
            mode,
            inputs: selected,
            mapping: Object.fromEntries(
              Object.entries(mapping)
                .filter(([, v]) => v?.trim())
                .map(([k, v]) => [k, v!.trim()]),
            ),
            recursive,
            offsetMinutes: offset,
          });
        }}
      >
        <label>
          Nom de l’analyse
          <input
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Production · API et workers · 3–9 décembre"
          />
        </label>
        <div className="diagnostic-mode">
          <label>
            <input
              type="radio"
              name="source-mode"
              checked={mode === 'import'}
              onChange={() => setMode('import')}
            />
            <span>
              <strong>Importer</strong>
              <small>Conserver une lecture figée des événements.</small>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="source-mode"
              checked={mode === 'linked'}
              onChange={() => setMode('linked')}
            />
            <span>
              <strong>Lier un chemin</strong>
              <small>Retrouver les fichiers et actualiser leur lecture.</small>
            </span>
          </label>
        </div>
        <div className="diagnostic-actions">
          <button
            type="button"
            className="button"
            disabled={picking}
            onClick={() => void pick(false)}
          >
            <FilePlus2 size={16} />
            Choisir des fichiers
          </button>
          <button
            type="button"
            className="button"
            disabled={picking}
            onClick={() => void pick(true)}
          >
            <FolderOpen size={16} />
            Choisir des dossiers
          </button>
          <button
            type="button"
            className="button"
            disabled={inputs.length >= 100}
            onClick={() => setInputs((old) => [...old, { path: '' }])}
          >
            <Plus size={16} />
            Saisir un chemin
          </button>
        </div>
        <div className="diagnostic-inputs">
          {inputs.map((input, index) => (
            <div className="diagnostic-input" key={index}>
              <label>
                Fichier ou dossier {index + 1}
                <input
                  required
                  value={input.path}
                  maxLength={4096}
                  placeholder="C:\Logs\API ou /var/log/application"
                  onChange={(e) =>
                    setInputs((old) =>
                      old.map((v, i) => (i === index ? { ...v, path: e.target.value } : v)),
                    )
                  }
                />
              </label>
              <label>
                Serveur {index + 1}
                <input
                  value={input.server ?? ''}
                  maxLength={200}
                  placeholder="Détecter dans les événements"
                  onChange={(e) =>
                    setInputs((old) =>
                      old.map((v, i) => (i === index ? { ...v, server: e.target.value } : v)),
                    )
                  }
                />
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label={'Retirer le chemin ' + (index + 1)}
                onClick={() => setInputs((old) => old.filter((_, i) => i !== index))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
        {!inputs.length && (
          <p className="diagnostic-hint">
            Sélectionne ensemble les fichiers de plusieurs journées. Tu peux attribuer un serveur à
            chaque chemin ; les événements qui en indiquent déjà un sont reconnus automatiquement.
          </p>
        )}
        <label className="diagnostic-check">
          <input
            type="checkbox"
            checked={recursive}
            onChange={(e) => setRecursive(e.target.checked)}
          />
          Inclure les sous-dossiers
        </label>
        <details className="diagnostic-mapping">
          <summary>Reconnaissance des champs et fuseau horaire</summary>
          <p>
            Les formats JSON, NDJSON, Serilog et texte sont reconnus automatiquement. Renseigne un
            chemin de propriété pour remplacer cette détection.
          </p>
          <div className="diagnostic-mapping-grid">
            {(
              [
                ['timestamp', 'Date'],
                ['level', 'Niveau'],
                ['message', 'Message'],
                ['server', 'Serveur'],
                ['service', 'Application / service'],
                ['category', 'Catégorie / type'],
                ['traceId', 'Identifiant de corrélation'],
              ] as const
            ).map(([field, label]) => (
              <label key={field}>
                {label}
                <input
                  maxLength={200}
                  placeholder="Automatique"
                  value={mapping[field] ?? ''}
                  onChange={(e) => setMapping((old) => ({ ...old, [field]: e.target.value }))}
                />
              </label>
            ))}
            <label>
              Dates sans fuseau : décalage UTC
              <select value={offset} onChange={(e) => setOffset(Number(e.target.value))}>
                {[
                  -720, -660, -600, -540, -480, -420, -360, -300, -240, -180, -120, -60, 0, 60, 120,
                  180, 210, 240, 270, 300, 330, 345, 360, 390, 420, 480, 525, 540, 570, 600, 630,
                  660, 720, 765, 780, 840,
                ].map((value) => (
                  <option key={value} value={value}>
                    {'UTC' +
                      (value < 0 ? '−' : '+') +
                      String(Math.floor(Math.abs(value) / 60)).padStart(2, '0') +
                      ':' +
                      String(Math.abs(value) % 60).padStart(2, '0')}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p>
            Un décalage présent dans le log reste prioritaire. Pour un changement d’heure, sépare
            les fichiers sans fuseau en deux imports avec leurs décalages respectifs.
          </p>
        </details>
        <p className="diagnostic-hint">
          Lecture UTF-8, fichiers .log, .txt, .json, .jsonl, .ndjson et gzip. Par analyse : 1 000
          fichiers, 512 Mo décompressés et 1 million d’événements. Les grands tableaux JSON doivent
          être convertis en NDJSON au-delà de 32 Mo.
        </p>
        {error && (
          <p role="alert" className="diagnostic-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Annuler
          </button>
          <button className="button primary" disabled={picking}>
            Indexer les logs
          </button>
        </div>
      </form>
    </StudioDialog>
  );
}
