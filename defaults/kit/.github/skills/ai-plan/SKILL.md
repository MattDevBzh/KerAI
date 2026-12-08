---
name: "ai-plan"
description: "Clarifier une évolution et préparer un plan vérifiable depuis le dépôt ; à utiliser avant un changement de comportement ou d’architecture."
---


# Du besoin à une tranche réalisable

Lis les consignes applicables, le besoin et un chemin de code représentatif. Une carte .ai/project.md aide si elle existe ; son absence ne bloque pas l’analyse. Recherche toi-même les faits accessibles.

Confronte la demande au comportement actuel. Sépare objectif utilisateur, contraintes, exclusions et hypothèses. Explore les décisions dans leur ordre de dépendance : pose seulement celles qui changent le contrat, avec une recommandation motivée. Réutilise les réponses déjà reçues. Pour une petite modification claire, quelques lignes suffisent ; un changement de données, de concurrence ou d’API exige ses invariants.

Compare la solution existante et une alternative crédible lorsque le compromis est réel. Évite une nouvelle abstraction sans besoin concret. Produis des critères AC01… observables, incluant les erreurs pertinentes, puis des tranches verticales : comportement obtenu, fichiers observés ou nouveaux, contrats, dépendances, vérification et retour arrière applicable.

Rends un seul document de décision et de réalisation avec les questions encore bloquantes. Le plan ne contient pas une réécriture anticipée du code. Si l’étape demande seulement le cadrage, arrête-toi à ce livrable. Dans un parcours, l’accord sur le plan est géré par KerAI ; une hypothèse n’est pas un accord.

Le [format court](../../../templates/plan.md) est une aide, pas une cérémonie obligatoire. Pour une décision à comparer ensemble, utilise un Canvas si cette capacité est offerte.
