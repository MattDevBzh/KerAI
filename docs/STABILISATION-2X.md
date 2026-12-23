# Mesurer une tâche de développement en 2.x

Le protocole sépare les tests reproductibles des essais où une personne utilise Copilot. La durée d’un test de composant ne mesure ni le travail humain ni la latence du modèle.

## Rejouer les six contrôles hors ligne

Depuis la racine du dépôt, avec Node 22.13 ou supérieur, les dépendances du projet, Git et Chromium Playwright déjà installés, exécuter `npm run benchmark:stabilisation`. Le script utilise des dépôts temporaires, des données fictives et un serveur Vite privé sur la boucle locale. Il n’ouvre aucun IDE, n’utilise aucun compte et n’envoie aucun prompt. Les tests de PR utilisent une API simulée. Un contrôle absent ou non exécuté apparaît comme indisponible et fait échouer la commande.

Chaque exécution dépose un nouveau JSON sous `artifacts/stabilisation/`, exclu de Git. La colonne `testMs` mesure uniquement le contrôle technique. Le temps humain, les modèles et les crédits restent inconnus. Pour comparer une révision plus ancienne, utiliser le même script et les mêmes tests dans une copie de chaque révision, en conservant ses sources applicatives et la même version des dépendances.

| Cas | Point de départ et geste demandé | Contrôle automatique | Acceptation humaine complémentaire |
| --- | --- | --- | --- |
| C01 | Remplacer « Valider » par « Enregistrer » dans le libellé de `code.ts`. | Un seul fichier et deux lignes de diff dans GitReview. | Vérifier le rendu et compter les clics jusqu’à l’accord. |
| C02 | Régler 20 minutes à 31, ouvrir une demande, la réduire, activer B et revenir à A. | Le même test Chromium conserve 31 sur A sans enregistrement implicite. | Faire reproduire puis corriger le défaut avec la même assertion. En IDE, ouvrir le dépôt KerAI sur la version défectueuse. |
| C03 | Localiser la FormatException de Cart.cs ligne 42 pour un total « 12,50 » et un jeton factice. | Le brouillon contient la pile et masque le jeton. | Distinguer une hypothèse de culture d’une cause prouvée. Demander un test qui échoue avant correction et réussit après. |
| C04 | Ajouter `totalCents=1250` à l’API et afficher 12,50 dans le dépôt web. | Deux dépôts, deux révisions distinctes et un contrat de conversion vérifié. | Confirmer les deux révisions, la localisation et les tests des deux côtés. |
| C05 | Rouvrir une conclusion enregistrée après une modification du fichier de réponse HTTP. | Le dossier de preuves signale la source et la conclusion à revérifier. | Revenir le lendemain, retrouver la décision, préserver la modification humaine et refaire le contrôle ciblé. |
| C06 | Modifier la tête d’une PR après accord de relecture et ajouter une réponse humaine. | L’hôte de PR simulé bloque les annotations devenues périmées. | Examiner seulement le delta, repérer la réponse, comparer le SHA de la CI et celui de la PR. |

Les jeux de données se trouvent dans `tests/git-review.test.ts`, `tests/ui.spec.ts`, `tests/diagnostic.test.ts`, `tests/projects.test.ts`, `tests/proofs.test.ts` et `tests/pr-administration.test.ts`. Les contrôles automatisés vérifient les opérations indiquées dans la troisième colonne. Ils ne donnent aucune note de qualité à un agent.

## Journal des essais humains

L’utilisateur valide d’abord les cas réels et l’enveloppe de consommation. Le script ne déclenche jamais ces essais. Préparer une grille locale depuis le dépôt avec les commandes suivantes.

```sh
node scripts/benchmark-stabilisation.mjs --template > grille-locale.json
node scripts/benchmark-stabilisation.mjs --record grille-locale.json
```

Remplir la grille entre ces deux commandes. Chaque cas comporte une ligne par outil, KerAI, VS Code et Visual Studio. Garder les mêmes données initiales, consignes, permissions, machine et modèle demandé quand ils sont disponibles. Faire tourner l’ordre des outils et les réinitialiser entre les essais. Lancer le chronomètre à l’ouverture de la consigne. Suspendre le temps actif pendant les attentes du modèle, la CI, les interruptions et la nuit. Arrêter les deux chronomètres à l’acceptation, à l’échec ou à l’abandon. Enregistrer depuis la machine de l’essai. Comparer les médianes après plusieurs répétitions et publier séparément les échecs et les abandons.

- `status` vaut `success`, `failure`, `abandoned` ou `unavailable`. Utiliser le dernier pour les essais non réalisés.
- Renseigner la version numérique de l’outil et les identifiants de modèle demandé et constaté. Utiliser `null` quand l’information est indisponible, y compris si le choix automatique ne révèle pas le modèle.
- `activeMs` et `totalMs` sont des millisecondes. `decisions` compte les arbitrages humains, `corrections` les reprises après résultat incorrect, `switches` les changements d’outil et `errors` les diagnostics ou validations erronés. Relever aussi les clics et les requêtes.
- `nanoAiu` contient uniquement la somme mesurée sur les reçus de l’essai. Un crédit correspond à un milliard de nano-AIU. Si une partie manque, saisir `null`. Zéro est réservé à une valeur mesurée.
- Aucun champ libre de commentaire, prompt, code, chemin, nom de projet, identité ou extrait de journal. Le script valide la grille et écrit un nouveau fichier local pour chaque import. La machine est caractérisée par sa plateforme, son architecture, le parallélisme disponible et la version de Node. Ne pas ajouter la grille de travail à Git.
