import type { KitMetadata, KitRef } from './kits';

export interface BundledKitDefinition extends KitMetadata {
  roots: KitRef[];
}

/** Curated entry points; shared specialists are resolved by the dependency graph. */
export const bundledKits: BundledKitDefinition[] = [
  {
    id: 'copilot',
    name: 'Construire et corriger',
    version: '2.0.0',
    description:
      'Du petit changement à la feature vérifiée : diagnostic, réalisation, tests et regard indépendant.',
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
    version: '2.0.0',
    description:
      'Une direction visuelle, des états utiles, une interface accessible et une recette réelle.',
    roots: ['workflow:interface', 'agent:fs-navigator'],
  },
  {
    id: 'devops',
    name: 'CI/CD et livraison',
    version: '2.0.0',
    description:
      'Quatre spécialistes pour les pipelines et leurs preuves, avec les profils de livraison et de PR.',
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
    version: '2.0.0',
    description:
      'Des sources au document : un rédacteur conserve le fil, un éditeur contrôle les faits et la clarté.',
    roots: ['workflow:documentation'],
  },
  {
    id: 'presentation',
    name: 'Présenter et convaincre',
    version: '2.0.0',
    description:
      'Une trame sourcée, un support projeté, un guide personnel et leur contrôle croisé.',
    roots: ['workflow:presentation'],
  },
  {
    id: 'code-audit',
    name: 'Auditer et décider',
    version: '2.0.0',
    description:
      'Un audit traçable, deux restitutions adaptées et une revue indépendante des constats.',
    roots: ['workflow:code-audit'],
  },
];
