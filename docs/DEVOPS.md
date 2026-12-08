# DevOps : du besoin à la livraison

Le groupe **DevOps** contient **Vue d’ensemble**, **Tickets**, **PR** et **Livraison**. La connexion et le dépôt se règlent depuis la vue d’ensemble ou le bouton Configuration. Azure DevOps et GitHub partagent ces quatre écrans. GitHub utilise un jeton stocké dans le coffre de l’application ou la connexion existante de `gh auth login` ; se déconnecter dans KerAI ne déconnecte pas le CLI.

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
