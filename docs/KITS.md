# Créer et partager des kits

Un kit rassemble des parcours, des agents, des skills et leurs ressources. L’écran **Kits** sert à installer une équipe fournie, importer un fichier local ou composer sa propre sélection. Ces opérations ne lancent ni agent ni script.

Pour faire améliorer tout le catalogue par une IA externe puis réintégrer ses changements, utiliser **Réviser tout l’atelier** dans ce même écran : export ZIP lisible, comparaison avec les fichiers actuels, application avec sauvegarde et restauration depuis l’historique. [Guide de révision de l’atelier](REVISION-ATELIER.md).

## Les six kits fournis — version 3.0.0

| Kit                       | Parcours                                                                  | Agents distincts |
| ------------------------- | ------------------------------------------------------------------------- | ---------------- |
| Construire et corriger    | Libre, changement ciblé, feature, correctif, qualité renforcée, relecture | 7                |
| Interface et expérience   | Cadrage → design → recette visuelle → relecture, avec le navigateur       | 5                |
| CI/CD et livraison        | Plan → modification → revue et guide → preuve du test ; livraison et PR   | 7                |
| Documenter et transmettre | Recherche et plan → rédaction → revue                                     | 2                |
| Présenter et convaincre   | Trame sourcée → support → guide personnel → revue                         | 2                |
| Auditer et décider        | Cadrage et plan → audit brut → guide personnel → restitution → revue      | 3                |

Le catalogue totalise **20 agents et 28 skills**. Plusieurs kits utilisent le même spécialiste. Une seule copie suffit à l’installation. Les parcours déterminent les agents nécessaires, puis KerAI résout leurs compétences et les références locales déclarées.

Les profils fournis sont disponibles dès l’installation de KerAI. **Voir le kit → Installer ce kit** les copie dans le catalogue utilisateur Copilot. Pour retrouver les définitions de cette édition, utiliser un profil neuf. Les fichiers personnels existants gardent leur priorité et ne sont pas supprimés.

### Une sélection de compétences par étape

Par défaut, une étape héritée reprend les compétences de l’agent. La propriété facultative `skillScope` contient son `agentId` et les identifiants `ids` utiles à cette étape. Seules les compétences déjà associées au profil peuvent être sélectionnées. Un autre agent reprend ses propres compétences. Ni les outils, ni les permissions, ni les validations ne dépendent de ce filtre.

| Parcours | Étape | Compétences proposées |
| --- | --- | --- |
| Présentation | Trame, puis support, puis guide | `presentation-story` et Canvas, puis `presentation-slides`, puis `presentation-speaker` |
| Documentation | Recherche, puis rédaction | `doc-research`, puis `doc-write`, avec Canvas pour chaque phase |
| Audit | Mandat, puis inspection, puis deux restitutions | `audit-method` et Canvas, puis `audit-inspect`, puis `doc-write` pour chaque public |
| Recette renforcée | Tests, puis visuel, puis contre-exemples | Méthodes de test et de vérification, puis vérification et navigation web, puis les quatre méthodes du testeur |
| Interface | Recette visuelle | `ai-verifier`, `web-quality` et `navigation-verification` |

Le catalogue indique les compétences accessibles. La trace d’exécution permet de distinguer mise à disposition et invocation réelle. Le [guide quotidien](../defaults/kit/GUIDE-QUOTIDIEN.md) donne les prérequis par parcours.

[Analyse par rôle et cas d’essai](ATELIER-V3.md) · [Sources comparées](../defaults/PROVENANCE.md) · [Historique de la version 2](atelier-v2/decisions.json)

## Composer un kit

1. Clique **Créer un kit**. La recherche et les filtres Parcours / Agents / Skills explorent les profils actifs de ton projet.
2. Coche les éléments à emporter. Un parcours ajoute ses agents et ses skills ; un agent ajoute ses skills ; les liens Markdown locaux vers d’autres skills sont aussi suivis. Une dépendance partagée n’apparaît qu’une fois.
3. Les cases ajoutées automatiquement indiquent **Requis par…**. Retire le choix d’origine pour les libérer ; elles restent incluses si un autre élément en dépend. Le panier récapitule tes choix directs et les dépendances.
4. Donne au kit un nom, un identifiant, une version et une description. Clique **Préparer l’export**.
5. Consulte les instructions, les outils déclarés et **Voir tous les fichiers**. Le kit contient les dossiers complets des skills, avec scripts, références et licences. Les modèles partagés explicitement liés suivent la sélection. Les autres fiches personnelles restent hors du kit.
6. Clique **Exporter le fichier**, puis choisis la destination dans la boîte de dialogue VS Code. Une copie reste accessible dans **Mes kits enregistrés**. Des révisions différentes portant le même identifiant sont conservées séparément.

L’export ne modifie pas les profils source. Il retire les chemins d’origine des workflows et leurs associations à des serveurs MCP locaux. Les commandes de tests, hooks, secrets stockés dans VS Code et autres réglages de machine ne sont pas exportés. Un lien local vers un fichier absent bloque l’export avec son chemin : place la ressource dans le dossier de la skill ou ajoute le profil correspondant. Les références mentionnées seulement en prose ou dans du code ne constituent pas un format de dépendance automatique.

