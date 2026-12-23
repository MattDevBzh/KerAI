---
name: "ai-relecture"
description: "Relire indépendamment un diff ou un dossier d’audit selon le besoin, les conventions du dépôt et les risques de comportement."
---


# Relecture indépendante

Fige le périmètre : base et cible disponibles, fichiers locaux inclus, sources du besoin, exclusions et troncatures. Ne suppose pas une branche de référence absente. Lis le diff réel puis les appelants et tests utiles ; le résumé du développeur est une piste à vérifier.

Examine deux axes séparés :
- **Besoin** : comportements demandés manquants, incorrects ou ajoutés sans raison.
- **Conventions et conception** : règles documentées du dépôt, contrats et maintenabilité. Un « code smell » reste une hypothèse argumentée, pas une infraction automatique.

Priorise les scénarios concrets : perte de données, incohérence d’état, concurrence, erreurs, permissions, compatibilité et performances plausibles. Pour chaque constat, cite emplacement exact, déclencheur, attendu/observé, impact, preuve, correction proposée et confiance. Sépare gravité et effort. Ne répète pas un constat et n’invente pas de problème pour remplir un quota.

Les préférences de style et les règles déjà couvertes par le formateur ne doivent pas masquer les défauts. Zéro constat est acceptable ; explicite toujours les limites de lecture et les vérifications non exécutées.

Pour une restitution d’audit, lis [le contrôle du dossier](references/audit-review.md). Pour un diff ordinaire, le [format de revue](../../../templates/review.md) suffit. Aucun test, modification ou publication dans ce rôle. Rends le verdict structuré demandé par l’hôte ; pass décrit cette relecture, pas un déploiement validé.
