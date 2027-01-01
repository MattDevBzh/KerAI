import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Clock3,
  FolderGit2,
  Layers3,
  Play,
  Plus,
  Send,
  Sparkles,
  X,
  Pause,
  ShieldCheck,
  ArrowLeft,
  Activity,
} from 'lucide-react';
import type { StudioState, Feature, ClientMessage, DevOpsState } from '../src/shared/types';
import {
  supervisorCards,
  lanes,
  forecast,
  missionRevision,
  type Mission,
  type Card,
  type SupervisorCommand,
  type SupervisorState,
} from '../src/shared/supervisor';
import type { SupervisorLine } from '../src/core/supervisorSchemas';
import { deliveryScope } from '../src/shared/deliveryDraft';
import { useDialogAccessibility } from './Ergonomics';
import { sumUsage } from '../src/shared/observationReport';
import { usageCredits } from '../src/shared/credits';
import { drawPort } from './supervisionPort';
import { Avatar } from './Avatar';
import './supervision.css';
type Pane = 'board' | 'chat' | 'plan' | 'scope' | 'today' | 'forecast' | 'file';
type SendCommand = (command: SupervisorCommand) => void;
const desks = [
  'product-owner',
  'business-analyst',
  'software-architect',
  'backend-developer',
  'code-reviewer',
];
const names = ['Capitaine', 'Sherlock', 'Merlin', 'Pixel', 'Shinobi & Ada'];
const colors = ['#8fb1ff', '#ffc475', '#cd9bff', '#5fe3ce', '#ffa1bc'];
const clock = (date: string) =>
  new Date(date).toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const ref = (c: Card) =>
  c.root.ticketSource ? '#' + c.root.ticketSource.ticketId : c.root.id.slice(0, 7).toUpperCase();
