# KerAI Studio 2.0 — proposition de refonte

Proposition du 7 novembre 2026. Base examinée : **1.39.0**, commit `e0c1b2d2a7c57632a37bb83fbdba2c25eea027d1`. Ce document décrit une direction à choisir ; les fonctions V2 ne sont pas implémentées.

## Le cap

**Un atelier de travail autonome, piloté par les résultats, dont toute l’intelligence passe par GitHub Copilot.**

Matt utilise désormais l’outil au quotidien. Son problème prioritaire est le temps consacré à surveiller les agents et à vérifier leur travail. Il demande une vraie V2 : repenser le produit, son moteur et son interface, avec des fonctions essentielles solides et des fonctions nouvelles qui changent sa manière de travailler.

La promesse proposée : « Je confie plusieurs objectifs à KerAI. Je peux travailler ailleurs. À mon retour, je comprends ce qui a changé, ce qui est vérifié et les décisions qui m’attendent. »

Le travail reste organisé en sessions et dossiers isolés. Le mot *mission* utilisé dans cette proposition désigne une session centrée sur un résultat attendu ; il ne crée pas une couche supplémentaire à gérer.

## Revue de la version actuelle

### Base et contrôles

- Dépôt local initialement propre, sur `main`, au commit `69c6868`.
- Récupération de GitHub et mise à jour sans divergence vers `e0c1b2d`, également tête de `origin/main` au moment du contrôle.
- [Version 1.39.0 publiée](https://github.com/MattDevBzh/KerAI/releases/tag/v1.39.0), le 6 novembre 2026.
- [CI du commit livré](https://github.com/MattDevBzh/KerAI/actions/runs/42171980668) : terminée avec succès.
- Vérifications locales de cette revue : TypeScript et construction réussis ; **62 tests ciblés réussis** dans neuf fichiers ; **20 scénarios d’interface réussis**, portant sur ergonomie, sessions et kits documentaires.
- Inspection visuelle en navigateur des écrans Sessions, Validation, détail d’une session et Dashboard, avec les données de démonstration de la 1.39.0.
- Deux propositions interactives, Focus et Panorama, accompagnent ce plan dans la conversation. Leurs données sont fictives. Les interactions principales ont été vérifiées ; le rendu a été inspecté, avec contrôle d’absence de débordement horizontal en largeur 320 px et inspection desktop à 1 024 px.
- Aucun appel de modèle lancé pour cette revue. La qualité des réponses Copilot réelles et la tenue d’une journée de travail ne sont pas mesurées ici. Le VSIX installé dans le VS Code de Matt n’a pas été remplacé.

Cette revue couvre le produit, les principales frontières d’architecture et quelques parcours. Elle ne prétend pas être une relecture exhaustive de tous les fichiers ni un audit de sécurité.

### Ce qui est déjà acquis

| Existant vérifié | Conséquence pour la V2 |
| --- | --- |
| Brouillons persistants, créer et démarrer, intervention pendant une exécution, arrêt et réorientation | Les conserver comme fonctions de base. |
| Conversation commune, historique des étapes, reprise du mode pair interrompu | Étendre la continuité à la mission entière et à plusieurs sessions. |
| Autopilote, budgets, checkpoints, corrections et arrêts sur stagnation | Construire la délégation sur ces contrôles. |
| Réponse automatique à une unique option explicitement recommandée | Ajouter de vraies règles de décision explicables et révocables. |
| Centre de validation réunissant résultats, critères, tests et changements | Passer à une relation exploitable entre chaque critère, chaque preuve et la révision concernée. |
| Dossier de preuves et provenance, contrôles de fraîcheur | Réutiliser ces fondations ; une nouvelle présentation ne crée pas une nouvelle garantie. |
| Worktrees, points de restauration, relecture Git/PR et livraison | Les intégrer à un moteur de missions concurrentes. |
| Navigation enregistrée, cas métier, captures comparables, liens écran-code | Étendre vers les tests exportables et les campagnes de vérification. |
| Mémoire locale avec source de session, consignes versionnées et compaction explicite | Ajouter recherche transversale, dépendances et détection d’obsolescence. |
| Kits Présentation/Audit, import de documents et six formats d’export | Faire des livrables des objets éditables et vérifiables dans un atelier dédié. |
| QG vivant, thèmes, agents, plein écran et interventions | Conserver cette personnalité en la reliant aux événements utiles. |

### Les limites structurantes

**R1 — Le travail dépend encore du cycle de vie des vues.** `shutdownIfUnused()` ferme le hub quand les dernières vues cockpit/dashboard disparaissent. `StudioService.dispose()` suspend l’autopilote et interrompt la tentative active. Pour un outil utilisé toute la journée, fermer une fenêtre devrait pouvoir simplement fermer une fenêtre. C’est un motif concret pour extraire un moteur local indépendant.

**R2 — L’exécution est structurée autour de réservations assez larges.** Le service possède une tentative active, une opération de workspace et un autopilote ; `StudioHub.globalGuard` bloque certaines opérations lorsqu’un autre projet effectue une opération ou fait tourner son autopilote. Cela protège les fichiers, mais une orchestration de plusieurs missions indépendantes demande des réservations par ressource : dossier, branche, navigateur, port et action de livraison. Il ne suffit pas d’enlever les verrous actuels.

**R3 — L’interface comporte vingt destinations.** Sessions, Relecture, Discussion, Validation, Applications, Livraison et les bibliothèques sont utiles séparément. Le trajet d’une intention jusqu’à sa décision finale traverse toutefois plusieurs surfaces. Sur le détail inspecté en 1280 × 720, les en-têtes, commandes et réglages occupent une grande partie de la hauteur avant le contenu du résultat ; les vérifications sont accessibles dans des détails repliés. C’est un constat ergonomique sur cette configuration, pas un dysfonctionnement de tous les écrans.

**R4 — Le suivi de l’activité ne répond pas complètement à la question « puis-je accepter ce résultat ? ».** Tableau d’avancement, étapes terminées, livrables et tests existent. La V2 doit faire apparaître immédiatement les critères encore non vérifiés, les désaccords entre agents, les preuves devenues anciennes et les changements intervenus depuis la dernière revue. Un agent qui a terminé son tour n’a pas nécessairement atteint l’objectif.

**R5 — La connaissance est encore répartie par type d’écran.** La recherche de navigation retrouve les écrans ; la recherche des sessions inspecte surtout leurs métadonnées ; la mémoire possède sa recherche locale. Il manque une entrée transversale : « retrouve la décision sur l’authentification, les changements qui en découlent et les vérifications encore valables ».

**R6 — La croissance des historiques appelle une autre granularité.** Le stockage est déjà réparti en fichiers de sessions avec empreintes. Néanmoins, `Store.load()` charge les sessions complètes, et `StateEncoder` sérialise les sessions puis retransmet entièrement celles qui ont changé. Les optimisations V1 sont réelles. La V2 doit séparer index léger, détails à la demande, événements et pièces jointes. Ce constat ne prouve pas une lenteur sur le poste de Matt.

**R7 — Certaines responsabilités restent concentrées.** À cette révision : `StudioService.ts` compte 4 486 lignes, `extension.ts` 2 871, `App.tsx` 1 381. Leur taille est un indice de couplage à examiner, pas une preuve de mauvaise qualité. Extraire l’exécution, la supervision, les preuves et les transports rendrait la nouvelle application plus facile à construire sans réécrire les règles métier validées.

## Le produit proposé : KerAI Studio

Une application de bureau dédiée devient le point d’entrée quotidien. VS Code reste le compagnon pour ouvrir une sélection, un fichier, un diff ou un terminal. Les deux surfaces se connectent au même moteur local et aux mêmes missions.

L’application doit rester utile pour coder, corriger, comprendre un projet, auditer, préparer une présentation et produire des documents. Chaque mission porte un objectif, un périmètre, des critères de réussite et des livrables attendus. Les agents et le parcours servent cet objectif ; les modèles restent ceux disponibles dans le compte GitHub Copilot.

Quatre destinations principales proposées :

1. **Aujourd’hui** : décisions en attente, résultats prêts et changements depuis le dernier passage.
2. **Missions** : sessions en cours, préparations, recherche, archives et espaces de travail.
3. **Projets** : code, applications, connaissance et relations utiles à chaque dépôt.
4. **Atelier** : agents, recettes de travail, skills, kits et livrables réutilisables.

La revue des preuves, le navigateur, le diff et la livraison s’ouvrent dans le contexte de la mission. Les réglages et la consommation restent disponibles dans les commandes globales.

## Les blocs à choisir

Les tailles ci-dessous sont relatives : M = chantier contenu ; L = plusieurs composants ; XL = changement d’architecture. Elles ne constituent pas des estimations calendaires. Les blocs se livrent par tranches utilisables.

### A — Application dédiée et moteur persistant · XL · fondation recommandée

**Ce que Matt gagne :** fermer VS Code, retrouver le même travail dans KerAI, ne plus dépendre d’un onglet pour laisser une session avancer.

- Application desktop, notifications regroupées, raccourcis globaux et ouverture directe de projets.
- Moteur local distinct de l’interface, propriétaire des exécutions et de la persistance.
- Compagnon VS Code : envoyer une sélection, ouvrir les changements, rejoindre une mission.
- Connexion unique au Copilot CLI local, catalogue de modèles réellement accessible au compte et diagnostic des capacités.
- Fermeture de l’interface distincte de « mettre en pause » et « arrêter KerAI ».
- Reprise après interruption avec statut explicite des commandes et messages dont l’issue est incertaine.

**Limite à rendre visible :** le moteur travaille tant que le poste est allumé et disponible. Veille, arrêt du poste, coupure réseau ou expiration de connexion demandent une reprise adaptée ; ce n’est pas une exécution dans le cloud.

**Preuve de réussite :** une mission continue après fermeture des interfaces ; le retour affiche exactement sa progression ; un arrêt du moteur interrompt réellement les processus concernés. Les reconnexions ne rejouent aucune action externe incertaine.

### B — Orchestration de plusieurs missions isolées · XL · cœur de la V2

**Ce que Matt gagne :** confier plusieurs objectifs et passer de l’un à l’autre sans gérer manuellement toute la mécanique.

- Un espace isolé par mission ; une identité stable pour le projet, la branche, le dossier et la révision.
- Trois missions indépendantes comme scénario de qualification initial, avec concurrence réglable selon les ressources et limites Copilot constatées.
- Plan de travail sous forme de dépendances : analyses parallèles, écriture isolée, intégration puis vérification commune.
- Un coordinateur propose les changements du plan ; le moteur applique les dépendances et le contrat autorisé.
- Radar de chevauchement : fichiers, zones de code, ports, environnement de test et ressources externes partagés.
- Réaffectation ou reprise d’une seule branche du travail, sans relancer toute l’équipe.

**Nouveauté déterminante :** la coordination porte sur les ressources et les résultats attendus, au-delà de la suite d’agents de la V1.

**Dépendances :** A, journal d’événements et réservations par ressource. Les services externes partagés nécessitent aussi une réservation ou un environnement séparé ; un worktree ne les isole pas à lui seul.

**Preuve de réussite :** trois missions dans des espaces indépendants avancent simultanément ; deux écritures concurrentes dans le même espace sont refusées ; une mission interrompue conserve son dossier de reprise et n’arrête pas les autres.

### C — Délégation explicite et supervision par exception · L · priorité utilisateur

**Ce que Matt gagne :** décider du niveau d’autonomie une fois, puis intervenir quand sa décision apporte quelque chose.

- Un contrat lisible avant le départ : objectif, critères, actions permises, points d’arrêt, limites d’appels et de correction.
- Trois expériences : **ensemble**, **avec jalons**, **délégué**. Elles traduisent des règles effectives ; un changement de libellé ne vaut pas permission.
- Des règles versionnées : conserver les conventions existantes ; demander avant une nouvelle dépendance ; s’arrêter si un contrat public change ; réserver certaines décisions à Matt.
- Question déléguée = réponse retenue, règle utilisée, source et possibilité de rectification. En cas d’ambiguïté, la question revient à Matt.
- Une boîte de décisions partagée entre missions, triée par blocage réel et ancienneté, avec la conséquence de chaque choix.
- « Depuis mon dernier passage » : changements, décisions prises, vérifications, incertitudes et prochaine intervention.
- Détection d’absence de progrès à partir des événements et résultats observés, sans inventer le raisonnement interne du modèle ni un pourcentage de complétion.

**Dépendances :** B pour l’orchestration complète ; une première version peut fonctionner avec A et une seule mission.

**Preuve de réussite :** les règles annoncées correspondent aux actions réellement exécutées ; modifier une règle ne change pas silencieusement un contrat déjà lancé ; toute décision automatique est retraçable. La validation finale et les actions de publication suivent le contrat explicitement choisi.

### D — Salle de validation et preuves vivantes · XL · signature de la V2

**Ce que Matt gagne :** examiner un dossier court et concret avant d’accepter le résultat.

- Matrice **critère → changement → vérification → preuve → révision**.
- États séparés : vérifié, échec, à vérifier, preuve ancienne, déclaration d’agent. Aucun score de confiance global fabriqué.
- Comparaison depuis la dernière revue : nouveaux changements, constats levés, nouveaux problèmes et vérifications à refaire.
- Vue unifiée : résultat, diff, application observée, captures avant/après du même cas et sources techniques.
- Relecteur contradicteur en contexte séparé : il reçoit la demande, les changements et les preuves, puis cherche ce qui manque ou contredit le résultat. Son avis reste une appréciation, même s’il utilise un autre modèle Copilot.
- Relancer seulement les vérifications touchées, en affichant la règle d’impact et les zones dont la couverture reste inconnue.
- Dossier de livraison figé : version examinée, critères, preuves, limites, approbation et liens PR/CI. Toute modification pertinente invalide les éléments concernés.

**Dépendances :** modèle d’événements et de preuves commun. Réutiliser `SessionProofs`, `NativeTestEvidence`, les contrôles de révision et les parcours existants.

**Preuve de réussite :** une preuve au vert devient ancienne si la source concernée change ; une affirmation sans preuve reste non vérifiée ; l’acceptation du dossier désigne précisément la révision examinée.

### E — Mémoire de projet et chronologie explicable · L

**Ce que Matt gagne :** retrouver pourquoi une décision a été prise et reprendre rapidement après plusieurs jours.

- Recherche dans missions, échanges, décisions, résultats, fichiers référencés et preuves.
- Chronologie courte des décisions avec liens vers le contexte original.
- Relations entre une décision, ses fichiers, ses parcours et ses documents ; signalement lorsqu’une source change.
- Proposition de mémoire après une décision utile, avec validation, portée et date de réexamen.
- Préparation de contexte visible : ce qui entre dans la mission, ce qui manque et ce qui a été résumé.
- « Reprendre ici » prépare une nouvelle tentative à partir d’un état connu. Restaurer des fichiers est une action distincte ; cela n’annule pas un email, une publication ou une action distante.

**Approche :** commencer par un index local de texte et de références. Les synthèses s’appuient sur GitHub Copilot et sont lancées de manière explicite ou prévue au contrat. Pas besoin d’un autre fournisseur d’embeddings.

**Preuve de réussite :** une recherche retrouve une décision et son origine ; une note ancienne est signalée avant injection ; les originaux restent accessibles après synthèse.

### F — Atelier de livrables · L · module au choix

**Ce que Matt gagne :** produire et améliorer des livrables directement dans KerAI, au-delà de télécharger le texte d’une étape.

- Documents, plans, diagrammes, présentations et rapports comme objets versionnés.
- Aperçu, annotations, comparaison entre versions et corrections d’une partie seulement.
- Une source factuelle commune pour plusieurs publics : développeur, responsable produit, auditoire de présentation.
- Modèles personnels de rapports et présentations ; rendu local cohérent avec l’aperçu.
- Avertissement lorsqu’une source de code ou de document change après la génération.
- Contrôle du fichier effectivement exporté : pages, coupures, tableaux, références et visuels, en complément du contrôle éditorial.

**Ce qui change par rapport à 1.39 :** les imports et exports sont déjà là ; la V2 apporte édition, mise en page inspectable, versions reliées et mise à jour ciblée. Les visuels peuvent venir de pièces jointes ou de rendus locaux de diagrammes ; aucune dépendance à un fournisseur de génération d’images n’est nécessaire.

**Preuve de réussite :** modifier une section conserve les annotations ailleurs ; l’export correspond à la version affichée ; les écarts éditoriaux et les défauts de rendu sont distingués.

### G — Nouvelle identité et expérience de travail · L · obligatoire pour la V2

**Ce que Matt gagne :** une application agréable, lisible en continu et immédiatement reconnaissable.

- Proposition de nom visible : **KerAI Studio**, à valider ; migration des identifiants techniques séparée du nom affiché.
- Quatre destinations principales, palette de commandes et navigation au clavier.
- Deux dispositions : **Focus**, pour décider et travailler ; **Panorama**, pour suivre plusieurs missions sur grand écran.
- Conversation, résultat et preuves partagent la même mission, avec un volet contextuel ajustable.
- Design system commun : typographie, espacements, états, tableaux, panneaux et composants de décision.
- Thèmes clairs/sombres, contraste élevé, animations réduites et densité réglable.
- QG vivant facultatif relié aux vrais événements : un agent attend une décision, une vérification échoue, un résultat est prêt. La vue calme utilise les mêmes données.
- Les statistiques privilégient le temps de reprise, les interruptions et les corrections après acceptation. Le volume de messages n’est pas un indicateur de valeur.

**Preuve de réussite :** savoir quoi faire en ouvrant l’application ; vérifier une preuve sans perdre sa mission ; garder les mêmes fonctions au clavier et dans une fenêtre étroite.

## Les paris plus loin : à sélectionner

| Code | Proposition | Gain et périmètre nouveau | Condition de lancement |
| --- | --- | --- | --- |
| H | Laboratoire de vérification | Transformer un parcours vérifié en test Playwright exportable, puis exécuter une campagne sur plusieurs cas, comptes de test et tailles d’écran. L’enregistrement/navigation existe déjà ; l’export de tests et les campagnes sont l’extension. | D, données et environnement de test maîtrisés. Une étape manuelle reste explicite. |
| I | Deux solutions en parallèle | Explorer deux implémentations depuis la même base, avec critères et budgets comparables, puis comparer les diffs, résultats et preuves avant choix. | B + D ; coût Copilot annoncé ; intégration du choix suivie de nouvelles vérifications. |
| J | Recettes tirées de l’expérience | Repérer les décisions ou procédures répétées, proposer une recette/skill, puis l’évaluer sur des cas de référence avant de l’activer. | E ; exemples sourcés, validation humaine et possibilité de revenir à la version précédente. |
| K | Vue compagnon | Sur un autre écran, puis éventuellement téléphone : décisions, preuves et intervention courte sur le même moteur. | A + C ; prototype séparé pour l’accès distant, l’authentification et la synchronisation. |

**Premier pari recommandé : H.** Il transforme une fonction forte de KerAI — la navigation reliée au code — en actifs de vérification réutilisables. **I** vient ensuite pour les choix d’architecture ou d’interface qui méritent réellement deux pistes.

## La V2 que je recommande

**A + B + C + D + G**, avec le minimum utile de **E** dès le départ : reprise, recherche et journal des décisions. Le chantier **F**, puis **H**, étend cette base selon la place réelle des documents et des applications web dans les journées de Matt.

Cela représente un changement de produit : nouvelle application, nouveau cycle de vie, vraie coordination de plusieurs missions, délégation contractuelle et validation par critères. La quantité de fonctionnalités livrées n’est pas le critère de passage en 2.0 ; la nouvelle expérience doit fonctionner de bout en bout.

## Architecture cible

```text
KerAI Desktop                       Compagnon VS Code
      └──────────── API locale versionnée ────────────┘
                             │
                    Moteur local KerAI
                             │
       ┌─────────────────────┼──────────────────────┐
 Missions et contrats   Exécutions isolées    Événements et preuves
 Décisions attendues    Réservations          Recherche et documents
       └─────────────────────┼──────────────────────┘
                             │
                 Adaptateur GitHub Copilot
                             │
                  Copilot CLI + Copilot SDK
```

- Conserver TypeScript/React et les règles métier qui ont déjà des tests utiles. Extraire les modules par responsabilité, avec des frontières testables ; le shell desktop se choisit après un prototype Windows/macOS de démarrage, fermeture et reconnexion.
- Un moteur propriétaire des écritures, des événements numérotés, des commandes identifiables et des mises à jour conditionnées à la révision attendue. Plusieurs interfaces restent des clientes du même état.
- Journal d’événements durable et vues de lecture : liste des missions, attention, preuves, contexte. Les historiques et pièces jointes se chargent à la demande. Choisir la technologie de stockage après mesure ; une migration vers une base n’est pas une condition de principe.
- Exécuteurs isolés, arrêt par mission, réservations limitées aux ressources effectivement partagées. Les opérations Git d’intégration et de livraison restent coordonnées.
- Adaptateur Copilot unique avec vérification du couple SDK/CLI et des capacités. Les modèles sont découverts sur le compte. Les intégrations GitHub/Azure DevOps/MCP sont des outils et sources ; elles ne deviennent pas des fournisseurs IA.
- La mémoire V1 explicite reste l’origine du contexte validé. Ne pas activer silencieusement une seconde mémoire fournisseur.

La [documentation officielle du SDK](https://docs.github.com/en/copilot/how-tos/copilot-sdk/troubleshooting/compatibility) décrit sessions, reprise, événements, modèles, permissions et outils. Ses [hooks](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/hooks) permettent de raccorder les contrôles de l’application. Cela rend l’architecture proposée plausible ; ce n’est pas une preuve que toutes les fonctions sont disponibles dans le couple **SDK 1.0.20 / CLI 1.0.102** actuellement utilisé par KerAI. Les API de fork/fleet sont classées expérimentales dans la documentation consultée : elles demandent un prototype distinct. La V2 peut orchestrer des sessions indépendantes sans en faire une dépendance obligatoire.

## Plan de réalisation

| Lot | Résultat utilisable | Conditions de sortie |
| --- | --- | --- |
| 0 — Mesurer et éprouver | Référence V1 sur les usages de Matt ; prototype du moteur hors VS Code et maquette navigable de la salle de validation. | Test de fermeture/reconnexion, arrêt réel, compatibilité Copilot, scénario de trois missions isolées ; décision sur le shell desktop. |
| 1 — Une mission complète | Créer dans KerAI Desktop, travailler via Copilot, fermer la vue, retrouver la mission, lire ses preuves et décider. | Contrat, messages en attente, arrêt et redémarrage conservés ; aucune perte de saisie ni double action. |
| 2 — Plusieurs missions et délégation | Concurrence isolée, réservations, boîte de décisions, règles de délégation et compte rendu du retour. | Scénarios de collision, budget, panne, désaccord et changements de consignes vérifiés. |
| 3 — Vérification intégrée | Matrice des critères, preuves à jour, diff depuis la dernière revue, contre-expertise et dossier de livraison. | Invalidation après changement, environnement/cas rattachés, code non testé clairement signalé. |
| 4 — Usage quotidien et migration | Recherche/reprise, nouvelle navigation, QG relié aux événements, compagnon VS Code, import des sessions V1. | Qualification Windows/macOS et comparaison sur les mêmes tâches que la V1. |
| 5 — Modules choisis | Atelier de livrables et/ou laboratoire de tests ; autres paris en prototypes séparés. | Chaque module démontre un gain réel sur un usage choisi. |

La 2.0 publique correspond aux lots 1 à 4 qualifiés avec le socle choisi. Les préversions peuvent servir quotidiennement dès qu’un parcours complet est fiable. Un calendrier crédible vient après le lot 0 et la sélection des modules.

## Migration et retour possible

1. Lire les données V1 en version 16, inventorier les références et produire une copie de travail V2 dans un emplacement distinct.
2. Conserver sessions, conversations, décisions, critères, preuves, images, parcours, kits, paramètres et personnalisations ; signaler les éléments incompatibles plutôt que les perdre.
3. Désigner un seul moteur propriétaire de chaque session en cours. Une V1 et une V2 ouvertes ne doivent pas reprendre la même exécution simultanément.
4. Garder la copie V1 et un rapport de migration. Un retour à V1 repart de cette copie ; il ne prétend pas convertir automatiquement toutes les nouvelles données V2.
5. Migrer progressivement par projet, puis qualifier sur les historiques réels avec l’accord de Matt.

## Comment savoir si la V2 réussit

Les valeurs suivantes sont des **objectifs proposés**, pas des mesures déjà obtenues.

- Réduire d’au moins **50 % le temps actif de surveillance et de préparation d’une décision**, sur un jeu de tâches comparable à la V1, sans hausse des défauts après acceptation.
- Comprendre une reprise en **moins d’une minute** : objectif, changements, vérifications, incertitudes, prochaine action.
- Chaque critère porte une preuve à jour, un échec ou un statut non vérifié. Toute couverture partielle reste visible.
- Trois missions isolées avancent sans intervention de gestion de fenêtres ; concurrence effective, ressources et quotas sont mesurés.
- Aucun arrêt de l’interface ne perd la mission ; les issues incertaines ne sont pas rejouées aveuglément.
- Naviguer et retrouver une décision dans un historique représentatif, avec une mesure au 95e percentile sur les postes retenus. Fixer les budgets de latence après la référence initiale.
- Tester une correction, une évolution, une relecture, un audit documentaire et une tâche navigateur. Inclure annulation, interruption, compte déconnecté, preuve ancienne et désaccord entre agents.

## Repères dans la base examinée

- Navigation : `webview/Navigation.tsx` ; session : `webview/FeatureDetail.tsx`, `webview/SessionConversation.tsx`, `webview/SessionRecovery.tsx`.
- Attention et validation : `webview/DashboardUI.tsx`, `webview/StudioUI.tsx`, `src/shared/sessionAttention.ts`, `src/core/validation.ts`.
- Cycle de vie : `src/extension.ts` (`shutdownIfUnused`), `src/host/StudioService.ts` (`dispose`, `workspaceAction`), `src/host/StudioHub.ts` (`globalGuard`).
- Autonomie : `src/core/autopilot.ts`, `src/core/questions.ts`, `src/core/correctionLoop.ts`, `src/host/StudioService.ts` (`chooseRecommendedAnswer`).
- Transport et stockage : `src/shared/stateTransfer.ts`, `src/core/store.ts`.
- Connexion Copilot : `src/host/CopilotCliAdapter.ts`, `src/host/NativeCopilot.ts`, `package.json`.
- Contexte et mémoire : `src/core/context.ts`, `src/core/instructions.ts`, `src/shared/evolutions.ts`.
- Documents : `docs/PRESENTATION-AUDIT-KITS.md`, `webview/documentSource.ts`, `src/host/DocumentExport.ts`, `src/host/PdfDocument.ts`.
- Navigation applicative : `docs/features/navigation-documentee/SUIVI-REFONTE-2026-11-04.md` ; flux quotidien : `docs/features/daily-session-flow/UTILISATION.md`.
