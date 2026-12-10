import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  LOG_LEVELS,
  LOG_LEVEL_LABELS,
  type LogLevelRule,
  type LogSource,
  type DiagnosticCommand,
  type DiagnosticResult,
} from '../src/shared/diagnostic';
import { StudioDialog } from './StudioDialog';
export function DiagnosticLevelsDialog({
  source,
  call,
  onClose,
  onApplied,
}: {
  source: LogSource;
  call: (command: DiagnosticCommand) => Promise<DiagnosticResult>;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [rules, setRules] = useState<LogLevelRule[]>(source.levelRules ?? []);
  const [sample, setSample] = useState('2026-12-10 08:15:00 [INF] Application démarrée');
  const [preview, setPreview] = useState(''),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const run = async (apply: boolean) => {
    setError('');
    setPending(true);
    setPreview('');
    try {
      const clean = rules.map((r) => ({ ...r, token: r.token.trim() }));
      if (clean.some((r) => !r.token)) throw Error('Renseigne chaque marqueur ou retire sa ligne.');
      const result = await call(
        apply
          ? { action: 'levels', sourceId: source.id, rules: clean }
          : { action: 'previewLevels', sourceId: source.id, rules: clean, sample },
      );
      if (apply) onApplied();
      else if (result.levelPreview) setPreview(LOG_LEVEL_LABELS[result.levelPreview]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  };
  return (
    <StudioDialog
      title="Reconnaître les niveaux"
      subtitle={source.name}
      onClose={() => {
        if (!pending) onClose();
      }}
      className="diagnostic-source-dialog"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(true);
        }}
      >
        <p className="diagnostic-hint">
          [INF], [WRN], [ERR], [DBG] et [FTL] sont reconnus automatiquement, même après un préfixe.
          Ajoute ici tes propres marqueurs ou remplace leur niveau. La casse et les crochets sont
          ignorés.
        </p>
        <div className="diagnostic-inputs">
          {rules.map((r, i) => (
            <div className="diagnostic-input" key={i}>
              <label>
                Marqueur {i + 1}
                <input
                  required
                  maxLength={64}
                  value={r.token}
                  placeholder="[NOTICE]"
                  disabled={pending}
                  onChange={(e) => {
                    setPreview('');
                    setRules((old) =>
                      old.map((v, n) => (n === i ? { ...v, token: e.target.value } : v)),
                    );
                  }}
                />
              </label>
              <label>
                Niveau {i + 1}
                <select
                  aria-label={'Niveau ' + (i + 1)}
                  value={r.level}
                  disabled={pending}
                  onChange={(e) => {
                    setPreview('');
                    setRules((old) =>
                      old.map((v, n) =>
                        n === i ? { ...v, level: e.target.value as LogLevelRule['level'] } : v,
                      ),
                    );
                  }}
                >
                  {LOG_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {LOG_LEVEL_LABELS[l]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="icon-button"
                disabled={pending}
                aria-label={'Retirer le marqueur ' + (i + 1)}
                onClick={() => {
                  setPreview('');
                  setRules((old) => old.filter((_, n) => n !== i));
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="button"
          disabled={pending || rules.length >= 32}
          onClick={() => setRules((old) => [...old, { token: '', level: 'info' }])}
        >
          <Plus size={16} /> Ajouter une correspondance
        </button>
        <label>
          Exemple de log
          <textarea
            rows={3}
            maxLength={8000}
            value={sample}
            onChange={(e) => {
              setSample(e.target.value);
              setPreview('');
            }}
          />
        </label>
        <div className="diagnostic-actions">
          <button
            type="button"
            className="button"
            disabled={pending || !sample.trim()}
            onClick={() => void run(false)}
          >
            Tester la reconnaissance
          </button>
          {preview && (
            <output aria-live="polite">
              Niveau détecté : <strong>{preview}</strong>
            </output>
          )}
        </div>
        <p className="diagnostic-hint">
          Appliquer recalcule les événements déjà indexés, même si les fichiers d’origine ont été
          déplacés. Les favoris sont conservés. Ces correspondances serviront aussi aux prochaines
          actualisations de cette source. Sans correspondance, la détection automatique s’applique.
        </p>
        {error && (
          <p role="alert" className="diagnostic-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" disabled={pending} onClick={onClose}>
            Annuler
          </button>
          <button className="button primary" disabled={pending}>
            {pending ? 'Traitement…' : 'Appliquer aux logs existants'}
          </button>
        </div>
      </form>
    </StudioDialog>
  );
}
