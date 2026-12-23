# Onglets et mises à jour de KerAI Desktop

## Travailler dans plusieurs onglets

Les onglets gardent leur écran, leurs filtres locaux et leur saisie pendant que tu passes de l’un à l’autre. Tu peux conserver la liste des tickets Azure, deux sessions, une discussion et les logs côte à côte dans plusieurs fenêtres.

| Geste | Résultat |
| --- | --- |
| Ctrl+clic, ou Cmd+clic sur Mac, sur un écran du menu ou une session | Nouvel onglet en arrière-plan |
| Clic molette sur une destination interne | Nouvel onglet en arrière-plan |
| Ctrl/Cmd+Maj+clic | Nouvel onglet au premier plan |
| Maj+clic | Nouvelle fenêtre |
| Ctrl/Cmd+T | Nouvel onglet |
| Ctrl/Cmd+W | Fermer l’onglet |
| Ctrl/Cmd+Maj+T | Rouvrir le dernier onglet fermé |
| Ctrl+Tab, avec Maj pour revenir | Passer à l’onglet suivant |
| Ctrl/Cmd+1 à 8, ou 9 pour le dernier | Choisir un onglet |
| Ctrl/Cmd+N | Nouvelle fenêtre |

Ces gestes s’appliquent aux destinations du menu, aux sessions, à l’historique des discussions et aux raccourcis vers ces écrans depuis DevOps. Les actions comme lancer un pipeline, envoyer un message ou supprimer un élément gardent leur fonctionnement habituel. Les liens web externes s’ouvrent dans le navigateur système.

Déplace un onglet par glisser-déposer. Dépose-le dans une autre barre d’onglets pour le rattacher à cette fenêtre, ou utilise le bouton ↗ / le menu contextuel pour le détacher. Le menu contextuel propose aussi **Dupliquer**, **Épingler** et **Déplacer vers une autre fenêtre**. La vue reste ouverte pendant le déplacement, y compris ses brouillons. La barre reprend les couleurs du thème actif.

L’application conserve les fenêtres, leur position, l’onglet actif, les onglets épinglés et les états de vue à la fermeture normale. Les brouillons de discussion sont enregistrés localement. Un formulaire modifié et non enregistré demande confirmation à la fermeture. Pour limiter la mémoire consommée, KerAI accepte jusqu’à **24 onglets et 8 fenêtres**. Les onglets masqués restent chargés.

Les onglets partagent le même compte, les connexions DevOps, les projets sélectionnés, les réglages et le moteur des agents. Ce ne sont pas des profils de connexion distincts. Les détails DevOps alimentés par le même dépôt restent synchronisés. Fermer une vue ne relance ni ne duplique un agent ; quitter l’application demande confirmation si des opérations sont encore actives.

Cette navigation concerne l’application Desktop. L’extension conserve les panneaux de VS Code.

## Mises à jour Windows

**Pour la distribution privée, télécharge manuellement [l’installateur](DESKTOP.md#installation) depuis GitHub avec un compte autorisé.** Le programme de mise à jour ne reprend pas ta connexion au navigateur. Une réédition qui porte le même numéro nécessite aussi une installation manuelle.

Avec un canal accessible, KerAI recherche une mise à jour après le démarrage, toutes les six heures et au retour de veille.

Le téléchargement se fait en arrière-plan. Une fois prêt, la barre affiche **Installer … et redémarrer**. Tu peux aussi fermer normalement KerAI : l’installation se fera après la sauvegarde et l’arrêt de l’application. Le bouton de redémarrage attend la fin des opérations en cours et conserve les confirmations pour les modifications non enregistrées.

Dans les réglages natifs, **Rechercher automatiquement les mises à jour** permet de désactiver la recherche périodique ; **Rechercher et télécharger** reste disponible à la demande. Les préversions et les retours à une version antérieure sont exclus. Un échec de réseau ou de téléchargement permet de réessayer.

Le canal par défaut vise les versions de `MattDevBzh/KerAI`. Le client utilise HTTPS et vérifie les empreintes SHA-512 des fichiers téléchargés. Les installateurs Windows actuels sont distribués sans signature publique. Utilise l’EXE pour bénéficier du parcours d’installation ; une archive ZIP peut déclencher l’installation de la version suivante dans le dossier utilisateur standard.

## macOS

**L’installation reste manuelle** depuis le lien de la version. Les paquets actuels ont une signature ad hoc, sans certificat Apple de distribution ni notarisation. Le téléchargement automatique et l’installation native macOS ne seront activés que pour une distribution signée et vérifiée.

## Publication d’une version

Le build produit `latest.yml` pour Windows et `latest-mac.yml` pour chaque architecture Mac. Avant publication, fusionner les deux manifestes Mac avec `scripts/merge-desktop-updates.mjs VERSION OUTPUT INPUT...`. Le script vérifie version, taille et SHA-512 de chaque binaire et exige les deux architectures Mac ainsi que l’EXE Windows.

Publier tous les installateurs, ZIP, blockmaps et manifestes dans le brouillon de la même version, puis publier la version dans le dépôt privé une fois la CI et les téléchargements vérifiés. Ne pas remplacer un manifeste stable par celui d’une préversion ou d’une seule architecture.
