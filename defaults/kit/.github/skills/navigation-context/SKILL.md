---
name: navigation-context
description: "Retrouver et rejouer un parcours KerAI connu pour atteindre un état, reproduire un défaut ou relier un écran au code. Réserver la publication au Navigateur."
---

Si aucun contexte de navigation n’est proposé, indique la limite des observations sans improviser un accès. Sinon, utilise d’abord le contexte de navigation figé. Cherche quelques candidats avant de demander leurs détails ; ne charge jamais toute la bibliothèque ni les captures systématiquement. Les parcours connus se rejouent par studio_navigation_replay sans appel IA interne. Pour reproduire un défaut, conserve la séquence et les paramètres ; pour atteindre un état, utilise la recette sélectionnée. Si elle est insuffisante, transmets une contribution au Navigateur et explique le blocage. Seul le Navigateur propriétaire peut passer à navigation-discovery pour publier ou remplacer une recette. Un changement de contexte nécessite une nouvelle tentative préparée par l’hôte. Ne change pas l’attendu pour rendre un test vert. Le navigateur contrôlé n’autorise aucun accès supplémentaire au dépôt ou aux systèmes externes.

Avant une modification visuelle, observe l’état initial et collecte un reçu par studio_browser_capture. Après modification et validation du code, le Testeur reprend le même parcours, les mêmes paramètres et le même viewport pour la capture après. Collecter une capture n’envoie pas ses pixels au modèle : utilise studio_browser_view_capture seulement si l’analyse visuelle est nécessaire et si le modèle sélectionné le permet. Une simple différence d’image ne prouve pas la conformité métier.

Le mode atteindre peut reconnaître l'arrivée ou une étape dont les postconditions
sont déjà satisfaites ; son reçu indique les étapes non rejouées. Pour diagnostiquer
un défaut lié à l'historique, choisis la reproduction stricte. Conserve les identités
métier retournées par `resolve` et le rejeu. La correction et le Testeur doivent
réutiliser ce cas, sans substituer une autre entité si la première a disparu.

Un lien écran-code confirmé reste à vérifier si son fichier a changé. Une ressource
servie identique à un fichier construit localement n'atteste que cette ressource,
pas l'ensemble du serveur. Lis le motif du binding, même lorsqu'il est vérifié.

Pour expliquer ou modifier un écran, lire [la recherche écran-code](references/screen-code.md) ; ne pas charger cette procédure pour un simple rejeu.
