/** Routes to the actual project catalogue; selecting one never starts an agent. */
export const sessionStarters = [
  {
    id: 'single',
    label: 'Petite modification',
    description:
      'Un agent, un mini-plan à approuver, la modification et ses tests, puis votre validation.',
  },
  {
    id: 'bugfix',
    label: 'Corriger un problème',
    description: 'Diagnostiquer, corriger, tester et relire.',
  },
  {
    id: 'feature',
    label: 'Développer une évolution',
    description: 'Clarifier le besoin, préparer le plan, développer, tester et relire.',
  },
  {
    id: 'quick-change',
    label: 'Petite évolution relue',
    description: 'Un résultat déjà défini, un développeur et un relecteur indépendant.',
  },
  {
    id: 'quality-feature',
    label: 'Évolution avec recette renforcée',
    description: 'Tests fonctionnels, recette visuelle et contre-exemples avec rapports KerAI.',
  },
  {
    id: 'devops',
    label: 'Modifier un pipeline CI/CD',
    description: 'Planifier, modifier localement, relire et vérifier les preuves du test manuel.',
  },
  {
    id: 'code-review',
    label: 'Relire des changements',
    description: 'Une relecture indépendante des modifications existantes.',
  },
  {
    id: 'interface',
    label: 'Créer ou améliorer une interface',
    description: 'Cadrage, design, recette visuelle et relecture indépendante.',
  },
  {
    id: 'documentation',
    label: 'Écrire une documentation',
    description: 'Enquêter, rédiger et faire relire un document sourcé.',
  },
  {
    id: 'presentation',
    label: 'Préparer une présentation',
    description: 'Du document au support et au guide personnel du présentateur.',
  },
  {
    id: 'code-audit',
    label: 'Auditer un projet',
    description: 'Cadrer, planifier, auditer et adapter la restitution à deux publics.',
  },
  {
    id: 'custom',
    label: 'Composer mon équipe',
    description: 'Créer une session vide et choisir les interventions sur sa fiche.',
  },
] as const;

export type SessionStarterId = (typeof sessionStarters)[number]['id'];

export interface StarterDecision {
  starter?: SessionStarterId;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
}

export function availableStarters(
  state: Pick<import('./types').StudioState, 'workflows' | 'agents'>,
) {
  return sessionStarters.filter(
    (c) =>
      c.id !== 'custom' &&
      state.workflows.some(
        (w) =>
          w.id === c.id &&
          w.steps.length &&
          w.steps.every((s) => state.agents.some((a) => a.id === s.agentId)),
      ),
  );
}

/** Deliberately abstain on ambiguous requests. No data leaves the view. */
export function localStarter(title: string): SessionStarterId | undefined {
  const text = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const signals: [SessionStarterId, RegExp][] = [
    ['devops', /\b(pipelines?|ci\/cd|azure pipelines|terraform|bicep|github actions)\b/],
    ['quality-feature', /\b(recette renforcee|contre-exemples?)\b/],
    ['quick-change', /\b(petite modification relue|changement cible relu)\b/],
    ['code-audit', /\b(audit|auditer)\b/],
    ['code-review', /\b(relire|relecture|review|pull request)\b/],
    ['documentation', /\b(documenter|documentation|readme)\b/],
    ['presentation', /\b(presentation|diaporama|slides)\b/],
    ['interface', /\b(maquette|ergonomie|interface|ecran)\b/],
    ['bugfix', /\b(bug|plantage|regression|erreur|crash|bloque|panne)\b/],
    ['single', /\b(libelle|typo|coquille|renommer)\b/],
    ['feature', /\b(fonctionnalite|evolution|module)\b/],
  ];
  const choices = signals.filter(([, test]) => test.test(text));
  return choices.length === 1 ? choices[0][0] : undefined;
}
