---
name: "devops-review"
description: "Relire indépendamment le diff CI/CD et ses dépendances, puis écrire le protocole de test manuel hors production sur la version relue."
---

# Relecture et protocole de test

Pars du besoin, du plan et du diff réel ; suis les templates et scripts appelés. Vérifie triggers, conditions, stages, cibles, identités, secrets, état partagé, provenance des artefacts et traitement des erreurs. Cherche les chemins d’échec et de reprise. Les règles de style ne remplacent pas un scénario concret.

Pour chaque problème : fichier/ligne, déclencheur, comportement, conséquence, correction proposée et confiance. Ne lance aucune commande pour confirmer le constat dans ce rôle.

Simule sur le papier au moins le chemin autorisé et l’événement qui devrait l’empêcher. Cherche les conditions applicables en cas d’annulation ou de relance concurrente. Distingue les approbations visibles dans les fichiers des contrôles configurés sur les ressources distantes. Une absence dans le YAML ne suffit pas pour conclure à leur absence effective.

Si plusieurs jobs échouent, distingue la première dépendance en échec des tâches ignorées ou interrompues à sa suite. Relie le constat aux identifiants visibles du build et de l’étape. Une chronologie qui montre une erreur sans son détail ne prouve pas sa cause. Signale la pièce manquante sans inventer de contenu de journal.

Après la revue, prépare [le guide de test](references/test-guide.md) sur le diff effectivement relu. Garde explicites les références inconnues et les étapes manuelles. Un guide prêt n’autorise pas son exécution.

Termine avec exactement un bloc feature-studio-review conforme au contrat hôte : pass si aucune correction n’est nécessaire, sinon changes_requested et findings avec id, severity (info, warning, blocking), message, file/line si connus. Ce verdict ne prouve aucun test.
