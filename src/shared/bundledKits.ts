import type { KitMetadata, KitRef } from './kits';

export interface BundledKitDefinition extends KitMetadata {
  roots: KitRef[];
}

/** Curated entry points; shared specialists are resolved by the dependency graph. */
export const bundledKits: BundledKitDefinition[] = [
  {
    id: 'copilot',
    name: 'Construire et corriger',
    version: '3.0.0',
    description:
      'Choisir entre une petite évolution, un diagnostic, une fonctionnalité ou une revue. Relier chaque résultat à ses tests et à sa version.',
    roots: [
      'workflow:single',
      'workflow:quick-change',
      'workflow:feature',
      'workflow:bugfix',
      'workflow:quality-feature',
      'workflow:code-review',
      'agent:fs-orchestrator',
      'agent:fs-observer',
    ],
  },
  {
    id: 'interface',
    name: 'Interface et expérience',
    version: '3.0.0',
    description:
      'Partir d’une référence, réaliser les états de l’écran puis vérifier l’interaction au clavier et sur plusieurs largeurs.',
    roots: ['workflow:interface', 'agent:fs-navigator'],
  },
  {
    id: 'devops',
    name: 'CI/CD et livraison',
    version: '3.0.0',
    description:
      'Préparer et relire le pipeline, puis contrôler le test manuel sur le bon commit. Préparer séparément la livraison et les PR.',
    roots: [
      'workflow:devops',
      'agent:fs-delivery',
      'agent:fs-devops-pr',
      'agent:fs-devops-pr-admin',
    ],
  },
  {
    id: 'documentation',
    name: 'Documenter et transmettre',
    version: '3.0.0',
    description:
      'Établir les faits, rédiger pour une tâche précise et vérifier que le lecteur peut la mener à terme.',
    roots: ['workflow:documentation'],
  },
  {
    id: 'presentation',
    name: 'Présenter et convaincre',
    version: '3.0.0',
    description:
      'Construire une trame minutée, des diapositives et un guide oral. Contrôler les chiffres et les réponses aux objections.',
    roots: ['workflow:presentation'],
  },
  {
    id: 'code-audit',
    name: 'Auditer et décider',
    version: '3.0.0',
    description:
      'Suivre les contrats dans le code, documenter la couverture et expliquer les mêmes constats à deux publics.',
    roots: ['workflow:code-audit'],
  },
];
