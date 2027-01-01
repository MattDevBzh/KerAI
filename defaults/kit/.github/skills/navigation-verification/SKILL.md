---
name: navigation-verification
description: "Éprouver le résultat métier après un rejeu KerAI sur une recette figée. Distinguer une panne d’accès d’un critère fonctionnel non satisfait."
---

# Vérifier après l’arrivée

Reprends la révision, le rôle, l’identité et les paramètres acceptés pour cette tentative. Si le scénario dépend de l’ordre des actions, vérifie que le reçu confirme les transitions requises. Une arrivée reconnue directement ne couvre pas ce chemin.

Teste séparément l’effet métier. Par exemple, après « sauvegarder », attends le retour de l’interface puis rouvre la même fiche et vérifie la valeur persistée. Si la navigation échoue avant l’action, indique le point de blocage. Si l’arrivée réussit et que la valeur est fausse, conserve le cas et transmets le défaut du produit.

Pour comparer les états, utilise studio_browser_capture à dimensions et données constantes. Relie reçu, capture et résultat aux critères. Distingue tout contrôle restant et l’acceptation humaine. Ne répare pas la recette en cours de test. Transmets le changement d’accès au Navigateur. Aucun ajout de mécanisme de navigation, endpoint ou reporter au projet cible.
