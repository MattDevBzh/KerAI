# Canvas dans KerAI

Un Canvas est un espace de travail partagé avec l’agent dans une session : document Markdown, tableau de tâches ou prototype HTML interactif. Ouvre **Canvas** dans l’en-tête de la session pour travailler à côté de la conversation, ou agrandis le panneau pour te concentrer sur le contenu.

## Retrouver et réutiliser son travail

Les Canvas sont enregistrés avec leur session et restent disponibles après fermeture de KerAI. La liste **Sessions** affiche leur nombre et sa recherche retrouve aussi leurs titres.

**Atelier → Canvas** rassemble les modèles disponibles dans ton profil KerAI, quel que soit le projet. Dix modèles sont fournis : plan de travail, décision d’architecture, journal de diagnostic, tableau, matrice de recette, dossier d’audit, trame de présentation, dossier de livraison, rétrospective et prototype interactif. Les champs initiaux distinguent propositions, observations et preuves manquantes. Tu peux créer tes propres modèles ou utiliser **Enregistrer dans l’Atelier** depuis un Canvas de session. Cette action copie son contenu : retire les informations particulières au projet avant de le réutiliser.

**Utiliser** crée une copie indépendante dans la session choisie. Modifier cette copie ne change ni le modèle ni les autres sessions. La bibliothèque est commune aux sessions du même profil local ; elle n’est pas synchronisée entre ordinateurs.

## Modifier avec l’agent

L’agent dispose des outils Canvas natifs de Copilot dans les sessions natives en écriture. Il peut créer, lire et mettre à jour les Canvas de la session. Ses changements apparaissent dans le panneau. Demande par exemple : « Crée un Canvas pour comparer ces trois approches » ou « Mets à jour le tableau avec les étapes restantes ».

Tu peux modifier le même contenu dans **Modifier**. Si l’agent change une version pendant ta saisie, KerAI conserve ton brouillon et signale le conflit. **Comparer les versions** permet de consulter les deux contenus avant de reprendre l’édition. L’historique conserve les cinq versions précédentes ; restaurer une version crée une nouvelle révision.

Les tableaux servent au suivi du travail. Une carte terminée ne valide aucune étape et ne lance aucune commande. Les validations de session restent dans le parcours habituel.

## Prototypes HTML et export

Le modèle Prototype permet d’ajouter une tâche fictive et de comparer les états normal, vide, chargement et erreur. Ces interactions restent dans l’aperçu.

Le bouton d’aperçu exécute le HTML et son JavaScript dans une vue isolée du desktop. Le prototype doit être autonome : styles et scripts intégrés, images en données locales au document. Il n’accède ni au réseau, ni aux fichiers de ton ordinateur, ni aux commandes KerAI. Les clics dans l’aperçu ne modifient pas le contenu enregistré ; les modifications durables passent par l’éditeur ou l’agent.

**Exporter** enregistre un document Markdown, un tableau JSON ou un fichier HTML à l’emplacement choisi. Le fichier HTML exporté est un document ordinaire : l’isolation propre à KerAI ne s’applique plus lorsqu’il est ouvert ailleurs.

## Compatibilité

L’intégration utilise le fournisseur Canvas du SDK officiel `@microsoft/copilot-sdk` 2.0.9. Le protocole est testé avec Copilot CLI 1.0.122 sous Windows et Linux dans la CI ; garde ton CLI à jour. Si les outils ne sont pas disponibles, KerAI l’indique avant d’envoyer le prompt. Les sessions en lecture seule n’exposent pas ces outils.

Cette version fournit les Canvas KerAI. Elle ne charge pas les extensions Canvas externes du Copilot App. L’aperçu HTML interactif est disponible dans KerAI Desktop ; les documents et tableaux sont aussi consultables dans l’extension de transition.

Le stockage des sessions passe au format 17. Les sessions précédentes sont reprises automatiquement ; une ancienne version de KerAI ne peut plus ouvrir ce nouveau format. Ferme l’application et sauvegarde ton profil avant de revenir à une ancienne version.
