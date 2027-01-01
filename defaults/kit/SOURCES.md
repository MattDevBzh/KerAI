# Références de l’Atelier 3

Les définitions sont rédigées pour le moteur KerAI. La revue par profil et les cas de contrôle figurent dans le guide ATELIER-V3 du dépôt. Aucune instruction distante n’est activée.

- Rôles et méthodes — [GitHub Copilot](https://docs.github.com/en/copilot/concepts/customizations/custom-agents), [Agent Skills](https://agentskills.io/skill-creation/optimizing-descriptions) et [orchestration chez Anthropic](https://www.anthropic.com/research/multi-agent-research-system).
- Réalisation — [Spec Kit](https://github.com/github/spec-kit/blob/main/templates/tasks-template.md), [Google SRE](https://sre.google/sre-book/effective-troubleshooting/) et [revue de code](https://google.github.io/eng-practices/review/reviewer/looking-for.html).
- Interface et tests — [Playwright](https://playwright.dev/docs/test-agents) et [W3C](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum).
- Livraison — [conditions Azure Pipelines](https://learn.microsoft.com/en-us/azure/devops/pipelines/process/conditions), [provenance SLSA](https://slsa.dev/spec/v1.2/provenance) et [préparation des PR](https://docs.github.com/en/pull-requests/concepts/helping-others-review-your-changes).
- Documentation et présentation — [Diátaxis](https://diataxis.fr/start-here/), [Google Technical Writing](https://developers.google.com/tech-writing/two/editing) et [Assertion-Evidence](https://www.assertion-evidence.com/).
- Audit statique — [analyse des contrats chez Trail of Bits](https://github.com/trailofbits/skills/blob/main/plugins/audit-context-building/agents/function-analyzer.md).

# Historique de l’Atelier 2

Revue réalisée le 8 décembre 2026. Les fichiers ci-dessous ont été consultés comme sources, pas activés comme consignes de cette session. Les textes KerAI sont réécrits pour son runtime, ses capacités et ses validations. Aucune collection externe n’est installée automatiquement.

Le périmètre est celui des points d’entrée cités et des méthodes comparées ; ce document ne certifie pas tous les scripts et dépendances de chaque dépôt. Les versions et chemins exacts sont conservés dans le manifeste sources.json.

## obra/superpowers

Révision : 22f0b463e7a5e579904dd6211a520321035526f7.

Diagnostic causal et preuves avant conclusion.

Procédures rendues proportionnées ; pas de re-test à chaque message ni de restauration forcée du travail.

- [skills/systematic-debugging/SKILL.md](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/systematic-debugging/SKILL.md)
- [skills/verification-before-completion/SKILL.md](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/verification-before-completion/SKILL.md)

## anthropics/skills

Révision : c82f95bc9d46711013adb11f692bcd915f559ce0.

Direction visuelle intentionnelle, états réels et inspection du rendu.

Aucun script Office ni dépendance amont importé ; exports KerAI et limites visuelles explicites.

- [skills/frontend-design/SKILL.md](https://github.com/anthropics/skills/blob/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/frontend-design/SKILL.md)
- [skills/pptx/SKILL.md](https://github.com/anthropics/skills/blob/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/pptx/SKILL.md)

## github/awesome-copilot

Révision : ddc1b0bf3722e2e08edf8178bf9a53b7b72f3268.

Arbitrages de conception et pragmatisme.

Pas de persona de célébrité, de publication automatique d’issue ni de catalogue d’outils générique.

- [agents/principal-software-engineer.agent.md](https://github.com/github/awesome-copilot/blob/ddc1b0bf3722e2e08edf8178bf9a53b7b72f3268/agents/principal-software-engineer.agent.md)

## microsoft/azure-skills

Révision : 2863dac2d3dfe067dfa7cee58fc202dc2044fe16.

Contrôles Azure ciblés, identité/rôle/scope et séparation aperçu/application.

Adaptation existante conservée sous MIT ; orchestration azure-prepare/deploy et scripts amont non importés.

- [skills/azure-validate/SKILL.md](https://github.com/microsoft/azure-skills/blob/2863dac2d3dfe067dfa7cee58fc202dc2044fe16/skills/azure-validate/SKILL.md)

## trailofbits/skills

Révision : 149d7b21f4067765b82e67029730b42d228ef4b4.

Comprendre invariants, hypothèses non garanties et chaînes d’appels avant les constats.

Pas de plugin de sous-agents ni de prétention à un scan de vulnérabilités complet.

- [plugins/audit-context-building/skills/audit-context-building/SKILL.md](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/audit-context-building/skills/audit-context-building/SKILL.md)

## vercel-labs/agent-skills

Révision : 5a37a6329fbad3666c3207392a6a7c0110e92efb.

Éviter cascades, coût inutile et état dérivé ; mesurer le rendu.

Pas de 70 règles chargées globalement ; les règles Next.js restent hors des webviews génériques.

- [skills/react-best-practices/SKILL.md](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/react-best-practices/SKILL.md)

## addyosmani/agent-skills

Révision : 57d90c8b288b6d87787e6451f24af6e095ef4488.

Référence mesurée, profilage, variance et comparaison dans les mêmes conditions.

Pas de budget universel arbitraire ou de rollback du travail humain.

- [skills/performance-optimization/SKILL.md](https://github.com/addyosmani/agent-skills/blob/57d90c8b288b6d87787e6451f24af6e095ef4488/skills/performance-optimization/SKILL.md)

## mattpocock/skills

Révision : b2fb44151ea2afdfc7a15b5928eff495285e2dc4.

Revue besoin/conventions, tests aux frontières publiques et décisions dans leur ordre de dépendance.

Pas d’interview exhaustive obligatoire, de tracker imposé ni de délégation native.

- [skills/engineering/code-review/SKILL.md](https://github.com/mattpocock/skills/blob/b2fb44151ea2afdfc7a15b5928eff495285e2dc4/skills/engineering/code-review/SKILL.md)
- [skills/engineering/tdd/SKILL.md](https://github.com/mattpocock/skills/blob/b2fb44151ea2afdfc7a15b5928eff495285e2dc4/skills/engineering/tdd/SKILL.md)
- [skills/productivity/grilling/SKILL.md](https://github.com/mattpocock/skills/blob/b2fb44151ea2afdfc7a15b5928eff495285e2dc4/skills/productivity/grilling/SKILL.md)

## wshobson/agents

Révision : e66c24f24d475dff3d34cc3042038b4003ced44e.

Hypothèses confirmables et réfutables, chaîne causale, preuves contraires.

Pas de modèle Opus imposé, d’outils de messagerie d’équipe ou de confiance chiffrée artificielle.

- [plugins/agent-teams/agents/team-debugger.md](https://github.com/wshobson/agents/blob/e66c24f24d475dff3d34cc3042038b4003ced44e/plugins/agent-teams/agents/team-debugger.md)

## addyosmani/web-quality-skills

Révision : afa8da942115f2961fdbfa80807ea0b232ff6c00.

Parcours réels, accessibilité manuelle et automatique, distinction score/expérience.

Pas de Lighthouse ou Chrome DevTools MCP installé silencieusement ; SEO seulement si pertinent.

- [skills/web-quality-audit/SKILL.md](https://github.com/addyosmani/web-quality-skills/blob/afa8da942115f2961fdbfa80807ea0b232ff6c00/skills/web-quality-audit/SKILL.md)

## steipete/agent-scripts

Révision : e060719f310c9b519d3956f2dab009e1fc8902f3.

Déduplication et descriptions précises ; distinguer inventaire disponible et réellement chargé.

Pas de lecture des journaux personnels ni d’installation des outils de maintenance Mac.

- [skills/skill-cleaner/SKILL.md](https://github.com/steipete/agent-scripts/blob/e060719f310c9b519d3956f2dab009e1fc8902f3/skills/skill-cleaner/SKILL.md)

## mitsuhiko/agent-stuff

Révision : 0865c849befd2021490679f96a8dee58c84ac857.

Références versionnées et travail isolé des sources de référence.

Cache global et script checkout non importés : KerAI possède déjà ses workspaces et ses lecteurs.

- [skills/librarian/SKILL.md](https://github.com/mitsuhiko/agent-stuff/blob/0865c849befd2021490679f96a8dee58c84ac857/skills/librarian/SKILL.md)

## VoltAgent/awesome-claude-code-subagents

Révision : ed74d115b7fb7026a22a4f816a8e3250f425e3b4.

Comparaison des responsabilités revue/qualité/architecture.

Profil générique non importé : outils d’écriture pour une revue, seuils universels et longue checklist sans contrat KerAI.

- [categories/04-quality-security/code-reviewer.md](https://github.com/VoltAgent/awesome-claude-code-subagents/blob/ed74d115b7fb7026a22a4f816a8e3250f425e3b4/categories/04-quality-security/code-reviewer.md)

## affaan-m/ECC

Révision : 4adeee6732a12d1540f49a4d50a38ce8c97f9a53.

Critères de capacité/régression et séparation des contrôles déterministes de la qualité des réponses.

Aucun hook ni auto-apprentissage importé ; les tests du moteur ne deviennent pas un score de qualité du modèle.

- [agents/planner.md](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/agents/planner.md)
- [skills/eval-harness/SKILL.md](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/skills/eval-harness/SKILL.md)

## Licence et adaptation

Les nouvelles instructions sont des textes originaux du projet KerAI sous sa licence MIT ; aucune bibliothèque de scripts tierce n’est copiée. L’adaptation Microsoft déjà distribuée garde sa licence MIT, ses sources originelles et le commit amont comparé. Les références documentaires ne constituent pas une copie de leurs implémentations.

La qualité comparative des réponses de modèles n’est pas déduite des noms des auteurs, de leurs étoiles GitHub ou des vérifications structurelles du catalogue.