const keyOf = (m: Mission) => ({ id: m.id, version: m.version });
const empty: SupervisorState = {
  projects: [],
  missions: [],
  revision: 0,
  capacity: 1,
  read: {},
  frozen: false,
  warnings: [],
  receipts: [],
};
function Port() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) drawPort(canvas.current);
  }, []);
  return <canvas ref={canvas} width="800" height="100" aria-hidden="true" />;
}
function useFlights(filter: string) {
  const stage = useRef<HTMLDivElement>(null);
  const prev = useRef(new Map<string, { x: number; y: number; lane: string; step: string }>());
  const last = useRef(0);
  const group = useRef(filter);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const now = Date.now(),
      next = new Map<string, { x: number; y: number; lane: string; step: string }>();
    const allow =
      group.current === filter &&
      !document.hidden &&
      now - last.current < 45000 &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const box = el.getBoundingClientRect();
    for (const node of Array.from(el.querySelectorAll<HTMLElement>('[data-flight]'))) {
      const id = node.dataset.flight!,
        before = prev.current.get(id);
      const rect = node.getBoundingClientRect();
      const pos = {
        x: rect.left - box.left,
        y: rect.top - box.top,
        lane: node.dataset.lane!,
        step: node.dataset.step!,
      };
      if (
        allow &&
        before &&
        before.lane !== pos.lane &&
        before.step !== pos.step &&
        box.width > 0
      ) {
        node.animate(
          [
            {
              transform: 'translate(' + (before.x - pos.x) + 'px,' + (before.y - pos.y) + 'px)',
              zIndex: 5,
            },
            {
              transform: 'translateY(-5px)',
              boxShadow: '0 0 25px var(--tint)',
              zIndex: 5,
              offset: 0.77,
            },
            { transform: 'none', zIndex: 5 },
          ],
          { duration: 790, easing: 'cubic-bezier(.2,.8,.2,1)' },
        );
      }
      next.set(id, pos);
    }
    prev.current = next;
    group.current = filter;
    last.current = now;
  });
  return stage;
}
function Board({
  cards,
  office,
  inspect,
  filter,
}: {
  cards: Card[];
  office: (c: Card) => void;
  inspect: (id: string) => void;
  filter: string;
}) {
  const stage = useFlights(filter);
  return (
    <>
      <nav className="sv-jump" aria-label="Aller au bureau">
        {lanes.map((l, i) => (
          <button
            key={l}
            onClick={() =>
              document
                .getElementById('desk' + i)
                ?.querySelector('.sv-desk')
                ?.scrollIntoView({ block: 'nearest', inline: 'center' })
            }
          >
            {l} · {cards.filter((c) => c.lane === i).length}
          </button>
        ))}
      </nav>
      <div className="sv-harbour">
        <div className="sv-grid" ref={stage}>
          <Port />
          {lanes.map((l, i) => {
            const items = cards.filter((c) => c.lane === i),
              first = items[0],
              portrait = i === 0 ? undefined : first?.station?.agent;
            const title = first
              ? l + ' · ' + ref(first) + ' · ' + first.root.title
              : l + ' · Disponible';
            return (
              <section key={l} id={'desk' + i} style={{ '--tint': colors[i] } as CSSProperties}>
                <button
                  className="sv-desk"
                  title={title}
                  aria-label={title}
                  disabled={!first}
                  onClick={() => office(first)}
                >
                  <span className="sv-person">
                    <Avatar
                      agent={portrait ?? { id: 'desk', avatar: desks[i] }}
                      status={first?.active ? 'running' : 'pending'}
                    />
                    {i === 4 && !first && <Avatar agent={{ id: 'ada', avatar: 'qa-tester' }} />}
                  </span>
                  <span className="sv-role">
                    <span>
                      <strong>{l}</strong>
                      <small>{(i > 0 && first?.station?.name) || names[i]}</small>
                    </span>
                    <b>{items.length}</b>
                  </span>
                </button>
                {items.map((c) => (
                  <article
                    key={c.root.id}
                    data-flight={c.root.id}
                    data-step={
                      c.feature.id + '-' + c.step?.id + '-' + c.attempt?.id + '-' + c.step?.status
                    }
                    data-lane={i}
                    data-active={c.active}
                  >
                    <button
                      className="sv-card"
                      onClick={() => office(c)}
                      title={'Mon atelier · ' + c.root.title}
                    >
                      <span>
                        <BookOpen size={13} />
                        {ref(c)} · {c.project}
                        {c.unread && <i />}
                      </span>
                      <strong>{c.root.title}</strong>
                      <small>
                        {c.active ? '● ' : c.waiting ? '◆ ' : ''}
                        {c.label}
                        {c.step ? ' · ' + c.step.name : ''}
                      </small>
                      {c.attempt?.taskBoard && (
                        <small>
                          {c.attempt.taskBoard.items.filter((t) => t.status === 'done').length} /{' '}
                          {c.attempt.taskBoard.items.length} tâches du carnet
                        </small>
                      )}
                      <span className="sv-track">
                        {c.feature.steps.map((s) => (
                          <em
                            key={s.id}
                            data-complete={['approved', 'skipped'].includes(s.status)}
                            data-now={s.id === c.step?.id}
                          />
                        ))}
                      </span>
                    </button>
                    <button
                      className="sv-more"
                      aria-label={'Dossier · ' + c.root.title}
                      onClick={() => inspect(c.root.id)}
                    >
                      {c.mission?.name ?? 'Dossier'} <ArrowUpRight size={13} />
                    </button>
                  </article>
                ))}
                {!items.length && <p className="sv-free">Disponible</p>}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
function Plan({
  state,
  scope,
  devops,
  submit,
  initial,
}: {
  state: StudioState;
  scope: SupervisorState;
  devops: DevOpsState;
  submit: (c: Extract<SupervisorCommand, { action: 'prepare' }>) => void;
  initial: string;
}) {
  const projects = scope.projects.filter((p) => p.read && p.loaded);
  const source = projects.find((p) => p.id === state.projectCatalog?.activeProjectId);
  const repo = deliveryScope(devops);
  const requested = [
    ...new Set(Array.from(initial.matchAll(/(?:#|ticket\s+)(\d{1,9})\b/gi), (m) => Number(m[1]))),
  ];
  const [lines, set] = useState<SupervisorLine[]>([]);
  const [name, setName] = useState('Lot du ' + new Date().toLocaleDateString('fr-FR'));
  const [text, setText] = useState(requested.length ? '' : initial.slice(0, 300));
  const pick = (title: string, ticket?: number) => {
    const p = source ?? projects[0];
    if (!p || lines.length >= 12 || !title.trim()) return;
    set([
      ...lines,
      {
        source: p.id,
        owner: p.id,
        title: title.slice(0, 300),
        workflow: p.workflows.find((w) => w.id === 'feature')?.id ?? p.workflows[0]?.id ?? '',
        need: '',
        criteria: '',
        exclusions: '',
        ticket,
        repository: ticket ? repo : undefined,
      },
    ]);
    setText('');
  };
  const patch = (i: number, fields: Partial<SupervisorLine>) =>
    set(lines.map((l, j) => (j === i ? { ...l, ...fields } : l)));
  const search = devops.ticketSearch;
  const tickets =
    source && repo && devops.workspacePath === state.workspace.path
      ? (search?.tickets ?? devops.tickets)
      : [];
  return (
    <div className="sv-plan">
      <h3>Préparer un lot</h3>
      <p>
        Un volet par session. Le dépôt et sa branche seront vérifiés avant création. Coût inconnu
        avant exécution.
      </p>
      <label>
        Nom du lot
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
      </label>
      <div className="sv-row">
        <input
          placeholder="Décrire un besoin"
          aria-label="Besoin"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
        />
        <button disabled={!text.trim() || !projects.length} onClick={() => pick(text)}>
          <Plus size={15} />
          Ajouter
        </button>
      </div>
      {requested.length > 0 && (
        <p role="status">
          Tickets demandés · {requested.map((id) => '#' + id).join(' · ')}. Sélectionne les fiches
          de la vue active ci-dessous.{' '}
          {requested.some((id) => !tickets.some((t) => t.id === id))
            ? 'Des tickets sont absents de la vue. Actualise la recherche dans Tickets.'
            : ''}
        </p>
      )}
      <details open={!lines.length || requested.length > 0}>
        <summary>Tickets de la vue active · {tickets.length}</summary>
        <p>
          {search?.searchedAt ? clock(search.searchedAt) : 'Fraîcheur inconnue'} ·{' '}
          {!search || search.hasMore || search.omitted || search.limitReached || search.error
            ? 'Vue partielle, actualise dans Tickets'
            : 'Vue chargée'}{' '}
          · Lecture de la fiche à la préparation
        </p>
        {tickets
          .filter((t) => !requested.length || requested.includes(t.id))
          .map((t) => {
            const reason = lines.some((l) => l.ticket === t.id)
              ? 'Sélectionné'
              : scope.missions.some(
                    (m) => m.repository === repo && m.ticket === t.id && m.phase !== 'revoked',
                  )
                ? 'Déjà dans un lot'
                : devops.links.some((l) => l.ticketId === t.id && l.projectKey === repo)
                  ? 'Session ou PR liée'
                  : /^(closed|done|resolved|fermé|terminé|removed)$/i.test(t.state)
                    ? 'Clos'
                    : t.tags?.some((s) => /blocked|bloqu|sensitive|confidentiel/i.test(s))
                      ? 'Revue manuelle'
                      : '';
            return (
              <button key={t.id} disabled={!!reason} onClick={() => pick(t.title, t.id)}>
                #{t.id} · {t.title} · {reason || t.state}
              </button>
            );
          })}
        {!tickets.length && (
          <p>Ouvre Tickets et lance une recherche pour y sélectionner des demandes.</p>
        )}
      </details>
      {lines.map((l, i) => (
        <fieldset key={i}>
          <legend>
            {i + 1} · {l.title}
          </legend>
          <label>
            Projet et branche
            <select
              value={l.owner}
              onChange={(e) => {
                const p = projects.find((p) => p.id === e.target.value)!;
                patch(i, {
                  owner: p.id,
                  source: l.ticket ? l.source : p.id,
                  workflow: p.workflows[0]?.id ?? '',
                });
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.branch}
                </option>
              ))}
            </select>
          </label>
          <label>
            Équipe
            <select value={l.workflow} onChange={(e) => patch(i, { workflow: e.target.value })}>
              {projects
                .find((p) => p.id === l.owner)
                ?.workflows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Résultat attendu
            <textarea
              placeholder={l.ticket ? 'Par défaut, besoin du ticket' : 'Objectif et exemples'}
              value={l.need}
              onChange={(e) => patch(i, { need: e.target.value })}
            />
          </label>
          <label>
            Critères de recette · un par ligne
            <textarea value={l.criteria} onChange={(e) => patch(i, { criteria: e.target.value })} />
          </label>
          <label>
            Hors périmètre
            <input
              value={l.exclusions}
              onChange={(e) => patch(i, { exclusions: e.target.value })}
            />
          </label>
          {i > 0 && (
            <label>
              Prérequis
              <select
                value={l.after ?? ''}
                onChange={(e) =>
                  patch(i, { after: e.target.value === '' ? undefined : Number(e.target.value) })
                }
              >
                <option value="">Indépendant</option>
                {lines.slice(0, i).map((o, j) => (
                  <option key={j} value={j}>
                    {o.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            onClick={() =>
              set(
                lines
                  .filter((_, j) => j !== i)
                  .map((o) => ({
                    ...o,
                    after:
                      o.after === undefined || o.after === i
                        ? undefined
                        : o.after > i
                          ? o.after - 1
                          : o.after,
                  })),
              )
            }
          >
            Retirer
          </button>
        </fieldset>
      ))}
      <button
        className="sv-primary"
        disabled={!lines.length || !name.trim() || lines.some((l) => !l.workflow)}
        onClick={() => submit({ action: 'prepare', lot: crypto.randomUUID(), lines, name })}
      >
        Vérifier et prévisualiser · {lines.length}
      </button>
    </div>
  );
}
function FileView({
  card: c,
  scope,
  send,
  dispatch,
  fil,
  office,
  close,
}: {
  card: Card;
  scope: SupervisorState;
  send: SendCommand;
  dispatch: (m: ClientMessage) => void;
  fil: (attempt?: string, step?: string) => void;
  office: () => void;
  close: () => void;
}) {
  const m = c.mission,
    f = c.root;
  const start = m?.history.find((e) => e.phase === 'queued')?.at;
  const attempts = f.steps.flatMap((s) => s.attempts).filter((a) => !start || a.startedAt >= start);
  const usage = sumUsage(attempts.map((a) => a.usage));
  const [runs, setRuns] = useState(4),
    [minutes, setMinutes] = useState(45),
    [write, setWrite] = useState(false);
  const op = (op: Extract<SupervisorCommand, { action: 'control' }>['op']) =>
    m && send({ action: 'control', op, ...keyOf(m) });
  return (
    <>
      <small>
        {c.project} · {ref(c)} · {f.branch} {m?.head.slice(0, 9)}
      </small>
      <h3>{f.title}</h3>
      <p>
        {c.station?.name} · {c.label} · {clock(f.updatedAt)}
      </p>
      <div className="sv-row">
        <button onClick={office}>
          <BookOpen size={15} />
          Mon atelier
        </button>
        <button onClick={() => fil()}>Ouvrir le Fil</button>
      </div>
      {c.attempt?.artifact && (
        <button onClick={() => fil(c.attempt?.id)}>
          Relire le livrable · tentative {c.attempt.id.slice(0, 8)}
        </button>
      )}
      {c.waiting && (
        <strong>
          Une décision est attendue. Ouvre le Fil pour répondre à la demande en cours.
        </strong>
      )}
      {!m && (
        <button
          disabled={!!f.worktree || !!f.reviewTarget}
          onClick={() =>
            send({
              action: 'prepare',
              lot: crypto.randomUUID(),
              name: f.title.slice(0, 90),
              lines: [
                {
                  featureId: f.id,
                  title: f.title.slice(0, 300),
                  owner: c.owner,
                  source: c.owner,
                  workflow: f.workflowId,
                  need: '',
                  criteria: '',
                  exclusions: '',
                },
              ],
            })
          }
        >
          Préparer le rattachement
        </button>
      )}
      {m && (
        <>
          <h4>
            {m.name} · v{m.version}
          </h4>
          <p role="status">{m.reason}</p>
          <details>
            <summary>Engagement initial</summary>
            <p>{m.need}</p>
            <p>{m.criteria}</p>
            <p>Exclusions · {m.exclusions || 'Non précisées'}</p>
            <p>
              {m.repository} {m.revision && ' · Révision ' + m.revision}
            </p>
          </details>
          {m.phase === 'prepared' && (
            <button onClick={() => send({ action: 'create', lot: m.lot, versions: [keyOf(m)] })}>
              Confirmer le rattachement
            </button>
          )}
          {['ready', 'paused'].includes(m.phase) && !f.finalValidation && (
            <fieldset>
              <legend>Autoriser le pilote local</legend>
              <p>
                Copilot · {f.steps.map((s) => s.name).join(' → ')}. Accord avant écriture et
                validation finale dans le Fil. Permissions manuelles. Aucun envoi Git délégué.
              </p>
              <div className="sv-row">
                <label>
                  Appels
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={runs}
                    onChange={(e) => setRuns(+e.target.value)}
                  />
                </label>
                <label>
                  Minutes
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={minutes}
                    onChange={(e) => setMinutes(+e.target.value)}
                  />
                </label>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={write}
                  onChange={(e) => setWrite(e.target.checked)}
                />{' '}
                Autoriser le parcours avec écriture et tests
              </label>
              <button
                className="sv-primary"
                disabled={
                  scope.frozen ||
                  !!scope.readOnly ||
                  runs < 1 ||
                  runs > 20 ||
                  minutes < 1 ||
                  minutes > 240 ||
                  c.active
                }
                onClick={() =>
                  send({
                    action: 'authorize',
                    ...keyOf(m),
                    stamp: missionRevision(f),
                    minutes,
                    runs,
                    write,
                  })
                }
              >
                <Play size={14} />
                Autoriser et mettre en file
              </button>
            </fieldset>
          )}
          {m.phase === 'uncertain' ? (
            <button onClick={() => op('reconcile')}>
              J’ai vérifié la copie · retrouver le reçu
            </button>
          ) : (
            <>
              {m.phase === 'queued' && (
                <button onClick={() => op('priority')}>
                  {m.priority ? 'Priorité normale' : 'Passer en priorité'}
                </button>
              )}
              {['running', 'queued'].includes(m.phase) && (
                <button onClick={() => op('pause')}>Suspendre après la tentative</button>
              )}
              {!['revoked', 'done'].includes(m.phase) && (
                <button onClick={() => op('revoke')}>Retirer le mandat</button>
              )}
              {f.finalValidation && m.phase !== 'done' && (
                <button onClick={() => op('release')}>Clore après validation locale</button>
              )}
            </>
          )}
          <h4>Bilan depuis l’accord</h4>
          <p>
            {attempts.length} tentatives · {f.autopilot?.correctionCycles ?? 0} corrections ·{' '}
            {usage ? usageCredits(usage) : 'Coût inconnu'}
          </p>
          {(f.descriptionRevision ?? 1) > 1 && (
            <details>
              <summary>Besoin révisé · version {f.descriptionRevision}</summary>
              <p>{f.description}</p>
            </details>
          )}
          {m.mandate && (
            <p>
              Mandat {m.generation} · {m.mandate.write ? 'Écriture locale' : 'Lecture'} ·{' '}
              {m.mandate.maxRuns} appels · fin {clock(new Date(m.mandate.until).toISOString())}
            </p>
          )}
          {m.after && (
            <p>
              Après ·{' '}
              {scope.missions.find((o) => o.id === m.after)?.title ?? 'Dépendance indisponible'}
            </p>
          )}
          {f.criteria?.map((o) => (
            <p key={o.id}>
              {o.status} · {o.text} {o.evidence}
            </p>
          ))}
          <button onClick={() => op('verify')}>Revérifier les preuves locales</button>
          {!m.evidence?.length && <p>Aucun test rattaché à ce bilan.</p>}
          {m.evidence?.map((e) => (
            <details key={e.artifact}>
              <summary>
                {e.test} · {e.result}
              </summary>
              {e.cases ?? '?'} cas · {e.purpose === 'base' ? 'Reproduction' : 'Recette'} ·{' '}
              {clock(e.at)}
              <p>
                {e.current ? 'Contenu concordant au dernier contrôle' : 'Preuve à revérifier'} ·{' '}
                {e.digest}
              </p>
              {e.commit && <p>Fichiers concordants au commit {e.commit.slice(0, 12)}</p>}
              <small>
                Reçu {e.artifact.slice(0, 12)} · tentative {e.attempt.slice(0, 8)}
              </small>
            </details>
          ))}
          <details>
            <summary>Journal des décisions</summary>
            {m.grants?.map((g, i) => (
              <p key={'g' + i}>
                Accord {i + 1} · {g.actor} · {g.maxRuns} appels · {g.write ? 'écriture' : 'lecture'}{' '}
                · {g.contract.slice(0, 10)} · fin {clock(new Date(g.until).toISOString())}
              </p>
            ))}
            {[...m.history].reverse().map((e) => (
              <p key={e.version}>
                {clock(e.at)} · {e.reason}
              </p>
            ))}
          </details>
        </>
      )}
      {scope.reviews
        ?.filter((r) => r.featureId === f.id)
        .map((r) => {
          const link = { owner: r.owner, featureId: f.id, repository: r.repository, pr: r.pr };
          return (
            <fieldset key={r.repository + r.pr}>
              <legend>
                PR #{r.pr} · {r.label ?? 'Revue distante'}
              </legend>
              {r.at && (
                <p>
                  {clock(r.at)} · {r.head?.slice(0, 10)}{' '}
                  {Date.now() - Date.parse(r.at) > 180000 ? ' · À actualiser' : ''}
                </p>
              )}
              <p>{r.failure ?? 'Les discussions restent à examiner dans le bureau des PR.'}</p>
              <div className="sv-row">
                <button onClick={() => send({ action: 'monitor', ...link, mode: 'once' })}>
                  Actualiser
                </button>
                <button
                  onClick={() =>
                    send({ action: 'monitor', ...link, mode: r.watching ? 'stop' : 'watch' })
                  }
                >
                  {r.watching ? 'Arrêter le suivi' : 'Suivre 1 h'}
                </button>
                {r.signature && r.head && (
                  <button
                    onClick={() =>
                      send({
                        action: 'reviewFix',
                        ...link,
                        head: r.head!,
                        signature: r.signature!,
                        lot: crypto.randomUUID(),
                      })
                    }
                  >
                    Préparer une correction
                  </button>
                )}
              </div>
            </fieldset>
          );
        })}
      <h4>Livraison</h4>
      {scope.receipts
        .filter((r) => r.featureId === f.id)
        .map((r, i) => (
          <p key={i}>
            {clock(r.at)} · {r.kind} · {r.branch} · {r.observed || 'Résultat incertain'}
          </p>
        ))}
      <p>
        Commit, push et PR sous confirmation manuelle. Envoi délégué désactivé tant que le
        fournisseur n’a pas passé son essai.
      </p>
      <button
        onClick={() => {
          dispatch({ type: 'openSessionDelivery', featureId: f.id, projectId: c.owner });
          close();
        }}
      >
        Préparer la livraison <ArrowUpRight size={14} />
      </button>
    </>
  );
}
export function Supervision({
  state,
  devops,
  dispatch,
  close,
  office,
  open,
  start,
  obscured,
  notice,
}: {
  state: StudioState;
  devops: DevOpsState;
  dispatch: (m: ClientMessage) => void;
  close: () => void;
  office: (id: string) => void;
  open: (f: Feature, step?: string, attempt?: string) => boolean;
  start: string;
  obscured: boolean;
  notice?: string;
}) {
  const scope = state.supervisor ?? empty;
  const [pane, show] = useState<Pane>(
    start === 'plan' ? 'plan' : start === 'board' ? 'board' : start === 'chat' ? 'chat' : 'file',
  );
  const [lot, select] = useState(
      () =>
        scope.missions.find((m) => m.lot === sessionStorage.getItem('kerai-supervision-lot'))
          ?.lot ?? '',
    ),
    [file, focus] = useState(start),
    [text, setText] = useState(''),
    [seed, setSeed] = useState('');
  const [query, ask] = useState(''),
    [project, choose] = useState(''),
    [model, useModel] = useState('');
  const [pending, setPending] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  useDialogAccessibility(dialog, close);
  const send: SendCommand = (command) => {
    if (command.action === 'reviewFix') setPending(command.lot);
    dispatch({ type: 'supervisor', command });
  };
  const projects = scope.projects.filter((p) => p.read && p.loaded);
  const space = projects.map((p) => p.id).join(',');
  const previousSpace = useRef(space);
  useEffect(() => {
    if (lot) sessionStorage.setItem('kerai-supervision-lot', lot);
    else sessionStorage.removeItem('kerai-supervision-lot');
  }, [lot]);
  useEffect(() => {
    if (space === previousSpace.current) return;
    previousSpace.current = space;
    ask('');
    setText('');
    setSeed('');
    select('');
    choose('');
    useModel('');
  }, [space]);
  const cards = supervisorCards(state, scope);
  const lots = [...new Map(scope.missions.map((m) => [m.lot, m.name])).entries()];
  const visible = cards.filter(
    (c) => (!lot || c.mission?.lot === lot) && (!project || c.owner === project),
  );
  const decisions = visible.filter(
    (c) =>
      c.done ||
      c.waiting ||
      c.paused ||
      scope.reviews?.some((r) => r.featureId === c.root.id && r.failure),
  );
  const today = visible.filter(
    (c) =>
      decisions.includes(c) ||
      c.mission?.phase === 'queued' ||
      c.active ||
      scope.reviews?.some((r) => r.featureId === c.root.id && r.watching),
  );
  const preview = scope.missions.filter((m) => m.lot === lot && m.phase === 'prepared');
  const selected = cards.find((c) => c.root.id === file);
  const inspect = (id: string) => {
    focus(id);
    show('file');
  };
  const enter = (c: Card) => office(c.root.id);
  const count = (l: string) => cards.filter((c) => !l || c.mission?.lot === l).length;
  const plan = (input = '') => {
    show('plan');
    setSeed(input);
  };
  useEffect(() => {
    if (pending && scope.missions.some((m) => m.lot === pending)) {
      select(pending);
      choose('');
      setPending('');
      show('board');
    }
  }, [pending, scope.revision]);
  useEffect(() => {
    dialog.current
      ?.querySelector<HTMLButtonElement>('.sv-lots [aria-pressed=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [lot, pane]);
  const [tick, refresh] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => refresh(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  const candidates = forecast(scope, cards, Math.max(tick, Date.now()), !!state.workspaceOperation);
  const answer = /depuis|chang|nouve/i.test(query)
    ? cards.filter((c) => c.unread)
    : /bloqu|décid|attend|pause|question/i.test(query)
      ? cards.filter((c) => c.waiting || c.paused)
      : /tourne|actif|travaille|en cours/i.test(query)
        ? cards.filter((c) => c.active)
        : query
          ? cards.filter((c) =>
              (ref(c) + ' ' + c.root.title + ' ' + c.project + ' ' + c.station?.name)
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
          : cards.filter((c) => c.unread || c.waiting || c.active);
  function submit() {
    const q = text.trim();
    if (!q) return;
    setText('');
    if (model) {
      send({ action: 'ask', projectId: model, question: q });
      return;
    }
    if (/aujourd.hui|priorit/i.test(q)) {
      show('today');
      return;
    }
    if (/à suivre|ensuite|prochain/i.test(q)) {
      show('forecast');
      return;
    }
    if (/kanban|tableau|supervision/i.test(q)) {
      show('board');
      return;
    }
    if (/^(prends?|prépare|crée|nouveau lot|occupe-toi|traite|lance)/i.test(q)) {
      plan(q);
      return;
    }
    const match = cards.filter(
      (c) =>
        q.toLowerCase().includes(c.root.title.toLowerCase()) || q.split(/\s+/).includes(ref(c)),
    );
    if (/bureau|atelier|ouvrir|ouvre/i.test(q) && match.length === 1) {
      enter(match[0]);
      return;
    }
    ask(q);
  }
  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label="Supervision"
      className="sv-root"
      inert={obscured}
    >
      <header className="sv-bar">
        <div>
          <Layers3 size={17} />
          <select
            aria-label="Projet supervisé"
            value={project}
            onChange={(e) => {
              choose(e.target.value);
              select('');
            }}
          >
            <option value="">Tous les projets</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <button onClick={() => show('scope')} aria-label="Accès et capacité">
            <ShieldCheck size={17} />
            <span>Accès</span>
          </button>
          <button className="sv-strong" onClick={() => show('chat')}>
            <Sparkles size={16} /> Superviseur
          </button>
          <button onClick={close} aria-label="Fermer la supervision">
            <X size={18} />
          </button>
        </div>
      </header>
      <div className="sv-layout">
        <div className="sv-board">
          <div className="sv-head">
            <div>
              <h2>Vue d’ensemble</h2>
              <div className="sv-stats">
                <i />
                {visible.filter((c) => c.active).length} en activité ·{' '}
                {visible.filter((c) => c.mission?.phase === 'queued').length} en file ·{' '}
                {decisions.length} à ta main
              </div>
            </div>
            <div className="sv-row">
              <button onClick={() => show('today')}>Aujourd’hui · {today.length}</button>
              <button onClick={() => show('forecast')}>
                <Clock3 size={15} />À suivre
              </button>
              <button
                className={scope.frozen ? 'sv-primary' : ''}
                onClick={() => send({ action: 'freeze', frozen: !scope.frozen })}
              >
                {scope.frozen ? <Play size={15} /> : <Pause size={15} />}
                {scope.frozen ? 'Lever le gel' : 'Geler les départs'}
              </button>
            </div>
          </div>
          <div className="sv-head">
            <div className="sv-lots">
              {[['', 'Tous les lots'], ...lots].map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={lot === id}
                  onClick={() => {
                    select(id);
                    choose('');
                  }}
                >
                  {id ? '◆' : '◈'} {label} <small>{count(id)}</small>
                </button>
              ))}
            </div>
            <button className="sv-strong" onClick={() => plan()}>
              <Plus size={16} />
              Préparer un lot
            </button>
          </div>
          {[scope.readOnly, ...scope.warnings, notice].filter(Boolean).map((t) => (
            <p key={t} role="status" className="sv-warning">
              {t}
            </p>
          ))}
          {preview.length > 0 && (
            <div className="sv-prepare">
              <h3>{preview.length} volets à confirmer</h3>
              {preview.map((m) => (
                <details key={m.id}>
                  <summary>
                    {m.title} · {projects.find((p) => p.id === m.owner)?.name} / {m.branch} ·{' '}
                    {m.workflow}
                  </summary>
                  <p>
                    {m.reason} · {m.head.slice(0, 10)}{' '}
                    {m.ticket && ' · #' + m.ticket + ' r' + m.revision}
                  </p>
                  <p>{m.need}</p>
                  <p>{m.criteria}</p>
                  <p>{m.exclusions}</p>
                  <button onClick={() => send({ action: 'control', op: 'revoke', ...keyOf(m) })}>
                    Retirer ce volet
                  </button>
                </details>
              ))}
              <button
                className="sv-primary"
                onClick={() => send({ action: 'create', lot, versions: preview.map(keyOf) })}
              >
                Confirmer les sessions sans démarrer
              </button>
            </div>
          )}
          {scope.missions
            .filter((m) => m.phase === 'uncertain')
            .map((m) => (
              <p key={m.id}>
                {m.title} · {m.reason}{' '}
                <button onClick={() => send({ action: 'control', op: 'reconcile', ...keyOf(m) })}>
                  Vérifier le reçu
                </button>
              </p>
            ))}
          <Board cards={visible} filter={space + lot + project} inspect={inspect} office={enter} />
          <h3 className="sv-heading">
            <FolderGit2 size={18} />À ta main <small>{decisions.length}</small>
          </h3>
          <div className="sv-decisions">
            {decisions.map((c) => (
              <button key={c.root.id} onClick={() => inspect(c.root.id)}>
                <ShieldCheck size={18} />
                <span>
                  {c.root.title}
                  <small>
                    {c.label} · {c.project}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
          {!visible.length && (
            <p>
              Les sessions des projets autorisés apparaîtront ici. Prépare un lot ou ouvre une
              session depuis le Fil.
            </p>
          )}
          <p className="sv-tail">
            <Activity size={17} />{' '}
            {scope.frozen
              ? 'Départs gelés · les tentatives en cours peuvent se terminer'
              : scope.capacity === 2
                ? 'Deux missions · une écriture et une revue à la fois'
                : 'Une mission pilote à la fois'}{' '}
            · {projects.length} projets chargés
          </p>
        </div>
        {pane !== 'board' && (
          <div className="sv-side" key={space + pane}>
            <button onClick={() => show('board')}>
              <ArrowLeft size={15} /> Tableau
            </button>
            {pane === 'today' && (
              <>
                <h3>Aujourd’hui</h3>
                <p>Décisions, échéances et revues du périmètre affiché</p>
                {!today.length && <p>Aucune intervention attendue.</p>}
                {today.map((c) => (
                  <button className="sv-result" key={c.root.id} onClick={() => inspect(c.root.id)}>
                    {c.root.title}
                    <small>
                      {c.project} · {c.label}
                    </small>
                    {c.mission?.mandate && ['running', 'queued'].includes(c.mission.phase) && (
                      <small>
                        Échéance · {clock(new Date(c.mission.mandate.until).toISOString())}
                      </small>
                    )}
                    {scope.reviews
                      ?.filter((r) => r.featureId === c.root.id)
                      .map((r) => (
                        <small key={r.pr}>
                          PR #{r.pr} · {r.label ?? 'À consulter'}
                        </small>
                      ))}
                  </button>
                ))}
              </>
            )}
            {pane === 'scope' && (
              <>
                <h3>Accès et capacité</h3>
                <p>
                  Les projets visibles et approuvés peuvent être suivis localement. Chaque envoi au
                  modèle se choisit dans la conversation.
                </p>
                {scope.projects.map((p) => (
                  <fieldset key={p.id}>
                    <legend>{p.name}</legend>
                    <label>
                      <input
                        type="checkbox"
                        checked={p.read}
                        onChange={() =>
                          send({ action: 'scope', id: p.id, read: !p.read, model: false })
                        }
                      />{' '}
                      Lecture locale
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        disabled={!p.read}
                        checked={p.model}
                        onChange={() =>
                          send({ action: 'scope', id: p.id, read: true, model: !p.model })
                        }
                      />{' '}
                      Résumés à Copilot
                    </label>
                  </fieldset>
                ))}
                <label>
                  File du superviseur
                  <select
                    value={scope.capacity}
                    onChange={(e) =>
                      send({ action: 'capacity', capacity: e.target.value === '2' ? 2 : 1 })
                    }
                  >
                    <option value={1}>Une mission · 3.0</option>
                    <option value={2}>Deux engagements · 3.1</option>
                  </select>
                </label>
                <p>
                  Une lecture et une écriture peuvent avancer sur des copies distinctes. Une mission
                  suspendue libère sa place dès l’arrêt confirmé.
                </p>
              </>
            )}
            {pane === 'plan' && (
              <Plan
                initial={seed}
                state={state}
                scope={scope}
                devops={devops}
                submit={(c) => {
                  setPending(c.lot);
                  send(c);
                }}
              />
            )}
            {pane === 'file' &&
              (selected ? (
                <FileView
                  key={selected.root.id}
                  scope={scope}
                  card={selected}
                  send={send}
                  dispatch={dispatch}
                  close={close}
                  fil={(attempt, step) => {
                    if (open(selected.feature, step ?? selected.step?.id, attempt)) close();
                  }}
                  office={() => enter(selected)}
                />
              ) : (
                <p>Session indisponible dans cet espace.</p>
              ))}
            {pane === 'forecast' && (
              <>
                <h3>À suivre</h3>
                <p>
                  Projection à {new Date().toLocaleTimeString('fr-FR')}. Durées inconnues, ordre
                  conditionnel. Aucun départ réservé.
                </p>
                {candidates.map((o, i) => {
                  const c = visible.find((c) => c.root.id === o.id);
                  return (
                    c && (
                      <button key={i} className="sv-result" onClick={() => inspect(c.root.id)}>
                        {c.root.title}
                        <small>{o.text}</small>
                      </button>
                    )
                  );
                })}
                {!candidates.length && <p>Aucun relais attendu pour le moment.</p>}
              </>
            )}
            {pane === 'chat' && (
              <>
                <h3>Superviseur</h3>
                <p>
                  Je suis {cards.length} sessions sur {projects.length} projets. Je peux retrouver
                  un bureau, préparer un lot ou faire le point.
                </p>
                <div className="sv-row">
                  <button onClick={() => ask('Ce qui bloque')}>Ce qui bloque</button>
                  <button onClick={() => ask('Depuis mon dernier point')}>
                    Depuis mon dernier point
                  </button>
                  <button onClick={() => plan()}>Prendre des tickets</button>
                </div>
                {query && <h4>{query}</h4>}
                {answer.map((c) => (
                  <button className="sv-result" key={c.root.id} onClick={() => inspect(c.root.id)}>
                    {ref(c)} · {c.root.title}
                    <small>
                      {c.project} · {c.station?.name} · {c.label}
                    </small>
                    <small>{clock(c.root.updatedAt)} · Fil</small>
                  </button>
                ))}
                {!answer.length && <p>Aucune correspondance dans les sessions accessibles.</p>}
                {answer.length > 0 && (
                  <button
                    onClick={() => send({ action: 'read', ids: answer.map((c) => c.root.id) })}
                  >
                    Marquer ce point comme lu
                  </button>
                )}
                {scope.replies?.map((r) => (
                  <div key={r.at}>
                    <h4>{r.question}</h4>
                    <small>Copilot · {clock(r.at)}</small>
                    <p>{r.text}</p>
                  </div>
                ))}
                {!!scope.replies?.length && (
                  <button onClick={() => send({ action: 'clear' })}>Effacer la conversation</button>
                )}
                <form
                  className="sv-composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                  }}
                >
                  <select
                    aria-label="Mode de réponse"
                    value={model}
                    onChange={(e) => useModel(e.target.value)}
                  >
                    <option value="">Local · sans modèle</option>
                    {projects
                      .filter((p) => p.model)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          Copilot · {p.name}
                        </option>
                      ))}
                  </select>
                  <div className="sv-row">
                    <input
                      placeholder={
                        model ? 'Demander un avis de lecture…' : 'Ouvre le bureau de #42…'
                      }
                      aria-label="Parler au superviseur"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      maxLength={1500}
                    />
                    <button className="sv-primary" aria-label="Envoyer" disabled={!text.trim()}>
                      <Send size={16} />
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
