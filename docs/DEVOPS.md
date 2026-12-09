# DevOps : du besoin à la livraison

Le groupe **DevOps** contient **Vue d’ensemble**, **Tickets**, **PR**, **Pipelines**, **Production**, **À ton attention** et **Livraison**. La connexion et le dépôt se règlent depuis la vue d’ensemble ou le bouton Configuration. Azure DevOps et GitHub partagent les tickets, PR et la livraison ; les trois nouveaux écrans de suivi utilisent Azure DevOps Services / Azure Repos Git. GitHub utilise un jeton stocké dans le coffre de l’application ou la connexion existante de `gh auth login` ; se déconnecter dans KerAI ne déconnecte pas le CLI.

## Lot 1 — suivre et débloquer le travail

### Pipelines

Choisis un pipeline et une exécution. La liste se charge par pages de 20 ; le filtre de texte et le filtre d’état portent sur les résultats déjà reçus. Le détail réunit les étapes, durées, problèmes signalés, tests en échec, noms des artefacts et tickets associés. La référence de comparaison est un succès terminé avant le début de l’exécution consultée, sur la même branche et le même pipeline.

Les journaux sont chargés à la demande : 500 lignes au maximum, extraits limités à 100 000 caractères, avec navigation dans les lignes. Le jeton utilisé pour Azure et les motifs sensibles connus sont masqués ; cela ne garantit pas la détection de tous les secrets qu’un pipeline aurait écrits. Les journaux ne sont pas conservés dans les préférences. Relis le contexte proposé avant de créer une session de diagnostic : l’extrait consulté peut y être inclus. La création ne lance aucun agent.

Les détails de tests sont limités à 20 campagnes et, pour les échecs, cinq campagnes de 100 résultats chacune. Les données manquantes et accès partiels sont signalés. Les tests sans correspondance avec le build sont écartés. Le compteur « non réussis » est un agrégat des campagnes ; le détail distingue les résultats Failed, Error, Timeout et Aborted.

### Blocages des PR

Dans la fiche PR, **Vérifier les blocages** lit les politiques Azure, les avis obligatoires, le statut de brouillon et les conflits. Chaque ligne mène à l’action ou à la validation dans Azure. Un build de politique peut valider le commit source ou le commit de fusion calculé par Azure. Une PR ou cible modifiée pendant la lecture impose une nouvelle lecture. Une évaluation absente, périmée ou inaccessible reste inconnue ou en attente ; « aucun blocage constaté » n’accorde aucune permission de fusion et ne remplace pas l’évaluation finale d’Azure.

### Jusqu’en production

Depuis un ticket, **Suivre jusqu’en production**, ou le numéro saisi dans l’écran Production, retrouve les sessions locales associées, jusqu’à dix PR liées du dépôt et les builds associés parmi les 20 dernières exécutions. Une association ticket / build est une information de traçabilité, pas une preuve que tous les changements du ticket sont inclus.

Sélectionne un environnement YAML du projet pour consulter son historique par pages de 20. Seules les étapes reliées à un build du dépôt configuré sont présentées ; les sources étrangères, absentes ou inaccessibles sont signalées. Le résultat de chaque étape reste distinct du résultat global du build. Les releases classiques ne sont pas couvertes.

**Configurer la vérification** enregistre, pour le dépôt et l’environnement, l’URL HTTPS d’un JSON de version et les chemins des champs de commit et de version. Exemple : `sourceCommit`, `version`, ou `build.commit`. **Comparer à l’application** compare le commit complet du build sélectionné avec celui annoncé par ce point de contrôle. Aucun jeton Azure, cookie ni identifiant n’est envoyé ; les redirections ne sont pas suivies. La réponse est bornée à 128 ko et dix secondes.

Trois faits restent séparés : association du ticket, déploiement déclaré par Azure, commit annoncé par l’application. Un pipeline de déploiement peut consommer un artefact provenant d’un autre build : le commit de son propre dépôt ne prouve alors pas celui de l’artefact. Cette version ne résout pas la provenance des artefacts entre pipelines. La comparaison HTTPS ne vérifie ni toutes les instances, ni les assets chargés dans un navigateur, ni les comportements métier.

### À ton attention

