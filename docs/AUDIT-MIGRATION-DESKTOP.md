# Audit et plan de migration de KerAI vers Windows et macOS

État du 2 décembre 2026. Périmètre confirmé par Matt : application autonome, avec édition du code dans un éditeur externe.

Ce document conserve l’audit réalisé avant le développement. L’application décrite par ce plan est maintenant implémentée ; son fonctionnement, sa migration et ses commandes de build sont documentés dans [le guide KerAI Desktop](DESKTOP.md).

**Je recommande Electron avec l’interface React et le moteur TypeScript actuels.** KerAI possède déjà un catalogue de projets, ses sessions, son moteur Copilot et la plupart de ses écrans. La migration consiste surtout à remplacer les services de VS Code, à fiabiliser les processus dans un paquet installé et à reprendre les données existantes.

La première version doit permettre de travailler sans VS Code installé. L’éditeur devient une application que KerAI peut ouvrir à la demande. Les dépôts et les données restent locaux ; un nouveau backend hébergé n’est pas nécessaire.

**L’audit porte sur l’architecture, les dépendances à VS Code et la faisabilité de la migration.** La base examinée est le commit `ce504d9`, avec le manifeste en version `1.42.6` et les modifications locales présentes au début de l’audit : 23 fichiers suivis modifiés et deux fichiers non suivis. Le fichier `docs/VISION-V2.md` préexistant ne constitue pas un périmètre approuvé pour cette migration. Aucun code applicatif n’a été modifié pendant cet audit.

**La réutilisation est favorable, mais le nombre d’imports ne mesure pas à lui seul l’effort.** Trois fichiers de production importent directement `vscode` : `src/extension.ts`, `src/host/WebviewPage.ts` et `src/host/CockpitLauncher.ts`. Le premier concentre toutefois l’assemblage de l’application et beaucoup de commandes sur 3 164 lignes.

| Zone observée | Volume local | Conséquence pour la migration |
| --- | ---: | --- |
| `src/core` | 48 fichiers, 8 337 lignes | Moteur, règles et stockage réutilisables dans Node ; aucune API VS Code importée directement. |
| `src/shared` | 65 fichiers, 7 636 lignes | Types, calculs et contrats réutilisables. |
| `src/host` | 96 fichiers, 29 758 lignes | Services surtout indépendants de VS Code ; chemins de ressources et lancement des processus à adapter. |
| `webview` | 133 fichiers, 56 081 lignes | Interface React existante à conserver ; transport, persistance de la vue et thèmes automatiques à adapter. |
| `src/extension.ts` | 3 164 lignes | Principal travail d’extraction et de remplacement des services de l’hôte. |
| Tests | 115 fichiers Vitest et 50 spécifications UI | Base de vérification importante ; les tests de l’application installée restent à ajouter. |

Comptage des fichiers TypeScript, TSX, JavaScript et CSS dans ces zones, sans dépendances ni fichiers générés. Les volumes incluent les données de démonstration et ne constituent pas une mesure de couverture ou un pourcentage de code portable.

**Les principaux points d’appui sont déjà en place.** [StudioHub](/Users/matthieu/Dev/KerAI/src/host/StudioHub.ts:16) gère plusieurs projets indépendamment des fenêtres de VS Code. [StudioService](/Users/matthieu/Dev/KerAI/src/host/StudioService.ts:312) reçoit le stockage et la décision de confiance en paramètres. Azure DevOps utilise déjà une petite interface [SecretStore](/Users/matthieu/Dev/KerAI/src/host/AzureDevOps.ts:12). Les messages sont validés par [Zod côté hôte](/Users/matthieu/Dev/KerAI/src/host/messages.ts:601). Les verrous, sauvegardes, états interrompus et contrôles de chemins existants doivent suivre la migration.

Le moteur Copilot utilise le SDK et le CLI local via JSON-RPC, avec `useLoggedInUser: true`. Il ne passe pas par la vue Chat de VS Code. Cette séparation rend le portage réaliste, sous réserve de vérifier le lancement et l’authentification depuis les binaires installés. Voir [CopilotCliAdapter](/Users/matthieu/Dev/KerAI/src/host/CopilotCliAdapter.ts:285).

**Les travaux prioritaires sont les suivants.**

