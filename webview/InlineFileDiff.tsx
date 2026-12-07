import { useEffect, useState } from 'react';
import type { ClientMessage } from '../src/shared/types';
import { subscribe } from './bridge';
export function InlineFileDiff({
  featureId,
  path,
  dispatch,
}: {
  featureId: string;
  path: string;
  dispatch: (message: ClientMessage) => void;
}) {
  const [requestId, setRequestId] = useState('');
  const [result, setResult] = useState<{ before?: string; after?: string; error?: string }>();
  const [pending, setPending] = useState(false);
  useEffect(
    () =>
      subscribe((message) => {
        if (message.type === 'inlineDiffResult' && message.requestId === requestId) {
          setResult(message);
          setPending(false);
        }
      }),
    [requestId],
  );
  function read() {
    const id = crypto.randomUUID();
    setRequestId(id);
    setPending(true);
    setResult(undefined);
    dispatch({ type: 'readInlineDiff', requestId: id, featureId, path });
  }
  return (
    <section className="inline-file-diff">
      <button className="text-button" disabled={pending} onClick={read}>
        {pending ? 'Lecture du diff…' : result ? 'Actualiser le diff' : 'Lire le diff ici'}
      </button>
      {result?.error && <p role="alert">{result.error}</p>}
      {result && !result.error && (
        <>
          <p className="field-help">
            HEAD ↔ fichiers actuels à l’instant de lecture. Les modifications d’autres
            interventions peuvent être présentes.
          </p>
          {result.before === result.after ? (
            <p>Aucune différence avec HEAD.</p>
          ) : (
            <div className="report-diff">
              <section>
                <h4>Avant · HEAD</h4>
                <pre>{result.before || '(absent ou vide)'}</pre>
              </section>
              <section>
                <h4>Après · dossier actuel</h4>
                <pre>{result.after || '(supprimé ou vide)'}</pre>
              </section>
            </div>
          )}
        </>
      )}
    </section>
  );
}
