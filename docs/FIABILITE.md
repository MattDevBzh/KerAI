# Fiabilité des sessions et de Copilot

Le candidat local du 12 décembre 2026 part du commit `0b999b7` de KerAI 2.7.1. Il conserve le format de stockage 17 et les règles de validation humaine. Le numéro public reste inchangé pendant la qualification.

## Parcours à essayer

| Situation | Action et résultat attendu | Vérification automatisée |
| --- | --- | --- |
| Le terminal et KerAI ne lancent pas le même CLI | Dans les réglages, comparer la cible réelle et la version avec `copilot --no-auto-update --version`. Un protocole incompatible est signalé avant toute tentative de connexion. | [Résolution du CLI](../tests/copilot-path.test.ts) et [adaptateur](../tests/adapter.test.ts) |
| Deux sessions comparables donnent des coûts différents | Dans Consommation, inverser les étapes du scénario parent 1, enfant 2 et étape indépendante 4. Les deux ordres donnent 7 crédits sur trois tentatives. Un filtre sur B donne 2. | [Calculs et unités](../tests/analytics.test.ts) |
| Un binôme utilise deux modèles | Voir 1 crédit pour A, 2 pour B, une seule tentative et une seule approbation au total. Les nombres de tentatives des lignes par modèle ne sont pas additifs. | [Interface Consommation](../tests/ui-usage.spec.ts) |
| Reprendre le travail | Ouvrir le Dashboard, revenir après une modification, choisir une décision. La date de référence est celle de la visite précédente sur le périmètre concerné. Dans « Aller à… », chercher un ticket ou une expression d’un livrable. | [Dashboard](../tests/ui-dashboard.spec.ts) et [recherche](../tests/ui-sessions.spec.ts) |
| Contrôler une tentative | Ouvrir ses tests et ses critères près du bouton de validation. Un test marqué « Réussi au lancement » ne garantit pas l’état actuel des fichiers. Les blocages restent vérifiés par l’hôte. | [Décision](../webview/DecisionChecks.tsx) et [scénarios de session](../tests/ui-sessions.spec.ts) |
| Un fichier de session est altéré | Le chargement normal refuse le projet. Dans les réglages, lire les autres sessions sans activation ni réparation. Sur les 100 fragments du scénario, 99 restent lisibles. | [Stockage](../tests/core-store.test.ts) et [consultation](../tests/ui-projects.spec.ts) |
| Partager un extrait de logs | Cocher deux lignes. Vérifier la portée et le masquage avant d’exporter les deux lignes ou toutes les pages. Relire le fichier avant partage. | [Diagnostic](../tests/ui-diagnostic.spec.ts) et [masquage](../tests/diagnostic.test.ts) |
| Trouver un parcours | Essayer la suggestion locale. Si l’avis Copilot est disponible, vérifier le titre et confirmer son envoi. Un titre modifié invalide la réponse. Seul l’utilisateur choisit le parcours. | [Classification](../tests/starter-decision.test.ts) et [interface](../tests/ui-first-session.spec.ts) |

## Intégration de Copilot

La [matrice](../.github/workflows/ci.yml) teste deux versions précises du CLI, avec profils de test et réponses locales. Le paramètre `tools.programmaticToolCalling` est omis pour le CLI 1.0.122, qui le refuse même à `false`. Sur le CLI 1.0.125, KerAI le désactive explicitement dans les sessions et à la reprise. Le catalogue et les validations de l’hôte restent en vigueur.

L’[essai de lecture](../tests/program-runtime.test.ts) compare une lecture complète, un filtre déterministe et le résultat de `run_program` pour les mêmes quatre entrées synthétiques. Le programme conserve les deux erreurs avec leur fichier et leur ligne. Le refus empêche d’appeler le lecteur. Aucun fichier utilisateur n’est fourni au modèle. Ce test contrôle le protocole, le périmètre et les résultats du programme écrit pour l’essai. Il ne démontre aucun gain de coût, de temps ou de qualité avec un vrai modèle.

Le [test du cycle de vie](../tests/sdk2-runtime.test.ts) relève les métriques cumulées par session avant déconnexion. Les tableaux utilisent les événements de consommation dédupliqués. Additionner les deux sources doublerait les montants. Avec le fournisseur de test, les crédits restent indisponibles.

## Limites et critères de publication

- Confirmer la connexion et les montants avec un compte habilité avant toute conclusion sur une facture réelle. Comparer les suggestions locales et Copilot sur 30 demandes autorisées, avec une référence humaine. Mesurer les abstentions, corrections, durées et coûts.
- Sur cinq tâches de reprise identiques, comparer le temps médian, les mauvais projets ouverts et les retours en arrière. La recherche couvre les sessions actives chargées et les livrables récents. Elle ne constitue pas un index exhaustif des archives.
- La lecture parallèle des fragments est limitée à quatre. Les sauvegardes restent sérialisées. Comparer plusieurs profils avant toute extension de la concurrence.
- Le contrôle d’URL indique le commit annoncé. Pour attester le contenu livré, relier le pipeline producteur, le paquet, son empreinte et le déploiement. Ce rapprochement reste à réaliser lorsque les pipelines diffèrent.
- Exécuter les contrôles multiplateformes sur le commit candidat, vérifier les installateurs et la restauration des onglets et brouillons. La signature de distribution et la notarisation demandent les certificats du propriétaire.
