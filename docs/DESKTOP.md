# KerAI Desktop

KerAI Desktop est une application autonome pour tes dépôts locaux sur Windows et macOS. Tu peux y créer des sessions Copilot, travailler en solo ou en pair, relire les changements et suivre les validations dans la Tour de contrôle. Tu modifies le code dans l’éditeur de ton choix.

**Compatible exclusivement avec GitHub Copilot.** Les agents passent par GitHub Copilot CLI. Les connexions GitHub et Azure DevOps servent à consulter les tickets, les PR et les pipelines. Elles ne remplacent pas un accès à Copilot.

## Installation

| Système                     | Version v2.14.0                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Windows 64 bits (x64)       | [Installateur EXE](https://github.com/MattDevBzh/KerAI/releases/download/v2.14.0/KerAI-2.14.0-win-x64.exe)    |
| macOS avec puce Apple       | [DMG Apple Silicon](https://github.com/MattDevBzh/KerAI/releases/download/v2.14.0/KerAI-2.14.0-mac-arm64.dmg) |
| macOS avec processeur Intel | [DMG Intel](https://github.com/MattDevBzh/KerAI/releases/download/v2.14.0/KerAI-2.14.0-mac-x64.dmg)           |

**Le téléchargement est public, sans connexion à GitHub.** Pour travailler avec les agents, il te faut [Git, GitHub Copilot CLI et un compte avec accès à Copilot](#outils-requis). Si tu remplaces une installation qui affiche déjà 2.14.0, ferme KerAI et réinstalle le paquet manuellement.

Les paquets macOS portent une signature ad hoc et sont distribués sans notarisation. L’installateur Windows est distribué sans signature publique. Gatekeeper ou SmartScreen peuvent afficher un avertissement. [Onglets et mises à jour](TABS-AND-UPDATES.md).

Sur Windows, lance l’installateur pour ton compte, choisis le dossier d’installation, puis ouvre KerAI depuis le menu Démarrer ou le raccourci Bureau. Sur Mac, ouvre le DMG qui correspond à ta machine, glisse **KerAI.app** dans **Applications**, puis ouvre-la depuis le Finder. Tu peux vérifier le type de Mac dans ** → À propos de ce Mac**.

Les archives ZIP sont aussi proposées sur GitHub. Avec le ZIP Windows, décompresse l’archive entière dans un dossier local avant d’ouvrir `KerAI.exe`. Le profil de données reste dans ton compte Windows. [Fichiers 2.14.0](https://github.com/MattDevBzh/KerAI/releases/tag/v2.14.0)

Pour vérifier l’empreinte du téléchargement, lance `shasum -a 256` suivi du chemin du fichier sur macOS, ou `Get-FileHash -Algorithm SHA256` suivi du chemin sur Windows. Compare le résultat à la ligne du paquet téléchargé.

[SHA256SUMS 2.14.0](https://github.com/MattDevBzh/KerAI/releases/download/v2.14.0/SHA256SUMS) · [Guide Canvas](CANVAS.md)

### Outils requis

- **Git** pour les dépôts, les branches, les worktrees et les opérations de livraison. Vérifie que `git --version` fonctionne depuis un terminal de ton compte.
- **GitHub Copilot CLI 1.0.122 ou plus récent** (protocole 4) avec un compte habilité pour exécuter des agents. Utilise `copilot login` pour connecter le compte. La détection automatique recherche notamment les installations WinGet, Homebrew et npm. Sur Windows, tu peux aussi choisir un chemin complet vers `copilot.exe`, `copilot.cmd` ou `copilot.bat`. [Installer Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) · [Connecter le compte](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli)
- **GitHub CLI (`gh`)** pour les opérations qui consultent GitHub, comme la relecture d’une PR GitHub. Utilise `gh auth status` pour vérifier la connexion.
- **Node.js** si ton installation npm de Copilot ou tes projets en ont besoin. KerAI embarque le runtime de son propre moteur. La navigation automatisée utilise un navigateur Chromium séparé, que tu peux sélectionner dans le profil **Applications**.

Dans les réglages natifs, clique sur **Vérifier les outils et le compte** pour contrôler les chemins trouvés et l’état du compte Copilot. Pour autoriser ce diagnostic à démarrer le CLI, utilise **Confiance → Autoriser**. Si le CLI démarre sans retrouver le compte, connecte-toi puis relance le diagnostic. Le **Journal de KerAI** est accessible dans le menu **Fenêtre** et indique les erreurs du lanceur.

### Installation dédiée facultative

Le CLI lancé en arrière-plan peut différer de celui du terminal. Vérifie `copilot --no-auto-update --version` et compare le chemin, la version et le protocole au diagnostic de KerAI. Un protocole incompatible requiert un changement de binaire avant toute reconnexion. Un chemin renseigné manuellement reste prioritaire.

Pour isoler la version de référence de Homebrew ou d’une installation globale, exécute cette commande dans un terminal macOS ou PowerShell si npm est disponible.

```sh
npm install --prefix "$HOME/.kerai/cli/1.0.125" --save-exact --ignore-scripts @github/copilot@1.0.125
```

Repasse sur la détection automatique. KerAI cherchera d’abord le binaire natif de cette installation, puis le PATH et les emplacements usuels. Tu peux aussi choisir un chemin absolu dans les réglages. L’application ne met pas à jour cette installation dédiée.

### Si le CLI est compatible et le compte déconnecté

Dans un terminal dédié, reprends les deux chemins affichés par le diagnostic. Remplace les valeurs d’exemple et ferme le terminal après la connexion. Le profil de l’application peut être différent de celui de l’extension.

Sur macOS, utilise le chemin du profil pour la seule commande de connexion.

```sh
COPILOT_HOME="/chemin/du/profil" "/chemin/du/binaire/copilot" --no-auto-update login
```

Sous Windows, utilise une fenêtre PowerShell dédiée.

```powershell
$env:COPILOT_HOME = 'C:\chemin\du\profil'
& 'C:\chemin\du\binaire\copilot.exe' --no-auto-update login
```

Relance ensuite **Vérifier les outils et le compte** dans KerAI.

### Consultation de secours

Si un projet connu et approuvé ne charge plus ses sessions, ouvre **Réglages → Espaces de travail → Consulter … en lecture seule**. La liste distingue les sessions consultables des fragments en erreur. Sélectionne une session pour lire les derniers livrables enregistrés. Cette vue n’active ni le projet ni les agents et ne répare aucun fichier. Elle exige un index de version 17 encore lisible.

## Traiter une petite tâche dans Fil

1. Clique sur **Nouveau chat**. Vérifie le projet, l’agent et le modèle sous la zone de saisie.
2. Ouvre **MCP · Skills** pour activer les connexions configurées et ajuster les skills. Un agent en lecture seule conserve cette restriction. Pour modifier du code, choisis le profil **Ingénieur logiciel** ou un profil autorisé à écrire.
3. Envoie ta demande avec **Entrée**. **Maj + Entrée** ajoute une ligne. Pour faire vérifier le résultat, écris « puis lance un agent de test » ou sélectionne un profil avec **Déléguer**. Vérifie son nom avant l’envoi.
4. Retrouve la conversation dans les sessions récentes. **Équipe** donne accès aux interventions et permet de passer à un parcours plus long.

Le chat utilise le dossier courant du projet. Les modifications restent sur disque. Changer les accès au prochain envoi ouvre un nouveau contexte Copilot. La conversation visible reste disponible. [Détails du chat de travail](CHAT-DE-TRAVAIL.md)

### Suivre le travail dans le chat

Fil affiche l’action en cours. Entre deux actions, il indique la tâche que l’agent a annoncée pour ta demande, si elle est disponible. Les échecs et interruptions apparaissent sur la ligne de suivi. Clique sur cette ligne, puis sur une action pour consulter son détail. Ouvre **Sortie de l’outil** pour lire le résultat brut.

Le mode de permission reste visible dans la conversation. Pour le changer, ouvre **Agent et réglages**. Si tu remontes dans la conversation, le fil garde ta place pendant que l’agent écrit. Clique sur **Revenir au dernier message** pour suivre la suite.

## Poste de dev

**Applications → Poste de dev** réunit les projets locaux, VS Code/Visual Studio, Git Extensions, les services avec profils et les conteneurs Docker ou Podman. [Configuration et limites](WORKSTATION.md).

## Mettre à jour KerAI

Ferme KerAI, installe la nouvelle version, puis mets Copilot CLI à jour avec son gestionnaire habituel. Pour une installation npm : `npm install -g @github/copilot@latest`. Vérifie `copilot --no-auto-update --version`, puis utilise **Vérifier les outils et le compte** dans KerAI. Le SDK intégré est `@microsoft/copilot-sdk` 2.0.12. Le CLI reste un outil installé sur ta machine.

Les sessions, modèles Canvas et fichiers personnels existants sont conservés. Le catalogue Atelier 2 est conçu pour repartir à neuf : les anciens profils et équipes personnalisés ne sont pas convertis et gardent leur priorité. Sauvegarde-les avant de repartir de zéro. Une ancienne tentative dont le mode de contexte n’était pas explicite repart avec l’aperçu actuel au lieu de réinjecter son ancien contexte implicite. Les nouvelles « petites modifications » commencent par un mini-plan à approuver. Les anciennes sessions libres gardent leur fonctionnement.

Quand KerAI reste ouvert en arrière-plan, une notification système signale les nouvelles questions, résultats à valider et fins de session. Cliquer ouvre la session concernée ; aucune décision n’est prise par la notification. Les réglages de notifications du système s’appliquent.

## Importer depuis Feature Studio

Tu peux importer tes sessions et les réglages pris en charge depuis le stockage de VS Code sans réinstaller Feature Studio. L’export de transition est facultatif. Il ajoute notamment les brouillons et les sélections des vues, ainsi que les déblocages personnels. Si tu as besoin de la commande d’export, [construis l’extension depuis les sources actuelles](../releases/README.md#extension-feature-studio-pour-vs-code).

1. **Facultatif** — Dans le profil VS Code d’origine, ouvre les vues à reprendre. Lance **Feature Studio : exporter les préférences vers KerAI Desktop** dans la palette de commandes et conserve le fichier `kerai-transition.json`.
2. Termine les exécutions et ferme les fenêtres Feature Studio. Laisse les dépôts et worktrees à leurs emplacements actuels.
3. Au premier lancement de KerAI, avant **Ouvrir le cockpit**, clique sur **Détecter les stockages** et sélectionne le bon profil VS Code. Tu peux aussi utiliser **Choisir un dossier…** et sélectionner `MattDevBzh.feature-studio` sous `globalStorage`. Selon le profil, ce dossier se trouve sous `User/globalStorage` ou `User/profiles/<id>/globalStorage`.
4. Si tu as créé le fichier JSON, sélectionne **Joindre l’export de transition…** et ajoute-le. Clique ensuite sur **Vérifier la copie**. Contrôle le profil, le volume et les éventuels avertissements avant de cliquer sur **Importer**.
5. Ouvre le cockpit et retrouve une session connue. Pour un worktree, vérifie aussi le chemin et la branche affichés. Tu pourras ensuite autoriser les projets dont tu veux lancer les outils.

L’import copie le catalogue, les sessions et archives, les pièces jointes, les checkpoints, les données de navigation, les discussions, la disposition du dashboard, les quêtes, les récompenses et les brouillons enregistrés. Il suit aussi les anciens dossiers de sessions encore référencés sous `workspaceStorage`. Les préférences Feature Studio prises en charge sont lues dans les réglages JSONC du profil. L’export de transition apporte les déblocages personnels et les brouillons ou sélections des vues qu’il contient. Les réglages que tu as déjà choisis dans KerAI gardent la priorité.

La copie est vérifiée avant son activation et son manifeste `vscode-migration.json` est enregistré dans le dossier `data`. Un échec avant activation permet de réessayer. KerAI protège les données desktop existantes et demande un profil desktop neuf pour l’import. Les originaux restent dans VS Code. Les deux historiques évoluent indépendamment après la bascule. En rouvrant l’extension, tu retrouves son historique et l’état actuel des fichiers du dépôt, y compris les commits déjà effectués.

Les connexions aux applications web, le coffre VS Code et l’état natif des conversations Copilot restent à leur emplacement source. Reconnecte-toi aux applications web dans KerAI et ressaisis les jetons Azure DevOps et les secrets MCP. L’historique KerAI des tentatives reste consultable après import. Les agents, skills et workflows personnels continuent d’utiliser `COPILOT_HOME` ou `~/.copilot` et les définitions du dépôt restent en place.

## Configurer ton éditeur

Ouvre les réglages natifs avec **⌘ ,** sur macOS ou **Ctrl + ,** sur Windows, puis **Éditeur externe**. Sélectionne un chemin absolu dans **Application ou exécutable**.

- Sur **macOS**, choisis le fichier `.app` de ton éditeur pour ouvrir les fichiers et dossiers. Pour les options comme `--diff`, KerAI utilise le lanceur fourni dans les applications compatibles, dont VS Code et Cursor. Tu peux aussi sélectionner directement la commande d’ouverture de ton éditeur par son chemin absolu. Dans un terminal, `command -v code` ou `command -v cursor` permet de retrouver la commande installée.
- Sur **Windows**, sélectionne l’exécutable installé, par exemple `Code.exe` ou `Cursor.exe`. L’ouverture depuis KerAI utilise l’exécutable natif. Le sélecteur Copilot CLI est celui qui accepte les lanceurs `.cmd` et `.bat`.
- En laissant le champ vide, tu peux utiliser les associations du système pour les types de fichiers reconnus et l’explorateur de fichiers pour les dossiers.

Dans les champs d’arguments, saisis une valeur par ligne. KerAI remplace `{path}` par le fichier et `{root}` par le dossier à ouvrir. Pour un lanceur compatible avec les arguments de VS Code, voici le contenu du champ **Afficher une comparaison**. [Arguments de VS Code](https://code.visualstudio.com/docs/configure/command-line)

```text
--diff
{before}
{after}
```

Le cockpit propose aussi une comparaison en lecture seule. Avant une restauration, un changement de branche ou une livraison, enregistre tes fichiers dans l’éditeur. KerAI applique ses contrôles à la version sur disque. Pour joindre du code, sélectionne un fichier enregistré puis indique les lignes à reprendre.

## Commandes d’application

Dans **Réglages → Commandes de lancement des applications**, ajoute une commande avec un nom, le dossier du projet, un exécutable et ses arguments. Réutilise le même nom dans la tâche de démarrage ou de build du profil **Applications**. KerAI exécute la commande dans le dossier configuré après autorisation de ce projet. Le journal affiche sa sortie et **Commandes en cours → Arrêter** permet de l’interrompre.

Sur Windows, pour l’équivalent de `npm run dev`, choisis le `node.exe` de ton installation. Indique ensuite le chemin absolu de son `npm-cli.js`, puis `run` et `dev`, chacun sur une ligne. Adapte les chemins à ton installation Node.

```text
C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js
run
dev
```

Les espaces dans un chemin sont conservés dans le même argument. Laisse les guillemets de shell de côté et saisis la valeur telle que l’exécutable doit la recevoir.

## Confiance et reprise

Le cockpit liste les projets par dossier local. Approuve chaque projet avant de lancer les agents ou les commandes qui y travaillent. La confiance se vérifie sur le chemin canonique du dossier. L’accès au cockpit personnel permet le diagnostic Copilot et les discussions personnelles. Les autorisations se gèrent dans **Réglages → Confiance**. Les permissions et validations d’une session continuent de s’appliquer après l’approbation du projet.

Une instance de KerAI partage le moteur entre le cockpit et la Tour de contrôle. Sur macOS, fermer la dernière fenêtre laisse l’application ouverte dans le Dock. Utilise **Quitter KerAI** pour arrêter le moteur. Sur Windows, fermer la dernière fenêtre déclenche la fermeture de l’application. Si du travail est en cours, KerAI demande confirmation avant de l’interrompre. Termine l’import en cours avant de quitter.

Après une fermeture forcée ou un redémarrage, ouvre la session et vérifie l’étape, les fichiers et la branche. Les exécutions interrompues demandent une reprise explicite. Les checkpoints permettent de comparer l’état sur disque avec un état enregistré et de choisir les fichiers à restaurer.

### Données locales

| Emplacement                                   | macOS                                                                         | Windows                                                                     |
| --------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Profil KerAI installé                         | `~/Library/Application Support/KerAI`                                         | `%APPDATA%\KerAI`                                                           |
| Sessions, catalogue, import et pièces jointes | Sous-dossier `data` du profil                                                 | Sous-dossier `data` du profil                                               |
| Préférences, état des fenêtres et confiance   | `settings.json`, `views.json` et `trust.json` du profil                       | `settings.json`, `views.json` et `trust.json` du profil                     |
| Profils Chromium gérés par KerAI              | Stockage du projet, sous `navigation/browser/browser-profiles`                | `%LOCALAPPDATA%\KerAI\browser-profiles`                                     |
| Jetons Azure DevOps et secrets MCP            | Fichiers chiffrés sous `secrets` avec une clé protégée par le trousseau macOS | Fichiers chiffrés sous `secrets` avec la protection DPAPI du compte Windows |

Le coffre système doit être disponible pour enregistrer ou relire un secret. Sur macOS, une identité de signature stable facilite la continuité d’accès au trousseau lors des mises à jour. Sous Windows, DPAPI protège les données au niveau du compte utilisateur. [Coffre système Electron](https://www.electronjs.org/docs/latest/api/safe-storage/)

Ferme KerAI avant de sauvegarder son profil. Pour restaurer un checkpoint lié à Git, conserve aussi le dépôt et ses worktrees, avec leurs références Git. Le journal applicatif est dans `logs/kerai.log` sous le profil.

## Développer et vérifier un paquet

Le build utilise Node.js 22.13 ou ultérieur et les dépendances verrouillées dans le dépôt. Depuis la racine du dépôt, installe-les puis démarre l’application de développement.

```sh
npm ci
npm run typecheck
npm run dev:desktop
```

Par défaut, le lancement depuis le dépôt utilise **KerAI Desktop Dev** à côté du profil installé. `KERAI_USER_DATA_DIR` permet de choisir un autre dossier absolu pour ce lancement. Pour un profil isolé sur macOS, utilise par exemple cette commande.

```sh
KERAI_USER_DATA_DIR="$(mktemp -d)" npm run dev:desktop
```

Sous PowerShell, définis la variable pour la session en cours, puis lance la même commande de développement.

```powershell
$env:KERAI_USER_DATA_DIR = Join-Path ([System.IO.Path]::GetTempPath()) ("kerai-dev-" + [guid]::NewGuid())
npm run dev:desktop
Remove-Item Env:KERAI_USER_DATA_DIR
```

Le smoke natif crée son propre profil temporaire. Avec `KERAI_TEST_MODE=1` et un `KERAI_USER_DATA_DIR` absolu, la détection des vrais profils VS Code est neutralisée et le CLI utilise un espace de test séparé. Le smoke lance un CLI de test et un site local. Il couvre le pont natif, les fenêtres, l’éditeur externe, le worker navigateur et le redémarrage. Pour le lancer sur le build de développement, installe le Chromium de Playwright puis vérifie la structure de l’application.

```sh
npx playwright install chromium
npm run build:desktop
node scripts/verify-desktop.mjs
npm run test:desktop
```

Pour construire les paquets sur chaque système, lance la commande correspondant à l’architecture cible. Les fichiers sont produits sous `releases/desktop`.

```sh
npm run package:desktop -- --mac --arm64
npm run package:desktop -- --mac --x64
npm run package:desktop -- --win --x64
```

Le vérificateur de paquet accepte `--app <dossier_Resources/app> --packaged`. Pour exercer le binaire issu du paquet, renseigne `KERAI_DESKTOP_EXECUTABLE` avec son chemin et relance `npm run test:desktop`. Le workflow desktop lance ces vérifications sur les cibles macOS Apple Silicon, macOS Intel et Windows x64, puis conserve les artefacts pour la validation. [Workflow Desktop](../.github/workflows/desktop.yml)

## Signature et mises à jour

La configuration de validation produit un DMG et un ZIP sur macOS, et un installateur NSIS et un ZIP sur Windows. Pour préparer des installateurs signés, le build attend `KERAI_SIGNED_RELEASE=1` et les certificats ci-dessous. Le canal GitHub `latest` est utilisé par défaut ; `KERAI_UPDATE_URL` peut imposer un hébergement HTTPS. Dans GitHub Actions, lance manuellement **Validate KerAI Desktop** avec **signed** activé.

| Cible              | Secrets attendus par le workflow                                             |
| ------------------ | ---------------------------------------------------------------------------- |
| Certificat macOS   | `KERAI_MAC_CSC_LINK`, `KERAI_MAC_CSC_KEY_PASSWORD`                           |
| Notarisation Apple | `KERAI_APPLE_ID`, `KERAI_APPLE_APP_SPECIFIC_PASSWORD`, `KERAI_APPLE_TEAM_ID` |
| Certificat Windows | `KERAI_WIN_CSC_LINK`, `KERAI_WIN_CSC_KEY_PASSWORD`                           |

Pour un build signé hors CI, la configuration attend les variables exportées vers le processus de packaging. Le workflow les renseigne en `CSC_LINK` et `CSC_KEY_PASSWORD` pour le certificat, puis en `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` et `APPLE_TEAM_ID` pour la notarisation macOS. [Configuration du paquet](../desktop/electron-builder.cjs)

Un canal de mise à jour utilisable doit servir les binaires de chaque cible, leurs métadonnées `latest*.yml` et les fichiers associés générés par le build. Le ZIP macOS sert à la mise à jour et le DMG à l’installation manuelle. Le canal stable est publié dans les releases GitHub de KerAI ; les manifestes Mac sont fusionnés pour couvrir les deux architectures. Voir le [guide des mises à jour](TABS-AND-UPDATES.md).

Dans un paquet configuré avec ce canal, **Mises à jour → Rechercher et télécharger** prépare la nouvelle version. **Installer et redémarrer** attend que les opérations soient terminées, puis ferme les processus et sauvegarde l’état avant le redémarrage. La validation d’un canal distribué doit couvrir la signature du paquet, l’installation sur chaque système et la conservation des données et des secrets après mise à jour.
