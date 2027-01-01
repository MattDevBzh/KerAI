---
name: "ai-debug"
description: "Isoler la cause d’une anomalie, d’un test rouge ou d’un échec intermittent avant correction. Utiliser une mesure comparative pour une lenteur."
---

# Remonter à la première divergence

Capture l’attendu, le symptôme exact, la version, les entrées et les conditions du dernier succès. Compare le même scénario sain et défaillant. Réduis les étapes sans perdre le défaut. Pour un cas intermittent, donne le nombre d’échecs sur le nombre d’essais avec les conditions de chacun. Conserve identités et historique de navigation.

Suis la donnée de l’entrée au résultat. Repère la première frontière où elle n’a plus la valeur prévue et vérifie aussi l’appelant. Pour les deux explications les plus crédibles, écris la prédiction, le fait qui l’infirmerait et le contrôle le moins coûteux qui les départage.

Exemple pour une ligne absente après sauvegarde. Si la relecture depuis la source la retrouve, examine le filtre et l’état local. Si la source ne la retrouve pas, vérifie d’abord la cible, la réponse d’écriture et le moment de la lecture. Un rechargement réussi ne tranche pas à lui seul.

Teste une variable à la fois avec les moyens permis. Écarte les erreurs de fixture, d’horloge et d’environnement. En cas d’impasse, conserve les résultats négatifs et indique la mesure manquante. Termine par une reproduction, le degré de certitude, le correctif proposé et le test qui le démontrerait. Aucune modification du produit pendant le diagnostic.

Si tu dois conserver le détail, le modèle de [journal de diagnostic](../../../templates/debug.md) est facultatif.
