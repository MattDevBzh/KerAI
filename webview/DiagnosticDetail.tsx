import { useState } from 'react';
import { Bookmark, Copy, Search } from 'lucide-react';
import type { DiagnosticResult, LogEvent } from '../src/shared/diagnostic';
import { LOG_LEVEL_LABELS } from '../src/shared/diagnostic';
import { StudioDialog } from './StudioDialog';
export const diagnosticDate = (time?: number) =>
  time === undefined
    ? 'Date non reconnue'
    : new Date(time).toLocaleString('fr-FR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        fractionalSecondDigits: 3,
      });
export const diagnosticLine = (event: LogEvent) =>
  event.line < 0
    ? 'objet ' + Math.abs(event.line)
    : 'ligne ' + event.line + (event.endLine > event.line ? '–' + event.endLine : '');
export function DiagnosticDetail({
  detail,
  close,
  bookmark,
  correlate,
  analyze,
}: {
  detail: NonNullable<DiagnosticResult['detail']>;
  close: () => void;
  bookmark: () => void;
  correlate: (id: string) => void;
  analyze: () => void;
}) {
  const [tab, setTab] = useState<'event' | 'fields' | 'context'>('event'),
    [copied, setCopied] = useState('');
  const e = detail.event;
  return (
    <StudioDialog
      title="Détail de l’événement"
      subtitle={diagnosticDate(e.timestamp) + ' · ' + (e.server || 'Serveur non renseigné')}
      onClose={close}
      className="diagnostic-detail"
    >
      <div className="diagnostic-actions">
        <span className={'log-level log-level-' + e.level}>{LOG_LEVEL_LABELS[e.level]}</span>
        <button className="button" aria-pressed={e.bookmarked} onClick={bookmark}>
          <Bookmark size={15} />
          {e.bookmarked ? 'Retirer le favori' : 'Marquer ce log'}
        </button>
        {e.traceId && (
          <button className="button" onClick={() => correlate(e.traceId)}>
            <Search size={15} />
            Suivre la corrélation
          </button>
        )}
        <button
          className="button"
          onClick={() => {
            void navigator.clipboard.writeText(e.raw).then(
              () => setCopied('Copié.'),
              () => setCopied('Copie indisponible : sélectionne le texte.'),
            );
          }}
        >
          <Copy size={15} />
          Copier le log brut
        </button>
        <button className="button primary" onClick={analyze}>
          Préparer une analyse
        </button>
      </div>
      {copied && <p role="status">{copied}</p>}
      <dl className="diagnostic-properties">
        <div>
          <dt>Source</dt>
          <dd>
            {e.file} · {diagnosticLine(e)}
          </dd>
        </div>
        <div>
          <dt>Date d’origine</dt>
          <dd>
            {e.originalTime || 'Absente'}
            {e.timestamp !== undefined && (
              <small>UTC : {new Date(e.timestamp).toISOString()}</small>
            )}
          </dd>
        </div>
        <div>
          <dt>Application</dt>
          <dd>{e.service || 'Non renseignée'}</dd>
        </div>
        <div>
          <dt>Catégorie</dt>
          <dd>{e.category || 'Non renseignée'}</dd>
        </div>
        <div>
          <dt>Corrélation</dt>
          <dd>{e.traceId || 'Non renseignée'}</dd>
        </div>
      </dl>
      <div className="diagnostic-tabs" role="tablist" aria-label="Contenu du log">
        {(
          [
            ['event', 'Événement'],
            ['fields', 'Champs structurés'],
            ['context', 'Contexte du fichier'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'event' && (
          <>
            <h3>Message</h3>
            <pre className="diagnostic-code">{e.message}</pre>
            <details>
              <summary>Log brut conservé</summary>
              <pre className="diagnostic-code">{e.raw}</pre>
            </details>
          </>
        )}
        {tab === 'fields' && (
          <>
            <p className="diagnostic-hint">
              Les filtres portent sur les 100 premiers champs, avec 2 000 caractères par valeur
              texte et six niveaux de profondeur. Le log brut conserve le contenu complet de
              l’événement.
            </p>
            <dl className="diagnostic-fields">
              {Object.entries(e.fields).length ? (
                Object.entries(e.fields).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{String(value)}</dd>
                  </div>
                ))
              ) : (
                <p>Aucun champ structuré détecté dans ce log texte.</p>
              )}
            </dl>
          </>
        )}
        {tab === 'context' && (
          <>
            <p className="diagnostic-hint">
              Événements voisins du même fichier, indépendamment des filtres de recherche.
            </p>
            <div className="diagnostic-context">
              {detail.context.map((item) => (
                <article key={item.id} className={item.id === e.id ? 'selected' : ''}>
                  <small>
                    {diagnosticLine(item)} · {diagnosticDate(item.timestamp)} ·{' '}
                    {LOG_LEVEL_LABELS[item.level]}
                  </small>
                  <pre>{item.raw}</pre>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </StudioDialog>
  );
}
