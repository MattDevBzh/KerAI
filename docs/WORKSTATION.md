# Poste de dev

Le menu **Applications → Poste de dev** réunit les projets de la machine, leurs commandes et les conteneurs Docker ou Podman. Sa sélection reste indépendante du projet actif dans les sessions.

## Mes projets

Ajoute plusieurs dossiers à la fois. Ils rejoignent le catalogue existant, sans copie ni déplacement. Favoris, tags et recherche permettent de retrouver un dépôt par son nom, son chemin ou sa branche. Les projets masqués du catalogue restent masqués ici. Le statut Git décrit la copie locale et ne fait aucun fetch.

Sur chaque carte :

- **Ouvrir le code** utilise l’éditeur configuré dans KerAI ; les réglages du projet permettent de préférer **VS Code** ou **Visual Studio**.
- **Git Extensions** lance `GitExtensions browse <dépôt>` sur le dossier exact, y compris un worktree enregistré comme projet.
- **Terminal**, **Dossier**, **Application** et **Swagger** ouvrent les raccourcis configurés.
- Le bouton de réglage choisit une solution `.sln`/`.slnx`, un projet ou un fichier `.code-workspace` avec un chemin relatif au dépôt. Une recherche propose les solutions et les scripts npm habituels, sans les exécuter.

**Outils** détecte les installations standard et accepte un chemin absolu par outil. Visual Studio nécessite Windows. Les réglages sont propres à cette machine et ne sont pas écrits dans les dépôts. Si un outil manque, le message indique où le configurer.

### Projet déjà ouvert

**VS Code ouvert** est un état confirmé par l’hôte VS Code ou par un signal de l’extension KerAI active dans ce projet : chemins exacts, processus vivant et signal de moins de 45 secondes. Ce signal reste local dans `~/.kerai/editor-presence` et disparaît à la fermeture normale de l’extension. Un signal périmé est ignoré.

Sans ce signal, l’écran affiche **Éditeur non confirmé**. Après un clic, **Ouverture demandée** décrit uniquement la demande envoyée au système. Visual Studio ne dispose pas encore d’une détection fiable de la solution effectivement ouverte ; nous n’affichons donc pas un faux état « fermé » ou « ouvert ».

## Services et profils

Un service contient un exécutable, ses arguments (une ligne par argument), un dossier relatif au projet, un port facultatif, une sonde HTTP locale facultative et des dépendances.

Les commandes restent au premier plan. Pas d’opérateurs shell implicites, pas de lancement automatique à l’ouverture de KerAI. N’inscris pas de secret dans les arguments : ils sont affichés et enregistrés en clair. Les processus héritent de l’environnement du processus KerAI.

Sur Windows, `npm` est lancé avec son entrée JavaScript et Node ; les autres fichiers `.cmd`/`.bat` ne sont pas exécutés implicitement. Utilise un exécutable natif ou `node` avec le script adéquat. Un outil non trouvé dans le PATH peut être renseigné par son chemin absolu.

Les profils peuvent associer les services de plusieurs projets. Les dépendances sont lancées avant les services qui en ont besoin. Une sonde répondant HTTP 2xx sert de condition de disponibilité ; elle vise uniquement `localhost`, `127.0.0.1` ou `[::1]`, sans redirection ni désactivation du contrôle TLS. Sans sonde, « en cours » indique un processus vivant, pas une application prête.

Un port occupé hors de KerAI bloque le lancement. KerAI n’arrête pas le processus qui l’occupe. Arrêter un profil conserve les services utilisés par un autre profil ou par un lancement manuel. Un échec de démarrage libère les services acquis par ce lancement, tout en préservant les précédents utilisateurs. Les commandes et profils actifs sont protégés contre la modification. Les processus lancés par KerAI sont intégrés à sa confirmation de fermeture et arrêtés avec leurs descendants.

Un projet doit être approuvé avant d’ouvrir un outil ou de lancer une commande. Les réglages et la détection des fichiers restent disponibles en consultation.

## Conteneurs — Podman et Docker

Choisis **Automatique**, **Podman** ou **Docker** dans l’onglet **Conteneurs**. Le choix reste enregistré pour ce poste. Le mode automatique préfère un moteur Podman local disponible, puis Docker. Un choix explicite ne bascule pas silencieusement vers l’autre moteur.

Tous les conteneurs du moteur affiché sont visibles, même arrêtés ou lancés hors de KerAI : image, état, ports et labels de projet/service Compose. Les actions démarrer, arrêter et redémarrer demandent confirmation puis revérifient le moteur, la connexion et le conteneur. Les logs et leur export vers Diagnostic suivent cette même sélection.

Docker utilise le contexte local actif, accessible par socket Unix ou named pipe Windows. Podman utilise le moteur natif sous Linux, ou la connexion à une machine Podman locale sous Windows et Mac. Démarre cette machine depuis Podman Desktop avant d’actualiser. Les anciennes versions de Podman sans indicateur `IsMachine` sont reconnues par les métadonnées et le port SSH de la machine.

Un moteur distant est signalé et ne reçoit aucune action. Une variable `DOCKER_HOST` sans contexte Docker explicite est également signalée. KerAI ne change jamais le contexte global ni la connexion par défaut de tes outils.

Cette version ne crée ni ne supprime de conteneur, de volume ou de projet Compose. Les statistiques CPU/RAM et le lancement d’un fichier Compose pourront compléter ce socle.

## Logs et Diagnostic

Les services conservent leurs derniers 2 millions de caractères de sortie dans la session KerAI. Docker ou Podman fournit ses 1 500 dernières lignes, dans une limite de lecture de 2 Mio. Les logs peuvent être actualisés puis envoyés à **Diagnostic**, qui prépare l’import d’un instantané local. Le contenu cesse d’évoluer pendant l’analyse ; il faut créer un nouvel instantané pour retrouver les sorties récentes. L’import conserve les capacités multi-jours et multi-serveurs de Diagnostic.

## Stockage et limites

Les réglages globaux sont enregistrés atomiquement dans `workstation.json`, à côté du catalogue de projets. Les changements concurrents sont détectés avant enregistrement. Limites : 100 services, 50 profils, 100 arguments par service. Les projets manquants et outils indisponibles restent visibles avec leur cause. Les états se rafraîchissent toutes les 15 secondes quand la vue est visible ; les logs s’actualisent à la demande.