| Priorité pour la migration | Constat et preuve | Traitement proposé |
| --- | --- | --- |
| Bloquant | L’assemblage des services, la distribution des messages et les interactions système sont imbriqués dans [extension.ts](/Users/matthieu/Dev/KerAI/src/extension.ts:69). | Extraire un runtime applicatif et des groupes de commandes, puis injecter les services de l’hôte. Garder l’extension fonctionnelle pendant cette extraction. |
| Bloquant | Le [pont React](/Users/matthieu/Dev/KerAI/webview/bridge.ts:34) ne reconnaît que `acquireVsCodeApi`. Sans ce pont, plusieurs fonctions se désactivent et la persistance de la vue disparaît. | Ajouter un transport desktop explicite, conserver le transport VS Code temporairement et isoler le mode démonstration. Tester la même interface avec chacun. |
| Bloquant | Le SDK et le [worker navigateur](/Users/matthieu/Dev/KerAI/src/host/navigation/BrowserSessionManager.ts:146) utilisent des processus Node, des chemins de fichiers et `ELECTRON_RUN_AS_NODE`. | Prouver leur fonctionnement dans un paquet Windows/macOS dès le prototype. Injecter les chemins des ressources et le lanceur de processus. |
| Bloquant | Les données se répartissent entre stockage global, anciens stockages de workspaces, réglages et secrets VS Code. Le [catalogue](/Users/matthieu/Dev/KerAI/src/host/ProjectCatalog.ts:146) peut référencer un ancien `storagePath`. | Prévoir un import versionné, une copie de sauvegarde et une vérification des références. Ne pas se limiter à copier un `state.json`. |
| Bloquant | Les protections de livraison et de restauration consultent les documents non enregistrés de VS Code. Voir [livraison](/Users/matthieu/Dev/KerAI/src/extension.ts:394) et [restauration](/Users/matthieu/Dev/KerAI/src/extension.ts:1859). | Définir un nouveau contrat avec l’éditeur externe : KerAI connaît les fichiers sur disque, pas les modifications encore en mémoire dans l’éditeur. |
| Important | La confiance est fournie par le workspace VS Code ; les processus et fenêtres sont arrêtés selon son cycle de vie. | Confiance explicite par projet, instance unique, moteur partagé entre fenêtres, interruption et reprise explicites. |
| Important | Les tâches de lancement d’application peuvent passer par [vscode.tasks](/Users/matthieu/Dev/KerAI/src/extension.ts:1583). | Proposer des commandes d’application gérées par KerAI. Garder le système existant de commandes de tests approuvées. |
| Important | La chaîne de [build](/Users/matthieu/Dev/KerAI/scripts/build.mjs:5) et de packaging cible le VSIX, et la CI couvre Windows et Ubuntu. | Ajouter des paquets desktop et une validation macOS, y compris sur les artefacts installables. |
| Entretien | Le README annonce `1.42.1` tandis que le manifeste indique `1.42.6`. | Unifier les informations de version et distinguer clairement les canaux extension et desktop pendant la transition. |

