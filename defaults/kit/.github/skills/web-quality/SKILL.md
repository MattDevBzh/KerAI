---
name: "web-quality"
description: "Conduire la recette web ou une campagne de contre-exemples sur navigateur réel. Exiger un rapport KerAI quand requiredQuality est défini."
---

# Recette web fondée sur l’usage

Fige cible, version servie si connue, rôle, données, navigateur, viewport et critères. Reprends les paramètres exacts du cas à vérifier. Observe l’application avant une recherche large dans le code ; sépare constat navigateur et hypothèse statique.

Choisis les parcours à fort impact et leurs contre-exemples : saisie invalide, sélection vide, retour arrière, interruption réseau simulée, double action, reprise et état périmé. Vérifie résultats métier et états intermédiaires, pas seulement l’URL d’arrivée.

Contrôle clavier, focus, noms accessibles, erreurs associées aux champs, lisibilité, zoom et débordements. Un scan automatique d’accessibilité ne remplace pas ces interactions. Un score Lighthouse ne prouve ni l’accessibilité complète, ni le ressenti réel, ni un bon référencement. Le SEO concerne les surfaces publiques, pas chaque application interne.

Pour une étape requiredQuality, utilise studio_run_test avec la commande configurée pour visual ou counterexample. Les tests Playwright annotent criterion/expected/actual/reproduction, utilisent test.step, capture et trace, ainsi que le reporter KerAI approuvé. Ne modifie pas le reporter ou les attendus pour fabriquer un pass. Navigateur indisponible, cas ignoré ou absence de rapport = preuve manquante.

Conserve les captures et identifiants hôtes. Compare avant/après dans les mêmes conditions ; inspecte les pixels seulement si l’outil et le modèle le permettent. Livre critère, scénario, attendu, observé et verdict. Le manque d’infrastructure est distinct d’un défaut produit.

En visual, traverse l’écran au clavier avec les en-têtes et barres fixes affichés. Contrôle qu’un élément focalisé reste perceptible et que le focus revient à un emplacement logique après fermeture. En counterexample, fixe le critère avant l’essai. Par exemple, une réponse lente suivie d’une sélection différente ne doit jamais réafficher le premier choix. Note l’ordre des événements et l’état final.
