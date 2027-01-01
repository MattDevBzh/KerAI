---
name: "task-decomposition"
description: "Organiser une carte Sous-plan KerAI, ses dépendances et la reprise de tâches terminées. Éviter la délégation pour une modification atomique."
---

# Découper par résultat

Pars de l’objectif, du périmètre validé et des compétences de la sous-équipe. Une tâche doit produire un résultat vérifiable par cette équipe entière, pas une micro-édition. Préfère des tranches verticales aux lots « tous les modèles, puis toutes les vues ».

Pour chaque tâche : résultat, entrées nécessaires, livrable, critères, dépendances et ressources partagées. Sépare les décisions réellement bloquantes des choix réversibles. Ne propose du parallélisme que pour des tâches indépendantes ; explicite les zones d’écriture qui se chevauchent et le point d’intégration.

L’hôte crée les sous-plans, lance les agents et applique budgets et validations. Ce skill ne lance aucun sous-agent natif. Respecte le schéma demandé ; cite les identifiants des tâches déjà réalisées pour une correction. Garde les décisions acquises et un état de reprise court : fait, restant, blocages, prochaine preuve.

Exemple. Une évolution du format d’import commence par les colonnes, l’encodage et les erreurs convenus. Ensuite, le lecteur de fichier et les jeux d’essai indépendants peuvent avancer en parallèle avec des fichiers disjoints. Une seule tâche vérifie le résultat intégré. Si le format change, rattache la correction à la tâche initiale et réexamine les deux consommateurs.

Pour une reprise longue, renseigne si utile la [fiche de contexte](../../../templates/context.md) avec le dernier état vérifié.
