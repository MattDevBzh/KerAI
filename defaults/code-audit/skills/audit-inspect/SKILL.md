---
name: "audit-inspect"
description: "Auditer les contrats et chemins de code dans le périmètre convenu, avec preuves, couverture et constats actionnables."
---


# Comprendre, réfuter, documenter

Applique le [contrat d’audit](../audit-method/SKILL.md). Lis les fichiers prévus et suis les appels qui portent les invariants. Pour chaque règle importante, identifie ce que le code garantit et ce qu’il suppose sans contrôle démontré.

Cherche un scénario concret qui contredit un critère. Vérifie les chemins d’erreur et les dépendances ; un nom de fonction rassurant ne prouve pas son contrat. Conserve les preuves qui réfutent ton hypothèse. N’élève pas un motif syntaxique au rang de défaut sans conséquence étayée.

Le dossier brut comprend périmètre/version, couverture effective, constats A001… dédupliqués par cause, hypothèses séparées et limites. Chaque constat porte Cxx, localisation vérifiée, extrait bref, déclencheur, attendu/observé, impact, priorité (1 critique à 10 mineur), confiance distincte et correction proposée.

Les exemples et pseudocodes sont étiquetés. Ne fabrique ni API ni test exécuté. « Aucun constat » n’est favorable que dans le périmètre réellement couvert. En cas d’interruption, rends les constats acquis et la prochaine lecture exacte.

Le dossier brut reste la référence des restitutions personnelle et publique. Leur qualité éditoriale ne certifie pas le logiciel. Aucune modification du code ou publication.
