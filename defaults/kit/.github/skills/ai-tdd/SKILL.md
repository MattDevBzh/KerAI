---
name: "ai-tdd"
description: "Concevoir, écrire et éprouver un test de comportement ou une régression. À utiliser pour modifier la suite, y compris si le correctif existe déjà."
---

# Des tests qui peuvent réellement contredire le code

Pars du besoin et de l’interface publique observable avant de lire l’algorithme du correctif. Lis les tests voisins et le vocabulaire du domaine. Choisis le niveau le plus direct qui démontre le contrat : unité, intégration ou parcours réel.

Pour chaque cas important, associe critère, préconditions, action, attendu indépendant et preuve. Choisis les limites, erreurs et interactions susceptibles d’échouer ; un objectif arbitraire de couverture ne remplace pas ce choix. Ne recalcule pas l’attendu avec la même logique que le code et ne teste pas ses fonctions privées par commodité.

Quand la mission demande une boucle test-first : un comportement, un test rouge pertinent, une correction minimale, puis le même test vert. Avance par tranches verticales. Un échec de compilation ou de fixture ne prouve pas le bug. Si le correctif existe déjà, signale que le rouge avant correction n’a pas été observé.

Maîtrise horloge, aléatoire, réseau et nettoyage avec les mécanismes du projet. Attends un état observable plutôt qu’un délai arbitraire. Mocke une frontière externe quand cela convient, sans présenter le résultat comme une intégration réelle. N’altère pas une attente valide pour faire passer la suite.

Exécute via les capacités offertes : studio_run_test pour les rapports hôtes ; terminal natif pour les commandes autorisées. Une preuve automatique exige une commande reconnue et un résultat courant. Le rôle Qualité modifie tests et fixtures ; il transmet les correctifs de production au développeur.

Éprouve l’assertion mentalement. Un faux correctif qui renvoie toujours le premier résultat passerait-il ? Varie l’entrée ou vérifie un effet persistant. Pour une liste triée, utilise des données initialement dans le désordre, dont deux clés à égalité si l’ordre secondaire est contractuel.

Rends critère, scénario, attendu indépendant, résultat observé, périmètre réellement exécuté et trous de couverture.

Si tu dois conserver le détail, le modèle de [tableau de vérification](../../../templates/tests.md) est facultatif.
