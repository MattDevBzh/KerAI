import { useState } from 'react';
import type { DevOpsTicket, DevOpsState } from '../src/shared/devops';
import { ticketContext, ticketProjectKey } from '../src/shared/devopsTickets';
import { devOpsPlainText } from '../src/shared/devopsText';
import type { DevOpsUIProps } from './DevOpsUI';
import { useMission } from './useMission';
import type { DevOpsMission } from './PrDesk';

export function TicketAssistant({
  ticket,
  state,
  dispatch,
  onMission,
  onCreated,
}: {
  ticket: DevOpsTicket;
  state: DevOpsState;
  dispatch: DevOpsUIProps['dispatch'];
  onMission?: DevOpsMission;
  onCreated: () => void;
}) {
  const creation = useMission(onMission);
  const [title, setTitle] = useState(ticket.title);
  const [description, setDescription] = useState(devOpsPlainText(ticket.description));
  const [criteria, setCriteria] = useState(devOpsPlainText(ticket.acceptanceCriteria));
  const [brief, setBrief] = useState(
    `Clarifier ce ticket avant développement. Proposer des critères d’acceptation vérifiables, signaler les informations manquantes, identifier les dépendances et proposer un découpage en sous-tâches. Distinguer les faits des hypothèses. Présenter une proposition modifiable et attendre la validation humaine. Ne pas modifier le ticket distant automatiquement.`,
  );
  const github = state.config?.provider === 'github';
  const changed =
    title !== ticket.title ||
    description !== devOpsPlainText(ticket.description) ||
    criteria !== devOpsPlainText(ticket.acceptanceCriteria);
  return (
    <section className="ticket-assistant">
      <details>
        <summary>Clarifier le besoin avec un agent</summary>
        <p>
          La session préparée reprend la description, les critères et les relations du ticket. Tu
          choisis ensuite les agents du catalogue.
        </p>
        <label>
          Demande de cadrage
          <textarea
            rows={5}
            value={brief}
            maxLength={5000}
            onChange={(e) => setBrief(e.target.value)}
          />
        </label>
        {creation.error && <p role="alert">{creation.error}</p>}
        <button
          disabled={creation.pending || state.busy || !onMission || !brief.trim()}
          onClick={() => {
            creation.submit(
              `Cadrer le ticket #${ticket.id} · ${ticket.title}`.slice(0, 200),
              ticketContext(ticket, [], brief),
              onCreated,
            );
          }}
        >
          Préparer une session de cadrage
        </button>
      </details>
      <details>
        <summary>Proposer une mise à jour du ticket</summary>
        <p>
          Reprends ici les propositions validées de la session. Compare le résultat avant
          publication. Le contenu est envoyé en texte ; sa mise en forme d’origine peut être
          simplifiée.
        </p>
        <label>
          Titre proposé
          <input maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Description proposée
          <textarea
            rows={8}
            maxLength={50000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {!github && (
          <label>
            Critères d’acceptation proposés
            <textarea
              rows={5}
              maxLength={20000}
              value={criteria}
              onChange={(e) => setCriteria(e.target.value)}
            />
          </label>
        )}
        {github && (
          <p>Sur GitHub, ajoute les critères et les sous-tâches dans la description de l’issue.</p>
        )}
        <details>
          <summary>Comparer avec la version consultée</summary>
          <div className="ticket-proposal-comparison">
            <section>
              <h4>Avant · {ticket.title}</h4>
              <pre className="devops-text">
                {devOpsPlainText(ticket.description)}
                {'\n\n'}
                {devOpsPlainText(ticket.acceptanceCriteria)}
              </pre>
            </section>
            <section>
              <h4>Après · {title}</h4>
              <pre className="devops-text">
                {description}
                {'\n\n'}
                {criteria}
              </pre>
            </section>
          </div>
        </details>
        <p>
          {github
            ? 'La version distante sera relue avant l’envoi.'
            : 'La révision du ticket sera contrôlée atomiquement par Azure DevOps.'}{' '}
          Une confirmation présente le contenu à publier.
        </p>
        <button
          disabled={state.busy || !changed || !title.trim() || !ticket.snapshotId || !state.config}
          onClick={() =>
            dispatch({
              type: 'devopsUpdateTicket',
              ticketId: ticket.id,
              snapshotId: ticket.snapshotId!,
              sourceProjectKey: ticketProjectKey(state.config!),
              title,
              description,
              acceptanceCriteria: criteria,
            })
          }
        >
          Publier la proposition
        </button>
      </details>
    </section>
  );
}