**Electron correspond le mieux à la base actuelle.** Son modèle de processus intègre Node et permet de conserver la pile React/TypeScript. Un processus utilitaire peut héberger le moteur séparément des fenêtres. Cette recommandation découle de la structure du dépôt ; elle ne repose pas sur un benchmark de consommation mémoire. [Modèle de processus Electron](https://www.electronjs.org/docs/latest/tutorial/process-model), [processus utilitaires](https://www.electronjs.org/docs/latest/api/utility-process).

| Option | Intérêt pour KerAI | Coût et limite | Avis |
| --- | --- | --- | --- |
| Electron | Continuité avec Node, React, le SDK Copilot et le rendu Chromium actuel. | Runtime embarqué plus volumineux ; mises à jour régulières du framework à assurer. | Choix recommandé pour cette migration. |
| Tauri | Utilisation des WebViews du système et enveloppe native plus légère. | Le moteur Node actuel doit être livré dans un processus séparé ou réécrit ; différences de rendu entre WebView2 et WKWebView à vérifier. | Possible, mais apporte ici une chaîne d’intégration supplémentaire. |
| Réécriture avec une autre pile native | Possibilité de revoir complètement l’interface et les services. | Reprise importante de code et de tests déjà disponibles. | À réserver à un autre objectif produit. |

Tauri documente l’intégration d’un [processus Node séparé](https://v2.tauri.app/learn/sidecar-nodejs/) et ses [moteurs de rendu par plateforme](https://v2.tauri.app/concept/process-model/). La petite taille de l’enveloppe Tauri ne préjuge donc pas de la taille finale de KerAI avec Node et ses outils.

**L’architecture cible conserve un seul propriétaire des sessions.** Les fenêtres affichent les données ; le moteur possède les sessions, les verrous, les permissions et les processus. Fermer puis rouvrir une fenêtre ne doit pas créer un second moteur ou relancer automatiquement une action interrompue.

```mermaid
flowchart TD
  UI[Interface React et dashboard] <-->|Contrat typé et validé| PRE[Pont preload limité]
  PRE <--> MAIN[Electron principal : fenêtres et services système]
  MAIN <-->|Messages internes| ENGINE[Moteur Node supervisé : StudioHub et services]
  ENGINE --> DATA[Sessions et fichiers locaux]
  ENGINE --> CLI[Copilot CLI et outils MCP]
  ENGINE --> GIT[Git et intégrations DevOps]
  ENGINE --> BROWSER[Worker Playwright et navigateur séparé]
  MAIN --> EDITOR[Éditeur externe]
```

Le moteur supervisé peut utiliser `utilityProcess`, après validation du SDK et des workers dans le prototype. Ce mécanisme n’est pas un remplacement automatique du transport stdio de Copilot. Si nécessaire, un lanceur Node dédié sera évalué. Le code actuel dépend de `ELECTRON_RUN_AS_NODE` : désactiver le réglage Electron `RunAsNode` sans adapter ces appels casserait notamment `child_process.fork`. [Documentation des fuses Electron](https://www.electronjs.org/docs/latest/tutorial/fuses).

Les chemins de ressources doivent être injectés : le constructeur actuel de `StudioService` déduit encore le chemin du worker navigateur de la disposition `defaults/../dist/`. Dans le paquet desktop, vérifier les scripts lancés en sous-processus, les dépendances Playwright, les polices et les workers PDF ; placer hors de l’archive ASAR ce qui nécessite un fichier réel. Les données modifiables restent dans les répertoires utilisateur, même si le dossier d’installation est en lecture seule.

Le pont desktop doit exposer des opérations limitées, valider leur schéma et l’identité de la fenêtre émettrice, puis conserver les vérifications métier par projet et par session. Les fenêtres utilisent `contextIsolation`, le sandbox et une CSP restrictive, sans accès direct à Node. Les liens externes sont filtrés ; un rapport, une réponse d’agent ou une page distante ne reçoit pas les privilèges du moteur. [Recommandations Electron](https://www.electronjs.org/docs/latest/tutorial/security/).

Une organisation progressive suffit ; un passage en monorepo n’est pas nécessaire pour commencer :

```text
src/core/                       moteur et stockage existants
src/shared/                     types et contrats existants
src/host/                       services Node existants
src/application/                assemblage et commandes extraits de extension.ts
src/platform/HostServices.ts     services attendus de l’hôte
src/platform/vscode/            adaptateur conservé pendant la transition
src/desktop/                    main, preload, supervision et services desktop
webview/                        React existant avec transports séparés
desktop/                        manifeste et configuration de distribution desktop
```

Le découpage de `StudioService.ts`, qui compte 4 510 lignes, peut ensuite progresser par responsabilité. Il ne faut pas faire dépendre la sortie desktop d’une réécriture préalable de tous ses services. Les contrats et la couche d’assemblage sont la première frontière à extraire.

**Chaque service fourni par VS Code reçoit un remplacement identifié.**

| Service actuel | Remplacement desktop |
| --- | --- |
| Webviews et fenêtre dédiée | Fenêtres Electron, cockpit principal et dashboard détachable. |
| `getConfiguration` et `globalState` | Réglages utilisateur versionnés ; conserver les réglages par projet et expliciter leur priorité. |
| `SecretStorage` | Implémentation de `SecretStore` reposant sur le chiffrement du système et un stockage local protégé. |
| `storageUri` et `globalStorageUri` | Répertoires applicatifs explicites, distincts des ressources installées ; données lourdes et profils navigateur dans un emplacement local approprié. |
| `getState` et `setState` de la webview | Persistance des vues et des brouillons avec contrôle de révision ; un cache d’interface ne devient pas la source des sessions. |
| Sélecteurs, confirmations et notifications | Dialogues de l’application et dialogues système pour les fichiers. |
| Ouverture de fichier, dossier et diff | Ouverture dans l’éditeur configuré ; visualisation des changements en lecture seule dans KerAI. |
| Sélection de code dans l’éditeur | Joindre un fichier et des lignes depuis l’explorateur KerAI, ou coller un extrait avec provenance explicite. |
| Tâches VS Code | Commandes enregistrées avec exécutable, arguments et dossier ; logs et arrêt du processus visibles. |
| Confiance du workspace | Autorisation par racine canonique de projet ; vérifications maintenues au moment de l’action. |
| Canal de sortie et événements de fenêtre | Journal local filtré, état de visibilité, reprise après veille et diagnostic exportable. |
| Lanceur et raccourci ouvrant VS Code | Installation native et lancement direct de KerAI. |

Pour les secrets, `safeStorage` constitue une option intégrée à Electron, à encapsuler dans l’interface existante. Il faut vérifier sa disponibilité, traiter un coffre temporairement inaccessible et ne jamais retomber silencieusement sur du texte en clair. Les garanties de chiffrement diffèrent entre Windows et macOS ; le test doit couvrir l’application signée et sa mise à jour. [Documentation safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage).

**Le fonctionnement avec l’éditeur externe doit être explicite.** Le bouton « Ouvrir dans l’éditeur » cible le dépôt ou le worktree exact de la session, et éventuellement le fichier et la ligne. L’exécutable et les arguments sont configurés séparément, sans concaténer une commande shell à partir du nom des fichiers.

KerAI ne peut pas garantir qu’un éditeur externe n’a aucun buffer modifié. Pour une restauration ou un changement de branche, conserver les contrôles d’empreintes sur disque, l’aperçu, les points de récupération et la confirmation de l’opération ; demander d’enregistrer le travail dans l’éditeur. Les worktrees isolés réduisent les collisions, mais ne permettent pas de détecter ces buffers. Une future intégration d’éditeur pourra améliorer ce point sans devenir un prérequis de l’application.

**La reprise des données doit constituer un lot à part entière.** Le [stockage actuel](/Users/matthieu/Dev/KerAI/src/core/store.ts:580) est en schéma 16, avec un index et des états de sessions séparés. Il gère plusieurs anciennes versions. Garder ce format initialement réduit le nombre de changements simultanés ; une migration vers SQLite pourra être étudiée ensuite si un besoin mesuré le justifie.

| Données | Origine dans le code actuel | Stratégie |
| --- | --- | --- |
| Projets et sessions | Catalogue global ; stockage courant ou ancien `storagePath` de workspace. | Copier les données complètes dans un espace desktop, préserver les identifiants, vérifier les états et les références. |
| Archives, preuves, pièces jointes, checkpoints et navigation | Sous-répertoires des stockages de projets. | Copier avec manifeste et empreintes ; tester la lecture et la restauration sur une copie de dépôt. |
| Discussions, dashboard, quêtes et récompenses | Répertoire global `cockpit`. | Importer avec les mêmes identifiants et relations. |
| Brouillons, disposition, favoris, préférences et déblocages | Fichiers de brouillons, réglages, état global et état des webviews. | Prévoir un export de transition depuis l’extension pour les données exposées seulement par ses API. |
| Agents, skills et workflows personnels | `COPILOT_HOME` ou `~/.copilot`, plus les définitions du dépôt. | Réutiliser leurs emplacements ; préserver les personnalisations et les conventions `.feature-studio`. |
| Authentification Copilot | CLI local et compte déjà connecté. | Vérifier le compte depuis l’application ; proposer de se reconnecter si nécessaire. |
| Jetons Azure DevOps et secrets MCP | `context.secrets`. | Prévoir leur ressaisie dans le coffre desktop ; ne pas supposer que copier le stockage VS Code transfère ces secrets. |
| Profils navigateur | Stockage du projet sur macOS ; répertoire local KerAI distinct sur Windows. | Identifier les profils sans partage concurrent ; tester la conservation sur la même machine et permettre une reconnexion. |
| Dépôts et worktrees | Dossiers de travail ; worktrees créés à côté du dépôt. | Conserver ces dossiers sur la même machine et valider leur appartenance Git. Ne pas les déplacer avec le stockage applicatif. |

Séquence proposée : arrêter les exécutions, produire un export de transition sans secrets, construire un manifeste, copier vers un dossier temporaire, vérifier les données, puis activer le stockage desktop. L’import doit être relançable sans doublons et laisser la source intacte. Tester aussi un ancien stockage, un projet déplacé, un import interrompu et un espace disque insuffisant.

Pendant la bascule, l’extension et l’application ne doivent pas écrire simultanément sur les mêmes projets. Les verrous existants doivent rester compatibles. Le retour à l’extension utilise la sauvegarde précédant la bascule ; ce n’est ni une synchronisation dans les deux sens, ni une annulation des commits et changements de fichiers produits ensuite.

**Le périmètre proposé privilégie la continuité d’usage.** La première version complète reprend les projets, sessions, discussions, agents et kits, modes solo/pair, validations humaines, Git, livraison et PR, preuves et exports, ainsi que la navigation automatisée. Un prototype plus restreint sert seulement à prouver la chaîne d’exécution.

Git et Copilot CLI restent des prérequis ; `gh` demeure nécessaire aux fonctions qui l’utilisent. L’application embarque son runtime, mais l’installation npm de Copilot ou les commandes des projets peuvent conserver leurs propres besoins en Node et autres outils. Un assistant de premier lancement doit diagnostiquer ces dépendances, les chemins, le compte et l’éditeur sélectionné.

Les dépôts locaux sont la cible initiale. Le manifeste actuel déclare une extension de type `workspace`, mais cette déclaration ne prouve pas une compatibilité complète SSH, WSL ou conteneurs. Une application native locale n’hérite pas automatiquement de l’hôte distant VS Code : le support de ces environnements doit être un lot distinct si nécessaire. Aucune synchronisation entre machines n’est incluse dans cette migration.

**Le plan se déroule en six lots vérifiables.** Les durées ci-dessous sont une estimation de charge pour une personne connaissant le dépôt, avec les fonctionnalités actuelles conservées et sans refonte visuelle majeure.

| Lot | Travail et dépendance | Résultat permettant de passer à la suite | Charge estimée |
| --- | --- | --- | ---: |
| 1. Prototype empaqueté | Après stabilisation du point de départ local, créer une entrée desktop minimale avec pont sécurisé et ressources. Tester Copilot, Git et le worker navigateur depuis un paquet sur Windows et macOS. | Lancement depuis le système sans VS Code ; une opération réelle, un arrêt et une réouverture ; aucun processus enfant abandonné après arrêt normal. | 2–3 jours |
| 2. Extraction de l’hôte | Après le prototype, extraire l’assemblage et le routage de `extension.ts`, puis les interfaces de réglages, stockage, secrets, dialogues, ressources et éditeur. | La même logique métier fonctionne derrière l’adaptateur VS Code et un hôte de test ; contrats et permissions conservés. | 4–6 jours |
| 3. Application utilisable | Brancher le cockpit React, les réglages, l’éditeur externe, l’instance unique, le moteur supervisé et la persistance. | Créer un projet et une session, dialoguer, répondre à une permission, arrêter une exécution et reprendre explicitement après redémarrage. | 4–6 jours |
| 4. Import des données | Une fois les chemins de stockage desktop fixés, réaliser l’export de transition, l’import transactionnel et la reconnexion aux services. | Une copie représentative de données existantes retrouve sessions, preuves, brouillons et préférences ; interruption et retour arrière vérifiés. | 3–5 jours |
| 5. Parité fonctionnelle | Compléter Git/PR, navigation, commandes d’application, exports, dashboard, thèmes système et comportements avec l’éditeur externe. | Parcours complets sur Windows et macOS, sans dépendance implicite à VS Code ; différences de comportement documentées dans l’interface. | 5–8 jours |
| 6. Distribution et bascule | Ajouter installateurs, signature, notarisation macOS, mise à jour et vérifications des paquets ; préparer la fin du canal extension. | Installation propre, import, mise à jour depuis la version précédente et conservation des données vérifiés sur les cibles annoncées. | 4–7 jours |

Total de base : **22 à 35 jours de réalisation**. Avec environ 20 % de marge sur le packaging, la migration et les différences système : **26 à 42 jours, soit environ 5 à 9 semaines à temps plein**. Une première version utilisable correspond plutôt à la fin du lot 3, autour de 2 à 3 semaines. Revoir cette estimation après le prototype ; les délais d’accès aux certificats, machines et comptes de signature s’ajoutent au temps de réalisation.

**La distribution fait partie de la définition de « terminé ».** Proposition : Electron avec Vite/esbuild conservés, `electron-builder` pour les paquets et `electron-updater` pour les mises à jour. Les cibles sont un installateur Windows NSIS `.exe` et des paquets macOS `.dmg` avec `.zip` de mise à jour. Cette association est documentée par [electron-builder](https://www.electron.build/v26/docs/features/auto-update/).

Prévoir Windows x64, macOS Apple Silicon et macOS Intel si ce dernier fait partie du support annoncé ; Windows ARM demande sa propre validation. Fixer la version d’Electron et les systèmes minimums dans le lot 1. La CI doit exécuter les contrôles Windows et macOS, puis tester le paquet produit, ses ressources, ses workers et ses dépendances. Une compilation croisée ne remplace pas un lancement sur le système cible.

Conserver le navigateur d’automatisation séparé du Chromium qui affiche l’interface. Le build actuel embarque `playwright-core`, pas un navigateur. La première version doit expliquer comment sélectionner ou installer le navigateur compatible, puis tester ses profils privés et ses processus. La présence d’Electron ne rend pas automatiquement le worker Playwright opérationnel.

Utiliser une identité d’application stable et séparer les canaux de publication extension/desktop : la CI actuelle publie le VSIX depuis `main`. Prévoir des versions desktop de prévalidation avant la bascule. L’installation d’une mise à jour attend la fin ou l’arrêt explicite des exécutions ; conserver une sauvegarde avant toute évolution de format de données.

La signature Windows et la signature/notarisation macOS doivent être prévues tôt, avec leurs identifiants de CI et coûts éventuels. Sur macOS, la signature conditionne aussi le fonctionnement régulier de certaines API système et des mises à jour. [Distribution signée Electron](https://www.electronjs.org/docs/latest/tutorial/code-signing).

**Les critères de réception doivent couvrir les situations quotidiennes.**

- Installer et démarrer depuis Finder ou le menu Démarrer, avec un environnement différent d’un terminal de développement ; diagnostiquer un CLI absent ou déconnecté.
- Importer des données réelles copiées, préserver les worktrees et les pièces jointes, puis relancer l’import sans duplications.
- Réaliser une session solo et une session pair, recevoir les événements progressifs, répondre aux demandes humaines, annuler et reprendre après interruption.
- Ouvrir le bon dépôt ou worktree dans l’éditeur, relire les changements et vérifier les protections avant restauration et livraison.
- Vérifier la connexion Azure DevOps, les secrets MCP, les propositions de PR et leurs confirmations avec des environnements de test adaptés.
- Lancer la navigation, conserver son profil privé, exporter une capture et arrêter les processus ; vérifier également les exports de documents.
- Ouvrir le dashboard sur un second écran, fermer et rouvrir une fenêtre, mettre la machine en veille et vérifier qu’aucune exécution n’est doublée.
- Rejeter les messages IPC invalides, les actions d’une fenêtre non autorisée et les chemins hors du projet ; garder les secrets hors des états et journaux envoyés à l’interface.
- Installer une mise à jour et reprendre les données ; tester le rétablissement de la version précédente avec sa sauvegarde compatible.
- Mesurer démarrage, mémoire et fluidité sur des jeux de sessions représentatifs ; comparer à une référence avant de fixer un objectif chiffré.

**Les vérifications réalisées donnent une base utile, sans valider encore une application desktop.**

| Vérification du 2 décembre 2026 | Résultat |
| --- | --- |
| `npm run typecheck` | Réussi. |
| `npm test` | 105 fichiers réussis, 7 ignorés, 3 en échec ; 1 295 tests réussis, 46 ignorés et 1 test échoué. Deux suites ne pouvaient pas ouvrir leur serveur local dans le bac à sable ; le test de collecte de preuves attendait un Chromium absent. |
| Relance des deux suites de navigation hors du bac à sable | `navigation-browser.test.ts` et `navigation-chromium-inspection.test.ts` : 2 fichiers, 37 tests réussis. Ces nombres recouvrent en partie ceux du premier passage et ne s’additionnent pas directement. |
| Limite restante | Le test Chromium de `quality.test.ts` attend `chromium_headless_shell-1248`, absent du cache local. Le binaire n’a pas été installé pendant l’audit. |
| Autres limites | Les 50 spécifications UI, les tests de chargement dans VS Code et les appels réels Copilot/Azure n’ont pas été relancés. Les suites qui demandent un CLI de test configuré ont été ignorées. Aucun paquet desktop n’existe encore à valider. |

Les tests UI actuels simulent notamment `acquireVsCodeApi` et restent utiles pour les écrans. Ils devront être complétés par des tests du pont desktop et de l’application empaquetée. Le contrôle qualité final de la migration doit porter sur le binaire installé, pas seulement sur le serveur Vite.

**Le premier travail à engager est le lot 1, suivi de l’extraction de l’hôte.** Une fois Copilot, Git et le navigateur prouvés dans le paquet, la migration peut avancer par services et écrans avec une frontière claire et une possibilité de retour à l’extension pendant la transition.
