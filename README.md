<p align="center"><img src="resources/icon.png" width="84" alt="KerAI"></p>

# KerAI Desktop

**Compatible exclusivement avec GitHub Copilot.** KerAI Desktop pilote tes agents avec GitHub Copilot CLI. Aucun autre fournisseur d’agents n’est pris en charge.

Sur Windows et macOS, gère tes sessions, leur contexte et les validations dans KerAI. Ouvre tes dépôts, tes worktrees et leurs fichiers dans l’éditeur de ton choix.

Pars d’un besoin et avance étape par étape, du cadrage à la relecture. KerAI rend visibles les instructions, les permissions et les preuves de chaque agent. Tu peux personnaliser les parcours et emporter ta méthode dans un kit.

[Découvrir KerAI en images](https://mattdevbzh.github.io/KerAI/) · [Guide de démarrage](docs/DESKTOP.md) · [Licence MIT](LICENSE)

**Nouveau dans la 3.2** · [Préparer un lot et suivre les agents](docs/KERAI-V3.md) · [Découvrir les 20 rôles de l’Atelier](docs/ATELIER-V3.md)

## Télécharger KerAI Desktop

| Système                               | Version `v3.2.0`                                                                                            |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Windows 64 bits (x64)                 | [Installateur EXE](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/KerAI-3.2.0-win-x64.exe)    |
| Mac avec puce Apple (M1 et suivantes) | [DMG Apple Silicon](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/KerAI-3.2.0-mac-arm64.dmg) |
| Mac avec processeur Intel             | [DMG Intel](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/KerAI-3.2.0-mac-x64.dmg)           |

**Le téléchargement est public, sans connexion à GitHub.** Pour travailler avec les agents, il te faut [Git, GitHub Copilot CLI et un compte avec accès à Copilot](docs/DESKTOP.md#outils-requis). Ferme KerAI avant de lancer une mise à jour manuelle.

Les paquets macOS portent une signature ad hoc et sont distribués sans notarisation. L’installateur Windows est distribué sans signature publique. Gatekeeper ou SmartScreen peuvent afficher un avertissement. [Onglets et mises à jour](docs/TABS-AND-UPDATES.md).

[Version 3.2.0](https://github.com/MattDevBzh/KerAI/releases/tag/v3.2.0) · [Empreintes SHA-256](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/SHA256SUMS) · [Notes de version](docs/releases/v3.2.0.md)

## Découvrir Fil

Pour une petite tâche, choisis **Nouveau chat**. Sélectionne le projet, l’agent et le modèle. Ouvre **MCP · Skills** pour choisir les accès du chat. L’agent travaille dans le dossier courant, avec des permissions manuelles au départ. Tu peux conserver la même conversation au fil des corrections.

> Consulte le ticket 123, corrige le filtre puis lance un agent de test.

Vérifie le nom du renfort sur le bouton d’envoi. Tu peux aussi sélectionner **Déléguer** ou écrire `@Tests`. Le renfort utilise ses propres skills et dépose son rapport dans le fil. **Équipe → Passer en équipe** permet ensuite d’ajouter des étapes. [Fonctionnement et limites](docs/CHAT-DE-TRAVAIL.md)

Fil indique ce que fait l’agent pendant qu’il travaille. Clique sur le résumé des actions pour voir les fichiers et les commandes. Les échecs et les questions restent visibles. Si tu remontes dans le fil, **Revenir au dernier message** reprend le défilement automatique.

Dans KerAI Desktop, **Nouvelle session** ouvre la saisie du besoin et le choix de l’équipe. Pendant le travail, clique sur **Équipe** pour suivre les interventions ou épingler le parcours. Pour relire les changements en gardant la conversation visible, ouvre **Modifications → Voir le fil**.

**Atelier** donne accès aux équipes réutilisables, agents, skills, kits, Canvas et à la mémoire. **Tous les outils** conserve les destinations des anciens groupes. Retrouve une session ou un outil avec **Ctrl+K** ou **⌘K**. Pour retrouver les anciens menus, sélectionne **Réglages → Apparence → Interface → Classique**.

## Notifications et tâches

La cloche rassemble les mentions Azure DevOps et les demandes de tes sessions KerAI. Ouvre une ligne pour voir la demande et son lien, puis ignore-la, valide-la ou transforme-la en tâche. Retrouve tes tâches par provenance ou par rubrique. [Abonnements, historique et limites du suivi](docs/NOTIFICATIONS.md)

## Préparer une présentation

Dans **Tous les outils → Présentation**, choisis Word, Markdown ou PowerPoint. Pour Word et PowerPoint, choisis un document complet ou un extrait à intégrer. Sélectionne un modèle d’entreprise ou décris le visuel. Indique le contenu attendu et ajoute tes notes brutes en `.txt` ou `.md` si besoin. Avec un modèle PowerPoint, **Fidèle au modèle** permet de choisir les pages à réutiliser, même plusieurs fois. Compare chaque diapositive à son original, corrige les zones ou les cellules et valide le contrôle avant export. [Formats et confidentialité](docs/PRESENTATIONS.md#créer-un-document)

## Reprendre une session

Le Dashboard rassemble les décisions en attente et les changements depuis ta dernière visite. Utilise **Aller à…** pour retrouver un ticket, un critère ou un livrable récent. Ouvre la tentative pour examiner les preuves avant de valider. [Détails de la reprise](docs/FIABILITE.md)

## Onglets et mises à jour

Ouvre un écran dans un onglet avec Ctrl/Cmd+clic ou un clic molette. Tu peux détacher tes onglets, les épingler et les retrouver au redémarrage. Sur Windows, KerAI peut télécharger les nouvelles versions stables en arrière-plan. Sur Mac, l’installation reste manuelle. [Guide des onglets et mises à jour](docs/TABS-AND-UPDATES.md).

## Poste de dev, tous tes projets au même endroit

Dans **Applications → Poste de dev**, retrouve les projets de la machine, leur branche et leurs favoris. Ouvre VS Code, Visual Studio ou Git Extensions sur le dépôt choisi, prépare des services et des profils de lancement, surveille les ports et la disponibilité, pilote tes conteneurs Docker ou Podman locaux et envoie leurs logs vers Diagnostic. [Guide Poste de dev](docs/WORKSTATION.md).

## Diagnostic, de plusieurs jours de logs à une investigation

**Nouveau :** importe ensemble les fichiers de plusieurs journées et serveurs, ou lie leurs dossiers locaux pour les actualiser à la demande. Recherche dans tous les événements, combine période, niveaux, serveurs et champs structurés, explore la chronologie, les erreurs regroupées et une corrélation entre machines. Retrouve le log brut et son contexte, garde des favoris et recherches, exporte les résultats ou prépare une demande d’analyse modifiable. L’indexation reste locale ; aucun agent n’est lancé automatiquement. [Guide Diagnostic](docs/DIAGNOSTIC.md).

## DevOps, du ticket à la production

**Nouveau pour Azure DevOps :** écrans Pipelines, Production et À ton attention ; explication des blocages dans les PR. Consulte les journaux et les échecs de tests, prépare un diagnostic modifiable, retrouve les déploiements liés à un ticket et compare un build au point de contrôle de ton application. Les notifications peuvent être marquées lues ou reportées. [Parcours et limites](docs/DEVOPS.md).

Un espace commun pour **Azure DevOps et GitHub** : listes compactes, vues de tickets enregistrées, PR personnelles ou à relire, contrôles liés au commit et discussions sélectionnables. Prépare une session de cadrage, de correction ou de diagnostic CI avec une demande modifiable. Consulte les changements fichier par fichier et conserve un dossier de livraison daté. Les écritures distantes restent soumises à confirmation. [Découvrir le nouvel espace DevOps](docs/DEVOPS.md)

## L’Atelier 3

**20 agents, 28 skills, 6 kits, 11 parcours et 10 modèles Canvas.** Chaque rôle précise ce qu’il reçoit, ce qu’il vérifie et ce qu’il transmet. Le même spécialiste peut changer de méthode au fil des étapes. Pour une présentation, il prépare successivement une trame, un support puis un guide oral. Un éditeur indépendant confronte ensuite les trois documents aux sources.

Les profils fournis sont actifs sur un catalogue neuf. Les copies personnelles et celles du projet peuvent prendre la priorité. Installer un kit crée une copie éditable. Aucune réinitialisation automatique n’est effectuée.

[Choisir un parcours](defaults/kit/GUIDE-QUOTIDIEN.md) · [Les six kits](docs/KITS.md) · [Revue des 20 rôles, sources et cas d’essai](docs/ATELIER-V3.md)

## Canvas avec Copilot

Écris un document, organise un tableau ou essaie un prototype interactif à côté de ta conversation. Le Canvas reste dans sa session, avec son historique. **Atelier → Canvas** conserve tes modèles pour les réutiliser dans d’autres sessions : chaque utilisation crée une copie indépendante. [Découvrir les Canvas](docs/CANVAS.md)

## Commencer

1. Sur Windows, lance l’installateur puis ouvre **KerAI** depuis le menu Démarrer. Sur macOS, ouvre le DMG et glisse **KerAI.app** dans **Applications**.
2. Installe **Git** et **GitHub Copilot CLI**, puis connecte ton compte avec `copilot login`. Dans les réglages natifs de KerAI, choisis ton **Éditeur externe** et utilise **Vérifier les outils et le compte**.
3. Si tu utilisais Feature Studio, [importe tes données](docs/DESKTOP.md#importer-depuis-feature-studio) avant de cliquer sur **Ouvrir le cockpit**. Tu peux reprendre les sessions depuis le stockage de VS Code sans réinstaller l’extension.
4. Ouvre le cockpit, ajoute un dépôt local dans **Espaces de travail** et autorise ce projet pour y exécuter des agents ou des commandes. Dans **Nouvelle session**, décris ton besoin, choisis tes projets et prépare ton lancement en mode solo ou pair.

L’application embarque son runtime. Utilise `gh` pour les fonctions GitHub qui en ont besoin. La navigation automatisée utilise un Chromium séparé. Les appels aux modèles utilisent ton quota Copilot. [Installation, outils et éditeur externe](docs/DESKTOP.md)

![La bibliothèque des kits de développement, DevOps, documentation, présentation et audit](docs/images/kits-library.png)

Le contrôle **Zoom** de l’en-tête et **Réglages → Apparence → Taille de l’interface** agrandissent ensemble les textes, boutons et avatars. **Auto** suit l’espace disponible ; un pourcentage fixe est conservé entre les projets et les réouvertures. Le compteur **Copilot** affiche les crédits du compte ; clique dessus pour consulter le renouvellement et les détails disponibles.

Le rail regroupe les écrans dans **Travail**, **Décisions**, **Applications**, **DevOps**, **Diagnostic** et **Bibliothèque**. Clique sur un groupe pour afficher ses écrans. Le bouton au bas du rail réduit ou agrandit le volet ; glisse sa bordure droite pour régler sa largeur. Au clavier, la poignée accepte les flèches gauche/droite et Début/Fin ; un double-clic rétablit la largeur par défaut. La largeur et le repli sont mémorisés pour tous les thèmes et projets. Dans une petite fenêtre, **Menu** ouvre une navigation complète. La roue dentée de l’en-tête ouvre les **Réglages** et la recherche retrouve aussi les pages des autres groupes.

**Réglages → Apparence → Azure — Clair** active le nouveau thème : fonds blancs, séparateurs nets et une couleur par groupe (vert, violet, orange, bleu, rouge, turquoise). Les écrans DevOps gardent des surfaces neutres et des statuts francs. Les autres thèmes bénéficient du même menu et conservent leurs palettes.

## Sessions et Dashboard

Un thème secret **Dragon Ball** se débloque sur le Dashboard avec **↑ ↑ ↓ ↓ ← → ← →**. Le cockpit, le QG et les vingt agents changent d’univers ; le thème reste ensuite disponible dans les réglages. [Le dojo secret](docs/WORKFLOWS.md#le-thème-secret-dragon-ball).

**Quêtes** propose six récompenses à débloquer avec les trophées : thèmes, titres, célébration et mascotte. Une seule récompense à venir apparaît avec son aperçu, sa jauge et le nombre de trophées restants. Les trophées existants comptent, sans dépense ; les cadeaux débloqués s’activent à ton choix depuis la collection. [Les six paliers](docs/WORKFLOWS.md#quêtes-et-récompenses).

Dans **Équipe et parcours**, **Afficher le QG vivant** remplace la bande des agents par un atelier animé. Son décor, ses bureaux et ses lumières suivent le thème choisi ou l’apparence du système. Clique sur un poste pour sélectionner l’étape dont le détail reste en dessous. Décoche pour revenir à la bande classique. Ce choix personnel est mémorisé pour tous les projets. [Utilisation du QG](docs/WORKFLOWS.md#bande-des-agents-ou-qg-vivant)

À partir de la deuxième étape, un nouveau lancement fait voler **quatre avions en papier pendant cinq secondes**, du personnage de l’étape précédente vers celui qui démarre. L’agent commence immédiatement, y compris en pair. Les trajets suivent les postes lors d’un changement de taille ou de zoom. Avec la réduction des animations, une indication textuelle remplace le vol.

**Agrandir le QG** ouvre une scène de suivi dans le cockpit. Tu peux déplacer la fenêtre sur un second écran et basculer son affichage avec **Plein écran / fenêtré**. Les messages publics de l’agent courant apparaissent dans une bulle, et les sous-tâches ouvrent leur atelier avec une pancarte numérotée. Réduis le QG ou appuie sur Échap pour retrouver l’étape affichée et ses demandes en attente.

Le **tableau manuscrit** suit chaque agent et chaque tentative. Au lancement, l’agent reçoit un outil pour publier les étapes de son plan, ou uniquement sa tâche courante lorsqu’il n’a pas de plan. Il met à jour les notes et barre les tâches réalisées ; le plan initial reste consultable si les lignes évoluent. Les longues listes défilent par pages, les couleurs suivent le thème et les notes sont enregistrées avec la session. Les anciennes tentatives affichent leur plan disponible ou leur mission en attendant les notes de l’agent. Une case barrée indique un avancement déclaré : les réponses, autorisations et validations se font dans le cockpit.

**Sessions** conserve la création et le travail avec les agents. **Dashboard** offre un suivi Métro avec six modules personnalisables : sessions, interventions, PR, tickets, consommation et activité. **Ouvrir dans une nouvelle fenêtre** détache la **Tour de contrôle** pour un second écran, avec plein écran et retour vers la bonne étape du cockpit. La disposition, les tailles et les filtres sont conservés ; les sessions suivent le moteur et Azure se rafraîchit toutes les 60 secondes par défaut. [Guide du dashboard](docs/DASHBOARD.md).

## Relecture

Ouvre **Relecture** dans le menu latéral pour retrouver tes relectures actives et archivées. **Nouvelle relecture** propose **Branche Git** (modifications non commitées ou branche source vers branche destination) et **Pull Request** (URL GitHub ou Azure DevOps). Aucun contexte n’est obligatoire à la création.

L’écran reprend celui des sessions : équipe, agents et modèles modifiables, contexte facultatif au lancement, compte rendu et récapitulatif conservés. Les deux agents par défaut se choisissent dans **Réglages → Relecture**, pour le projet actif. Les relectures restent en lecture seule, y compris avec un autre agent.

Les comparaisons utilisent les branches locales et références distantes déjà présentes, sans checkout ni fetch. Pour GitHub, GitHub CLI (`gh`) doit être installé et connecté. Pour Azure DevOps, la connexion du projet doit correspondre à l’organisation et au projet de la PR. Les contenus de PR sont lus aux commits identifiés, et une modification de la PR pendant la tentative est signalée.

Sur une PR Azure DevOps ou GitHub, KerAI calcule le diff de chaque fichier demandé entre l’ancêtre commun et la source. Le relecteur peut ainsi examiner une modification en fin de fichier sans charger toutes les lignes inchangées. Les longs résultats arrivent par pages. Le bilan distingue les changements examinés, les fichiers consultés par extraits et ce qui reste à vérifier. Pour une lecture intégrale des fichiers, précise-le dans le contexte de la relecture.

La livraison permet aussi d’accompagner une PR existante avec un agent choisi par session. Prépare les consignes, sélectionne les documents à joindre et relis les propositions de commentaires, de titre et de description avant de choisir lesquelles publier. Les discussions reprises par un humain sont conservées. [Guide de livraison et d’administration des PR](docs/devops-delivery.md)

## Observateur de session

Dans **Paramètres et outils de la session**, **Analyser cette session** relit une feature entière, phase par phase : améliorations sourcées, coûts et modèles, commentaires globaux et bilan de l’Observateur. Le rapport se consulte dans le cockpit et s’exporte en HTML autonome ou Markdown. Les traces complètes disposent d’une limite initiale de 256 Mio configurable ; **Supprimer définitivement la session** nettoie ses archives, rapports et sauvegardes tout en préservant les objets partagés. [Mode d’emploi et limites](docs/OBSERVATEUR.md).

Pendant l’analyse, un bandeau animé indique la phase et les parties réellement examinées, puis la synthèse. Il reste visible lorsque le rapport est fermé et respecte la réduction des mouvements.

## Discuter avec ses agents

**Discussion**, dans le menu principal, ouvre un chat avec un historique à gauche, classé par date. Choisis l’agent, le modèle et le niveau de raisonnement proposé par ton compte Copilot. Ces choix s’appliquent à la conversation et préservent les valeurs par défaut du profil. Tes messages apparaissent à droite ; les réponses progressives de l’agent, avec son avatar, à gauche. **Arrêter** interrompt la réponse ; tu peux ensuite poursuivre le même échange. Entrée envoie, Maj + Entrée ajoute une ligne.

Dans **Agents → Nouvel agent** ou l’éditeur d’un profil existant, coche **Agent de discussion**. Ces profils sont proposés en priorité ; **Voir plus** révèle les autres agents. Les profils propres à un projet portent son nom dans la liste. Les instructions, skills et ton du profil accompagnent l’échange ; ajoute dans tes messages le contexte utile. Ce chat n’exécute pas de commandes et ne consulte pas automatiquement les fichiers des projets.

KerAI enregistre les discussions localement et les retrouve à la réouverture. Recherche une conversation dans le bandeau de gauche, ou supprime son historique avec la corbeille et la confirmation native. Les mesures remontées par Copilot sont incluses dans **Consommation**, sous **Discussions**.

## Travailler en pair dans une étape

**Démarrer en mode pair** ouvre la préparation du contexte, puis un espace de travail lié à la même étape. Choisis un rythme — petits pas, blocs ou travail en une fois après cadrage — et le niveau d’explication souhaité. L’agent propose une organisation ; échange avec lui pour l’ajuster, puis utilise **Valider l’organisation et démarrer**.

Chaque bloc se termine par un point de contrôle. Tu peux poser une question, revoir l’organisation, demander une correction ou **Continuer cette étape en solo**. **Reprendre en pair** rétablit l’arrêt au prochain point de contrôle ; **Mettre en pause** interrompt le travail en conservant les changements déjà réalisés. Revenir à la session conserve le mode convenu. Les messages envoyés pendant un bloc sont enregistrés et traités après ce bloc, avec retour au travail en pair.

Le contexte, les organisations successives, les échanges, les décisions et les résultats restent dans la tentative d’origine. Après une fermeture pendant une exécution, la reprise est explicite. À la fin, relis le compte rendu, demande les ajustements utiles, puis **Valider l’étape et revenir à la session**. Les critères, preuves de tests, permissions et validations habituelles restent appliqués. La validation finale de la feature reste distincte.

Les appels de cadrage et d’exécution sont inclus dans le budget et les mesures de consommation ; les temps d’attente d’une réponse humaine n’épuisent pas le délai de travail. Les exports de session incluent les organisations et les échanges. [Fonctionnement et vérifications du mode pair](docs/MODE-PAIR.md).

## Un choix de projet au bon endroit

Dashboard, Sessions, Stats, Discussion, Validation et Consommation réunissent les données de tous les projets. La création d’une feature conserve son propre choix de projets. Le sélecteur reste présent dans Mémoire, les bibliothèques qui utilisent les profils du projet, Azure DevOps et Livraison.

Dans **Réglages**, gère l’apparence, la connexion Copilot et les dossiers enregistrés. La liste **Paramètres par projet** permet de choisir le dépôt dont tu règles les modèles, budgets, MCP et tests. Le menu **Automatisations** propose le même choix pour les hooks. Enregistre ou annule un brouillon avant de changer de projet.

**Espaces de travail** recense les dépôts enregistrés dans KerAI. Masquer un projet le retire des prochaines sélections et conserve ses sessions et ses fichiers. À la création d’une session, l’étoile désigne le projet principal, dont les profils, skills et connexions MCP complètent le catalogue personnel. Les sessions à plusieurs projets travaillent dans leurs dossiers d’origine. Une session à un seul projet peut utiliser un worktree isolé.

Le panneau Git et les points de restauration permettent de choisir le dépôt à examiner. Les branches enregistrées sont vérifiées avant exécution. Avant une opération sur les fichiers, enregistre ton travail dans l’éditeur pour que KerAI puisse vérifier la version sur disque. [Espaces Git et points de restauration](docs/WORKSPACES.md)

Dans **Mes équipes**, **Supprimer** retire le parcours du catalogue personnel pour tous les projets, après confirmation. Les sessions déjà créées et les fichiers de définition sont conservés. Réenregistrer explicitement une définition avec le même identifiant la rend de nouveau disponible.

## Une bibliothèque pour tes équipes

L’écran **Kits** propose cinq bibliothèques prêtes à utiliser.

| Kit                              | Usage                                                               |
| -------------------------------- | ------------------------------------------------------------------- |
| **Atelier Copilot**              | Cadrer, développer, tester, relire et préparer la livraison         |
| **DevOps**                       | Examiner les changements CI/CD et IaC, puis vérifier un test manuel |
| **Documentation technique**      | Rechercher, rédiger et relire avec des sources                      |
| **Présentation et préparation**  | Construire un support et préparer sa présentation                   |
| **Audit de code et restitution** | Auditer un projet et adapter la restitution au public               |

Les profils fournis sont immédiatement disponibles dans le cockpit. **Installer ce kit** les copie dans ton catalogue personnel Copilot, accessible depuis tes autres projets.

**Créer un kit** ouvre un sélecteur de parcours, agents et skills. Choisir un parcours ajoute ses agents ; choisir un agent ajoute ses skills. Les dépendances communes apparaissent une seule fois, avec la raison de leur présence. Tu peux retirer tes choix, consulter les instructions et vérifier tous les fichiers avant d’exporter.

Le fichier **`.fskit.json`** emporte les profils, parcours, scripts, références et licences nécessaires. **Importer un fichier** présente son contenu et les éventuels conflits. Les fichiers personnels différents restent préservés ; les connexions MCP, secrets et hooks actifs ne font pas partie du format. [Utilisation et format des kits](docs/KITS.md).

**Réviser tout l’atelier**, dans ce même écran, exporte les versions fournies, personnelles et propres au projet en fichiers lisibles dans un ZIP, avec un inventaire et des consignes pour une IA externe. Le retour présente les changements avant leur application, préserve les modifications locales concurrentes et conserve un historique pour restaurer les fichiers. Ces opérations ne consomment aucun appel Copilot. [Révision et restauration de l’atelier](docs/REVISION-ATELIER.md).

![Composer un kit avec ses dépendances automatiques](docs/images/kits-composer.png)

## Un parcours DevOps qui va jusqu’aux preuves

| Étape                    | Agent          | Résultat attendu                                                                        |
| ------------------------ | -------------- | --------------------------------------------------------------------------------------- |
| 1. Challenge             | **Éclaireur**  | Confronter ta demande au code DevOps du dépôt et proposer des alternatives              |
| 2. Plan technique        | **Architecte** | Planifier les changements avec les faits utiles d’Azure DevOps                          |
| 3. Modifications locales | **Bâtisseur**  | Modifier les fichiers selon le plan approuvé                                            |
| 4. Relecture             | **Vigie**      | Examiner le diff, ses risques et les chemins d’échec                                    |
| 5. Guide de test         | **Laborantin** | Décrire le test hors production, ses prérequis, ses résultats attendus et son nettoyage |
| 6. Vérification          | **Contrôleur** | Vérifier le test que tu as exécuté et ses résultats réels                               |

<p>
<img src="webview/public/avatars/business-analyst/idle.png" width="90" alt="Éclaireur">
<img src="webview/public/avatars/cloud-architect/idle.png" width="90" alt="Architecte au travail">
<img src="webview/public/avatars/devops-engineer/idle.png" width="90" alt="Bâtisseur">
<img src="webview/public/avatars/security-engineer/idle.png" width="90" alt="Vigie">
<img src="webview/public/avatars/qa-automation/idle.png" width="90" alt="Laborantin au travail">
<img src="webview/public/avatars/sre-engineer/idle.png" width="90" alt="Contrôleur après validation">
</p>

Les portraits sont transparents et cohérents dans tous les écrans. Chaque personnage dispose d’une pose de repos, d’un GIF de travail à quatre images et d’une pose de réussite. Les animations respectent la réduction des mouvements.

Le pilote s’arrête avant la dernière étape. **Tu mets en place et exécutes le test hors production**, puis fournis les références exactes : pipeline, build, commit, branche et résultats attendus. Le host contrôle ces références, les stages, les artefacts demandés et les tests publiés. Une affirmation de l’agent ne remplace pas ces preuves.

La skill **devops-azure-preflight** adapte **[azure-validate de Microsoft](https://github.com/microsoft/azure-skills/blob/5aa6e04819634ca4945ef57d6aa059eb4f5944e7/skills/azure-validate/SKILL.md)** : contrôles Bicep/Terraform/azd, identités, rôles et périmètres. Sa version, ses sources et sa licence sont embarquées. Elle sert au plan, à la relecture, au guide et à la validation.

Le collecteur vise **Azure DevOps Services / Azure Repos Git**. Il lit les données du dépôt configuré ; le kit ne déploie rien. L’isolation reste une déclaration humaine à confronter au guide : un build vert ne prouve pas à lui seul l’absence d’impact en production. [Parcours, connexion, script et limites](docs/DEVOPS-KIT.md).

## Des interventions adaptées à ta feature

Dans **Mes équipes**, règle chaque intervention comme **Obligatoire** ou **Facultative**. Après avoir choisi une équipe pour une feature, **Modifier l’équipe → Participation** permet d’ajuster chaque membre avant de commencer, sans modifier le modèle enregistré. Un même agent peut être obligatoire pour une mission et facultatif pour une autre.

Lorsqu’il atteint une intervention facultative jamais exécutée, le pilote se met en pause et affiche une notification ainsi qu’un bandeau dans la session : **Exécuter et continuer**, **Passer et continuer** ou **Décider plus tard**. Fermer la notification laisse le choix en attente. En manuel, **Passer cette intervention** avance sans démarrer le pilote.

Une intervention passée est distinguée dans le parcours et le bilan : **Passée par l’humain — non exécutée** si elle n’a jamais été tentée, ou **Passée après tentative — non validée** si elle a déjà été exécutée. Le passage n’ajoute ni tentative, ni livrable, ni preuve de test ; il conserve les résultats, échecs et fichiers des tentatives précédentes sans les approuver. Une correction en amont remet les choix concernés à décider ; leur historique reste conservé. [Détails et règles de reprise](docs/GUIDE.md#interventions-obligatoires-et-facultatives).

## Garde la main sur le travail

- **Des parcours distincts.** Feature complète, relecture seule, session libre, recette visuelle et DevOps ; un éditeur permet d’ajouter, relier ou réordonner les étapes.
- **Un contexte relisible.** Inspecte et ajuste les blocs envoyés : demande, instructions, skills, livrables, mémoire et réponses humaines. Chaque lancement a son aperçu.
- **Un espace par feature.** Worktree isolé depuis un commit, branche dédiée et points de restauration. Les changements préexistants nécessitent une sélection explicite pour être repris.
- **Des validations visibles.** Livrables, questions, verdicts, preuves de tests et critères sont réunis. Le pilote s’arrête aux checkpoints et aux blocages.
- **Une équipe qui corrige avec toi.** Depuis un compte rendu ou une remarque, choisis où reprendre et inspecte le contexte transmis. L’éditeur conserve l’original, tes versions et les corrections du besoin. En fin de parcours, choisis **Valider définitivement** ou **Faire une correction** ; ta validation réussie déclenche la célébration d’équipe.
- **Des agents avec du répondant.** Active un roast léger, piquant ou sans pitié sur chaque profil. Les comptes rendus peuvent te taquiner ; les fichiers produits et les preuves restent précis.
- **Azure DevOps et livraison.** Recherche de tickets dans tout le projet, détail complet et préparation d’une session avec dépôt/worktree explicites, commentaires sélectionnés et copie du contexte importé. Tableau PR, liens aux sessions et préparation de commit, push et PR. Les écritures distantes ont leur confirmation hôte.
- **Des profils personnalisables.** Agents et skills personnels ou propres au projet, vingt avatars de métiers, modèles découverts via le CLI, MCP et commandes de tests explicitement autorisés.
- **Un cockpit à ton goût.** Trois univers en clair et sombre, Halloween et ses vingt costumes, apparence automatique et navigation adaptée aux petits écrans.

Les données de session restent dans le profil local de KerAI. Le coffre système protège les jetons Azure DevOps et les secrets MCP. Les outils génériques suivent le mode de permission Copilot choisi pour la session, et les outils métier gardent leurs propres contrôles. Les commandes natives s’exécutent avec les droits du processus. La consommation affiche les mesures fournies par le SDK et signale les données manquantes. [Stockage et confiance](docs/DESKTOP.md#confiance-et-reprise)

## Documentation

| Besoin                                                         | Guide                                                                   |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Installer KerAI, importer ses données ou configurer un éditeur | [Guide KerAI Desktop](docs/DESKTOP.md)                                  |
| Utiliser le cockpit, les profils et les validations            | [Guide des fonctionnalités](docs/GUIDE.md)                              |
| Installer, créer, importer ou exporter un kit                  | [Kits](docs/KITS.md)                                                    |
| Travailler sur les pipelines et l’infrastructure               | [Kit DevOps](docs/DEVOPS-KIT.md)                                        |
| Créer une équipe                                               | [Workflows](docs/WORKFLOWS.md)                                          |
| Comprendre les worktrees et restaurations                      | [Espaces Git](docs/WORKSPACES.md)                                       |
| Configurer Azure DevOps et préparer une livraison              | [Livraison](docs/devops-delivery.md)                                    |
| Connecter Copilot et des MCP                                   | [Copilot](docs/COPILOT.md) · [MCP](docs/MCP.md)                         |
| Vérifier une interface avec Playwright                         | [Kit de recette](defaults/quality/README.md)                            |
| Analyser et supprimer une session                              | [Observateur](docs/OBSERVATEUR.md)                                      |
| Comprendre les mesures de consommation                         | [Consommation](docs/consumption.md)                                     |
| Lire l’architecture et les résultats de recette                | [Architecture](docs/ARCHITECTURE.md) · [Validation](docs/VALIDATION.md) |
| Consulter les priorités et corrections ergonomiques            | [Audit ergonomique](docs/ERGONOMIE.md)                                  |

## Développer et vérifier

Node.js **22.13+** et npm sont nécessaires pour travailler sur les sources.

```sh
npm ci
npm run dev:desktop
```

Le lancement de développement utilise le profil **KerAI Desktop Dev**. Pour vérifier le pont Electron, les fenêtres, le lancement du CLI de test et le worker navigateur avec un profil temporaire, exécute les commandes suivantes depuis la racine.

```sh
npm run typecheck
npx playwright install chromium
npm run build:desktop
node scripts/verify-desktop.mjs
npm run test:desktop
```

Le workflow Desktop produit et vérifie les applications sur Windows x64, macOS Apple Silicon et macOS Intel. La CI générale couvre aussi les tests métier, les parcours Chromium et l’hôte VS Code. [Workflow Desktop](.github/workflows/desktop.yml) · [CI générale](.github/workflows/ci.yml) · [Construire un installateur](docs/DESKTOP.md#développer-et-vérifier-un-paquet)

Les versions GitHub distribuent uniquement KerAI Desktop. La CI construit et contrôle l’extension dans un espace temporaire. [Vérifier une livraison](docs/VALIDATION.md)

## Extension Feature Studio pour VS Code

Tu peux [construire Feature Studio pour VS Code 1.110 ou ultérieur](releases/README.md#extension-feature-studio-pour-vs-code) ou [importer tes sessions dans KerAI Desktop](docs/DESKTOP.md#importer-depuis-feature-studio). [Historique des versions](CHANGELOG.md)

## Licence et provenance

KerAI est sous [licence MIT](LICENSE). Le kit Copilot d’origine est conservé avec son [inventaire et sa provenance](defaults/PROVENANCE.md). Les dépendances sont documentées dans [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), les sources des avatars dans [design/avatars](design/avatars/professions/PROMPTS.md), et le logo approuvé dans [design/logo-team](design/logo-team/PROMPT.md).
