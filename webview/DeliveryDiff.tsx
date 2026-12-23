import { useEffect, useState } from 'react';
import type { DeliverySnapshot } from '../src/shared/devops';

/** Git's own section headers retain quoted paths; no parsing is used to execute a Git action. */
export function DeliveryDiff({ snapshot }: { snapshot?: DeliverySnapshot }) {
  const [kind, setKind] = useState<'diff' | 'stagedDiff' | 'unstagedDiff' | 'untrackedDiff'>(
    'diff',
  );
  const [section, setSection] = useState(0);
  const content = snapshot?.[kind] ?? '';
  const parts = content.split(/(?=^diff --git )/m).filter(Boolean);
  useEffect(() => setSection(0), [kind, snapshot?.fingerprint]);
  return (
    <details className="delivery-diff-view">
      <summary>Relire les changements par fichier</summary>
      <div className="devops-fields">
        <label>
          Comparaison
          <select
            aria-label="Comparaison"
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            <option value="diff">HEAD → travail</option>
            <option value="stagedDiff">Indexé</option>
            <option value="unstagedDiff">Non indexé</option>
            <option value="untrackedDiff">Nouveaux fichiers</option>
          </select>
        </label>
        <label>
          Fichier dans le diff
          <select
            aria-label="Fichier dans le diff"
            value={section}
            onChange={(e) => setSection(Number(e.target.value))}
          >
            {parts.map((part, i) => (
              <option key={i} value={i}>
                {part.split('\n')[0].replace(/^diff --git /, '') || `Partie ${i + 1}`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <pre className="delivery-diff">
        {parts[section] || 'Aucun changement dans cette comparaison.'}
      </pre>
      {snapshot?.diffTruncated && (
        <p role="status">
          Diff partiel. Consulte le diff complet dans ton éditeur avant de valider.
        </p>
      )}
    </details>
  );
}