La boîte de réception concerne le compte connecté et le dépôt sélectionné : PR demandant une revue directe, modifications demandées ou dernier commentaire d’un autre auteur sur tes PR actives, builds en échec/partiels demandés pour ton compte ou sur tes branches de PR actives. Les revues héritées uniquement d’un groupe ne sont pas développées en membres. Les limites de lecture sont affichées, notamment dix PR personnelles pour le suivi des discussions et les 20 derniers builds.

Marque les éléments lus/non lus ou reporte-les d’une heure. Les préférences sont conservées par dépôt ; un contenu changé redevient non lu. Les événements disparus des données reçues ne sont pas archivés. Le rafraîchissement automatique s’effectue au plus chaque minute quand l’écran est ouvert et visible, sans collecte dans une application fermée ; il peut être désactivé sur l’écran. Le badge du menu reflète la dernière collecte. Ouvre le build, les blocages de PR, Azure ou une session liée depuis chaque élément.

### Accès et périmètre

Ces nouveaux parcours utilisent des lectures Azure. Les droits Code, Build, Test et d’accès aux environnements doivent être disponibles selon les écrans. Les erreurs 401/403 et les lectures partielles sont affichées. Les requêtes d’une collecte d’opérations sont limitées dans le temps. Les lectures n’acquièrent pas le verrou de mutation du dépôt et peuvent fonctionner pendant une session d’agent ; les commandes existantes d’écriture restent soumises à leurs validations.

## Backlog et critères — lot 2

**Backlog** affiche les parents/enfants et les dépendances du projet. La vue initiale charge les 200 tickets les plus récemment modifiés ; **Explorer toute la famille** suit parents et enfants dans la limite de 200 éléments et cinq collectes. Les relations hors de la vue gardent leur numéro. Les liens externes et les tickets hors du projet ne sont pas suivis. Le détail d’un ticket propose aussi **Backlog et critères**.

Dans **Découper**, **Proposer depuis les critères** prépare jusqu’à dix enfants modifiables. Tu peux aussi préparer une session de cadrage avec un agent, puis reprendre sa proposition dans le formulaire. Choisis les types disponibles dans ton projet, les titres, descriptions, critères et dépendances envers les propositions précédentes. **Vérifier et préparer l’aperçu** fait valider les champs par Azure sans créer de ticket ; **Confirmer la création dans Azure** ouvre la confirmation détaillée. Le parent est relu avant et après cette confirmation. Les règles Azure et les droits Work Items en écriture s’appliquent : un type avec champs obligatoires supplémentaires peut refuser l’aperçu et nécessiter une création dans Azure.

Si le type ne possède pas de champ dédié aux critères, KerAI les conserve dans une rubrique « Critères d’acceptation » en fin de description. La grille de preuves relit également cette rubrique et indique cette provenance. Le champ dédié garde la priorité lorsqu’il est renseigné.

Chaque enfant est créé avec son lien parent et, si demandé, son prédécesseur. Le lot n’est pas transactionnel : son journal conserve les IDs confirmés après chaque création. Un lot déjà tenté ne peut pas être rejoué. Après une interruption ou une réponse perdue, vérifie Azure avant de préparer uniquement les éléments manquants. Les journaux persistent au redémarrage, jusqu’à 100 lots tentés ; aucun nettoyage automatique ne supprime ces reçus.

Dans **Critères & preuves**, la grille reprend les lignes non vides des critères Azure (100 au maximum). Relie des tests, captures ou validations provenant des sessions associées à ce ticket, ouvre leur dossier pour contrôler les sources, puis consigne une décision humaine accompagnée d’un constat. Une validation manuelle sans fichier est également possible et indiquée comme telle. La sélection d’un test réussi ne valide jamais le critère à elle seule. Les tests et captures navigateur non contrôlés dans leur dossier restent à revérifier ; les images jointes restent des observations à examiner manuellement.

Les revues sont conservées dans KerAI par projet Azure, indépendamment du dépôt. **Actualiser les preuves** relit les critères et les sources : critère modifié, preuve absente, résultat changé, incomplet ou périmé imposent une nouvelle revue. Les critères retirés conservent leurs anciennes revues à part. Cette grille locale ne publie pas ses verdicts dans Azure et n’affirme pas que tous les tests de l’application ou la recette métier sont passés.

### Deux affichages des pipelines

**Exécutions** reste l’affichage par défaut. **Par pipeline** présente chaque définition avec la dernière exécution renvoyée par Azure, son état, sa branche et sa date ; clique sur la ligne pour ouvrir l’historique paginé. L’absence de dernière exécution accessible reste explicite. La liste ne déduit pas le dernier état à partir de la seule page globale des builds.