## Importer et installer

**Importer un fichier** ouvre un fichier `.fskit.json` local. L’aperçu indique les éléments sélectionnés, leurs dépendances, les fichiers et leur état à destination : **nouveau**, **identique** ou **conflit**.

L’installation cible `~/.copilot`, `%USERPROFILE%\.copilot` sous Windows, ou `COPILOT_HOME` si VS Code a été lancé avec cette variable :

| Contenu                              | Chemin relatif                       |
| ------------------------------------ | ------------------------------------ |
| Agents                               | `agents/<id>.agent.md`               |
| Skills et ressources propres         | `skills/<id>/…`                      |
| Parcours                             | `feature-studio/workflows/<id>.yaml` |
| Ressources communes du kit d’origine | `feature-studio/kit/…`               |
| Copies des kits personnels           | `feature-studio/kits/*.fskit.json`   |

Un conflit bloque l’installation entière ; aucun fichier différent n’est écrasé. Les fichiers identiques sont conservés. Le host revérifie la destination à l’installation et les contenus après copie. En cas d’échec, il retire les nouveaux fichiers dont les octets correspondent encore à sa copie. Les fichiers édités entre-temps restent préservés. Les autres fenêtres doivent actualiser leur catalogue pour voir les nouveaux profils.

L’aperçu conserve le contenu exact de l’import ou de la composition ; l’installation ne relit pas silencieusement un autre fichier. Il garde jusqu’à huit aperçus par instance du service : si un aperçu a expiré, prépare-le à nouveau. Un fichier invalide dans les kits enregistrés est signalé **À réparer**, sans rendre les kits fournis indisponibles.

## Supprimer un kit ou un agent

Les bibliothèques **Agents** et **Kits** proposent **Supprimer**, puis un aperçu avant **Supprimer définitivement**. L’aperçu énumère les agents, skills et équipes dépendantes retirés. Les ressources partagées avec un autre kit ou encore utilisées par des profils conservés restent en place. Les versions éditables des agents concernés sont retirées des portées personnelle et projet des projets enregistrés ; les profils fournis sont exclus durablement du catalogue sans modifier les fichiers de l’extension.

La suppression est bloquée si un agent concerné figure dans une session **non terminée**, même archivée, dans un sous-plan, dans une composition en attente ou dans l’historique d’une équipe encore active. Les sessions des projets enregistrés sont vérifiées, y compris leur stockage persistant. Un projet inaccessible bloque la vérification. La condition est revérifiée juste avant suppression ; les sessions terminées gardent leurs comptes rendus et historiques. Les projets qui ne sont pas enregistrés dans ce compte ne peuvent pas être inspectés.

Un agent retiré ne réapparaît pas au redémarrage ou lors de l’installation automatique des ressources d’un autre profil. Une création explicite du même identifiant ou un nouvel import de kit peut le recréer. La suppression d’un agent peut retirer du catalogue les kits qui le contiennent ; elle ne réécrit pas les archives et sauvegardes historiques. La révision externe ne permet pas de contourner la protection des agents utilisés.

## Format et limites

Le document JSON contient `format: "feature-studio-kit"`, `schemaVersion: 1`, des métadonnées (`id`, `name`, `description`, `version`), les références choisies dans `roots` et un tableau `files` de chemins relatifs, contenus Base64 et empreintes SHA-256. Une référence est de la forme `workflow:devops`, `agent:fs-devops-plan` ou `skill:devops-inspect`.

Le host valide la structure, les profils, les dépendances, les liens locaux et les empreintes. Il refuse les chemins sortants, alias de chemins, destinations sensibles, collisions de fichiers/dossiers, liens symboliques et configurations MCP actives. Les limites sont de **512 fichiers**, **4 Mio par fichier**, **16 Mio décodés** et **24 Mio de JSON**. Le catalogue lit jusqu’à cent fichiers personnels.

Les empreintes vérifient l’intégrité du fichier, pas l’identité de son auteur. Quelques formats de secrets connus sont refusés ; ce contrôle n’est pas exhaustif. Relis les instructions et scripts d’un kit reçu avant d’autoriser leur utilisation. L’installation copie des ressources : elle ne les exécute pas et n’active aucune connexion.

Les avatars sont des identifiants intégrés à KerAI ; le format ne transporte pas de nouveaux avatars arbitraires. Le format portable ne remplace pas le manifeste historique du kit Copilot. La commande historique d’installation reste disponible pour compatibilité ; l’écran Kits permet de choisir séparément les six kits.

Le kit CI/CD et livraison inclut sept profils, dont le **Rédacteur de PR** pour la création et le **Pull Request Administrator** pour préparer des interventions sur une PR existante. Leur modèle se règle dans le catalogue Agents ; les instructions d’accompagnement et le contexte se règlent par session dans Livraison.
