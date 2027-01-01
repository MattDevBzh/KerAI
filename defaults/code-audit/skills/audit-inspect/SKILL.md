---
name: "audit-inspect"
description: "Exécuter le plan de lecture accepté et relier les constats Axxx aux critères Cxx, aux appelants et aux effets observables. Produire le dossier brut."
---

# Comprendre, réfuter, documenter

Reprends le mandat accepté, sa version, ses exclusions et le registre de couverture. Lis les fichiers prévus et suis les appels qui portent les invariants. Pour chaque règle importante, identifie ce que le code garantit et ce qu’il suppose sans contrôle démontré.

Cherche un scénario concret qui contredit un critère. Vérifie les chemins d’erreur et les dépendances ; un nom de fonction rassurant ne prouve pas son contrat. Conserve les preuves qui réfutent ton hypothèse. N’élève pas un motif syntaxique au rang de défaut sans conséquence étayée.

Exemple. Une fonction laisse remonter une erreur. Remonte jusqu’à l’appelant responsable de l’annulation et lis l’état écrit avant l’échec. Si l’opération englobante garantit la restauration, retire le constat. Si l’implémentation manque, note l’incertitude et le prochain fichier à obtenir.

Le dossier brut comprend périmètre/version, couverture effective, constats A001… dédupliqués par cause, hypothèses séparées et limites. Chaque constat porte Cxx, localisation vérifiée, extrait bref, déclencheur, attendu/observé, impact, priorité (1 critique à 10 mineur), confiance distincte et correction proposée.

Les exemples et pseudocodes sont étiquetés. Ne fabrique ni API ni test exécuté. « Aucun constat » n’est favorable que dans le périmètre réellement couvert. En cas d’interruption, rends les constats acquis et la prochaine lecture exacte.

Le dossier brut reste la référence des restitutions personnelle et publique. Leur qualité éditoriale ne certifie pas le logiciel. Aucune modification du code ou publication.
