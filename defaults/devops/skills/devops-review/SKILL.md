---
name: "devops-review"
description: "Relire un diff CI/CD ou IaC et préparer le guide de test hors production à partir de ses effets réels."
---


# Relecture et protocole de test

Pars du besoin, du plan et du diff réel ; suis les templates et scripts appelés. Vérifie triggers, conditions, stages, cibles, identités, secrets, état partagé, provenance des artefacts et traitement des erreurs. Cherche les chemins d’échec et de reprise. Les règles de style ne remplacent pas un scénario concret.

Pour chaque problème : fichier/ligne, déclencheur, comportement, conséquence, correction proposée et confiance. Ne lance aucune commande pour confirmer le constat dans ce rôle.

Après la revue, prépare [le guide de test](references/test-guide.md) sur le diff effectivement relu. Garde explicites les références inconnues et les étapes manuelles. Un guide prêt n’autorise pas son exécution.

Termine avec exactement un bloc feature-studio-review conforme au contrat hôte : pass si aucune correction n’est nécessaire, sinon changes_requested et findings avec id, severity (info, warning, blocking), message, file/line si connus. Ce verdict ne prouve aucun test.
