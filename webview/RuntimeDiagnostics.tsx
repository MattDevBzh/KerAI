import { useState } from 'react';
import type { UsageEntry } from '../src/core/analytics';

const count = (value?: number) =>
  value === undefined ? 'Non mesuré' : value.toLocaleString('fr-FR');
const duration = (value?: number) =>
  value === undefined
    ? 'Non mesurée'
    : `${(value / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`;

/** Context occupancy is a snapshot, cache belongs to input, and missing measurements are not zero. */
export function RuntimeDiagnostics({
  entries,
  onOpen,
}: {
  entries: UsageEntry[];
  onOpen: (id: string) => void;
}) {
  const [limit, setLimit] = useState(50);
  const measured = entries.filter(
    ({ attempt }) =>
      attempt.usage?.context ||
      attempt.usage?.waitingForHumanMs !== undefined ||
      attempt.usage?.cacheReadTokens !== undefined ||
      attempt.promptCharacters !== undefined,
  ).length;
  return (
    <section
      className="usage-group-panel runtime-diagnostics"
      aria-label="Diagnostic des exécutions"
    >
      <h2>Où passent le temps et le contexte ?</h2>
      <p>
        {measured} / {entries.length} tentative(s) avec au moins une mesure de diagnostic. Les
        anciennes exécutions peuvent ne pas en avoir.
      </p>
      <p className="field-help">
        Le contexte est la dernière occupation reçue du SDK. Le cache lu fait partie des tokens
        d’entrée : il ne s’ajoute pas à leur total. L’attente humaine ne mesure pas le temps de
        calcul du modèle.
      </p>
      <div
        className="usage-table-scroll"
        role="region"
        tabIndex={0}
        aria-label="Contexte, cache et attente par tentative"
      >
        <table className="usage-table">
          <thead>
            <tr>
              <th scope="col">Session / étape</th>
              <th scope="col">Contexte SDK</th>
              <th scope="col">Cache lu / écrit</th>
              <th scope="col">Attente humaine</th>
              <th scope="col">Contexte préparé</th>
            </tr>
          </thead>
          <tbody>
            {entries
              .slice(-limit)
              .reverse()
              .map(({ feature, step, attempt }) => {
                const context = attempt.usage?.context;
                const cache = attempt.usage?.source === 'measured' ? attempt.usage : undefined;
                return (
                  <tr key={`${feature.id}:${attempt.id}`}>
                    <th scope="row">
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => onOpen(feature.id)}
                      >
                        {feature.title}
                      </button>
                      <small>
                        {step.name} · tentative {step.attempts.indexOf(attempt) + 1}
                      </small>
                    </th>
                    <td>
                      {context ? (
                        <>
                          <strong>
                            {count(context.currentTokens)} / {count(context.tokenLimit)} tokens
                          </strong>
                          <small>{count(context.messagesLength)} messages · dernière mesure</small>
                        </>
                      ) : (
                        'Non mesuré'
                      )}
                    </td>
                    <td>
                      {count(cache?.cacheReadTokens)} / {count(cache?.cacheWriteTokens)}
                      <small>tokens</small>
                    </td>
                    <td>{duration(attempt.usage?.waitingForHumanMs)}</td>
                    <td>
                      {count(attempt.promptCharacters)}
                      {attempt.promptCharacters !== undefined && (
                        <small>caractères préparés · pas des tokens</small>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {entries.length > limit && (
        <button
          type="button"
          className="button secondary small"
          onClick={() => setLimit((value) => value + 50)}
        >
          Afficher 50 tentatives de plus ({entries.length - limit} restantes)
        </button>
      )}
    </section>
  );
}
