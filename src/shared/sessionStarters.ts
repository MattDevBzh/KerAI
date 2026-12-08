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
