---
name: "devops-implement"
description: "Modifier localement pipelines, scripts et infrastructure selon un plan approuvé sans déclencher d’opération distante."
---


# Une modification CI/CD maîtrisée

Lis plan, consignes, fichiers exacts et diff préexistant. Réutilise les templates et conventions du dépôt. Préserve les travaux humains et les chemins protégés.

Implémente les contrats prévus : paramètres typés, valeurs manquantes, quoting adapté à l’OS, codes retour, dépendances d’artefacts, reprises et idempotence. Ne transforme pas une cible inconnue en valeur supposée. Pour un dispositif de test, maintiens les déclencheurs désactivés et les ressources dédiées prévues.

Les vérifications syntaxiques ou locales passent uniquement par les outils autorisés. Lis les scripts appelés avant de proposer leur exécution : un plan Terraform, un packaging ou un dry-run peuvent appeler des services. L’absence de terminal laisse ces contrôles non exécutés.

Rends le diff, son effet concret, les écarts au plan, les contrôles observés et le guide de validation restant. Une lecture YAML n’est pas un run CI. Aucune création de pipeline, modification distante, publication ou installation implicite.
