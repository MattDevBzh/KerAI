import { PrCheckBadge } from './PrCheckBadge';
import { useEffect, useState } from 'react';
import type { DevOpsState } from '../src/shared/devops';
import type { DeliveryFeature } from '../src/shared/deliveryDraft';
import { deliveryEvidence, evidenceIsStale } from '../src/shared/deliveryEvidence';
import { savedDeliveryEvidence, saveDeliveryEvidence } from './bridge';
import type { DevOpsUIProps } from './DevOpsUI';
import { devOpsDate } from './DevOpsUI';

export function DeliveryDossier({
  state,
  feature,
  dispatch,
}: {
  state: DevOpsState;
  feature?: DeliveryFeature;
  dispatch: DevOpsUIProps['dispatch'];
}) {
  const current = deliveryEvidence(state, feature),
    key = `${current.scope}:${state.snapshot?.remoteUrl ?? ''}:${feature?.id ?? 'project'}`;
  const [saved, setSaved] = useState(() => savedDeliveryEvidence(key));
  useEffect(() => setSaved(savedDeliveryEvidence(key)), [key]);
  return (
    <details className="devops-card delivery-dossier">
      <summary>Dossier de livraison · commit {current.head?.slice(0, 8) ?? 'à inspecter'}</summary>
      <p>
        Session : {feature?.title ?? 'aucune sélectionnée'} ·{' '}
        {current.tickets.map((t) => `Ticket #${t.id}`).join(', ') || 'sans ticket associé'} ·{' '}
        {current.pr ? (
          <a href={current.pr.url} target="_blank" rel="noreferrer">
            PR #{current.pr.id}
          </a>
        ) : (
          'PR non identifiée'
        )}
      </p>
      <p>
        <code>
          {current.branch} · {current.head}
        </code>
      </p>
      <ul>
        {current.warnings.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
      {current.tests.length > 0 && (
        <details>
          <summary>Tests enregistrés ({current.tests.length})</summary>
          <ul>
            {current.tests.map((test, i) => (
              <li key={i}>
                {test.title} ·{' '}
                {test.state === 'observed'
                  ? 'exécution enregistrée'
                  : test.state === 'failed'
                    ? 'échec'
                    : test.state === 'recheck'
                      ? 'à revérifier'
                      : 'en attente'}{' '}
                · {devOpsDate(test.at)}
                <p>{test.reason}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {current.checks.length > 0 && (
        <ul>
          {current.checks.map((check, i) => (
            <li key={i}>
              {check.name} ·{' '}
              <PrCheckBadge
                status={check.status}
                head={check.head}
                currentHead={current.head ?? ''}
              />
              {check.url && (
                <>
                  {' '}
                  ·{' '}
                  <a href={check.url} target="_blank" rel="noreferrer">
                    Résultats
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="devops-actions">
        {current.pr && (
          <button
            disabled={state.busy}
            onClick={() => dispatch({ type: 'devopsInspectPr', id: current.pr!.id })}
          >
            Actualiser la CI de la PR
          </button>
        )}
        <button
          disabled={!current.head || state.busy}
          onClick={() => {
            setSaved(current);
            saveDeliveryEvidence(key, current);
          }}
        >
          Conserver cette lecture
        </button>
      </div>
      {saved && (
        <details>
          <summary>
            Lecture conservée du {devOpsDate(saved.at)} ·{' '}
            {evidenceIsStale(saved, state, feature?.id)
              ? 'à refaire : contexte modifié'
              : 'empreinte locale inchangée'}
          </summary>
          <p>
            Cette copie conserve les observations à cette date. Elle ne prouve pas l’état distant
            actuel, la fusion ou la mise en production.
          </p>
          <textarea
            aria-label="Dossier de livraison conservé"
            readOnly
            rows={12}
            value={JSON.stringify(saved, null, 2)}
          />
        </details>
      )}
    </details>
  );
}
