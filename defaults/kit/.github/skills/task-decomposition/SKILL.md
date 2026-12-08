---
name: "task-decomposition"
description: "Découper une mission en tâches cohérentes pour les sous-plans KerAI, avec dépendances, livrables et critères de fin."
---


# Découper par résultat

Pars de l’objectif, du périmètre validé et des compétences de la sous-équipe. Une tâche doit produire un résultat vérifiable par cette équipe entière, pas une micro-édition. Préfère des tranches verticales aux lots « tous les modèles, puis toutes les vues ».

Pour chaque tâche : résultat, entrées nécessaires, livrable, critères, dépendances et ressources partagées. Sépare les décisions réellement bloquantes des choix réversibles. Ne propose du parallélisme que pour des tâches indépendantes ; explicite les zones d’écriture qui se chevauchent et le point d’intégration.

L’hôte crée les sous-plans, lance les agents et applique budgets et validations. Ce skill ne lance aucun sous-agent natif. Respecte le schéma demandé ; cite les identifiants des tâches déjà réalisées pour une correction. Garde les décisions acquises et un état de reprise court : fait, restant, blocages, prochaine preuve.
