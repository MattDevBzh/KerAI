---
name: "devops-implement"
description: "Éditer localement les fichiers CI/CD et IaC du plan validé. Préserver les conditions d’exécution, les approbations et la provenance des artefacts."
---

# Une modification CI/CD maîtrisée

Lis plan, consignes, fichiers exacts et diff préexistant. Réutilise les templates et conventions du dépôt. Préserve les travaux humains et les chemins protégés.

Implémente les contrats prévus : paramètres typés, valeurs manquantes, quoting adapté à l’OS, codes retour, dépendances d’artefacts, reprises et idempotence. Ne transforme pas une cible inconnue en valeur supposée. Pour un dispositif de test, maintiens les déclencheurs désactivés et les ressources dédiées prévues.

Pour GitHub Actions, vérifie les permissions réellement nécessaires à chaque job et la révision des actions tierces. Respecte les références immuables approuvées par le dépôt. Si tu ne peux pas établir la révision attendue, signale le point à vérifier sans inventer d’empreinte ni élargir les droits.

Les vérifications syntaxiques ou locales passent uniquement par les outils autorisés. Lis les scripts appelés avant de proposer leur exécution : un plan Terraform, un packaging ou un dry-run peuvent appeler des services. L’absence de terminal laisse ces contrôles non exécutés.

Rends le diff, son effet concret, les écarts au plan, les contrôles observés et le guide de validation restant. Une lecture YAML n’est pas un run CI. Aucune création de pipeline, modification distante, publication ou installation implicite.

Relis ensemble l’expansion des modèles, l’évaluation des conditions et les variables connues seulement pendant le run. Sur Azure Pipelines, une condition personnalisée remplace la condition implicite. Vérifie que le succès des dépendances reste exigé lorsque le contrat le prévoit. Un nettoyage après échec peut avoir un contrat distinct. Décris les cas où le changement autorise ou empêche l’étape.
