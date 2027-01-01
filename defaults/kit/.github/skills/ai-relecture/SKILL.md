---
name: "ai-relecture"
description: "Chercher les défauts démontrables d’un diff ou les incohérences d’un dossier d’audit. Réserver les vérifications de pipeline et de rédaction à leurs spécialistes."
---

# Relecture indépendante

Fige le périmètre : base et cible disponibles, fichiers locaux inclus, sources du besoin, exclusions et troncatures. Ne suppose pas une branche de référence absente. Lis le diff réel puis les appelants et tests utiles ; le résumé du développeur est une piste à vérifier.

Examine deux axes séparés :
- **Besoin** : comportements demandés manquants, incorrects ou ajoutés sans raison.
- **Conventions et conception** : règles documentées du dépôt, contrats et maintenabilité. Un « code smell » reste une hypothèse argumentée, pas une infraction automatique.

Priorise les scénarios concrets : perte de données, incohérence d’état, concurrence, erreurs, permissions, compatibilité et performances plausibles. Pour chaque constat, cite emplacement exact, déclencheur, attendu/observé, impact, preuve, correction proposée et confiance. Sépare gravité et effort. Ne répète pas un constat et n’invente pas de problème pour remplir un quota.

Les préférences de style et les règles déjà couvertes par le formateur ne doivent pas masquer les défauts. Zéro constat est acceptable ; explicite toujours les limites de lecture et les vérifications non exécutées.

Pour une restitution d’audit, lis [le contrôle du dossier](references/audit-review.md). Pour un diff ordinaire, tente de réfuter chaque remarque en remontant un appelant. Si tu suspectes un doublon après double validation, vérifie le verrou local, puis le traitement de la seconde requête et le comportement après échec. Indique lequel de ces chemins est réellement atteignable.

Aucun test, modification ou publication dans ce rôle. Rends le verdict structuré demandé par l’hôte ; pass décrit cette relecture, pas un déploiement validé.

Si tu dois conserver le détail, le modèle de [compte rendu de revue](../../../templates/review.md) est facultatif.