Clique sur n’importe quelle étape de progression pour ouvrir son détail : statut, horaires, erreurs, parent et sous-étapes. Les journaux, lorsqu’ils existent, se chargent dans cette fenêtre avec navigation par blocs de 500 lignes et bouton de nouvelle lecture. Une étape sans journal affiche ses informations et ses sous-étapes.

La préparation de versions automatisée (proposition 7) et les onglets détachables restent hors de ces deux lots.

## Retrouver et clarifier les tickets

La recherche distante combine texte ou numéro, assignation, types, états et tags. Plusieurs types ou états sont des alternatives ; une sélection vide signifie tous. Les résultats se chargent par pages de 50. Le tri s’applique aux résultats déjà chargés. Vingt vues nommées peuvent être conservées par projet dans les préférences de la fenêtre.

**Détail** affiche le contenu, les commentaires et les relations disponibles. **Clarifier le besoin avec un agent** prépare une demande modifiable comprenant critères, informations manquantes, dépendances et découpage. La session créée attend le choix des agents et le lancement habituel.

**Proposer une mise à jour** permet de reprendre une proposition validée, comparer avant/après, puis demander sa publication. Le host présente une confirmation. Azure vérifie atomiquement la révision du ticket ; GitHub relit le contenu juste avant l’écriture, sans verrou atomique fourni par cette intégration. Une modification détectée impose de recharger. Les champs modifiés sont envoyés en texte ; les champs inchangés conservent leur contenu distant. Les critères GitHub se rédigent dans le corps de l’issue.

## Relire les PR

**Mes PR**, **À relire** et **Toutes les PR** interrogent le fournisseur, avec état et pagination. La recherche textuelle filtre seulement la page reçue. Le détail rassemble branches, description, contrôles et discussions. Un contrôle n’est affiché réussi que si son commit correspond au commit consulté de la PR ; une lecture partielle est signalée.

Une URL de PR permet de préparer une relecture. Dans le détail, **Analyser les contrôles avec un agent** prépare un diagnostic ; sélectionner des remarques puis **Préparer la correction** prépare une session dont la demande reste éditable. Le choix du parcours, la validation humaine et le lancement restent ceux des sessions KerAI. La réponse à la PR est rédigée séparément, relue et confirmée avant envoi ; son commit est revérifié.

## Préparer la livraison

Les trois étapes restent distinctes : commit local, publication de la branche et création de PR. Le diff peut être parcouru fichier par fichier. Le guide de livraison explique le parcours ; ce guide local n’est pas une conversation avec un agent. La rédaction de PR avec l’agent choisi reste disponible.

Le **dossier de livraison** rassemble les observations disponibles : session, tickets associés, HEAD local, PR, tests enregistrés et contrôles consultés. **Conserver cette lecture** sauvegarde une copie datée. Un changement de contexte local indique qu’elle doit être refaite. Une empreinte locale inchangée n’établit ni l’état distant actuel, ni une fusion, ni une mise en production.

## Périmètre et limites

- GitHub.com uniquement pour cette intégration ; pas de GitHub Enterprise Server. Les labels remplacent les tags, les zones et itérations restent propres à Azure.
- Les recherches GitHub sont limitées par son API à 1 000 résultats. Les détails de PR lisent jusqu’à 100 éléments par catégorie (contrôles, discussions, commentaires de code, synthèses de revue) ; les limites et accès partiels sont signalés.
- La sélection de relecteurs GitHub porte sur les 100 premiers collaborateurs retournés. Les règles de relecteurs obligatoires se règlent dans GitHub.
- Le kit d’inspection Azure Build/Test et la publication d’annotations de code par l’administration avancée de PR restent propres à Azure DevOps. Les discussions, diagnostics et réponses générales sont communs aux deux fournisseurs.
- Les onglets internes et fenêtres détachables sont une évolution distincte, absente de cette version.

## Retour de la revue

Les principaux problèmes observés étaient la duplication des listes dans la vue d’ensemble, des filtres trop hauts, des actions par icônes difficiles à identifier, des boutons de détail hors écran et un diff monolithique. La nouvelle hiérarchie donne la priorité aux objets de travail et aux actions ; les paramètres et explications s’ouvrent à la demande. Les variantes étroites et les états vide, partiel, indisponible et périmé font partie des parcours vérifiés.
