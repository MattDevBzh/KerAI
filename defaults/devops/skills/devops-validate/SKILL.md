---
name: devops-validate
description: "Évaluer un test Azure DevOps déjà exécuté par l’humain. Comparer les preuves de la tentative aux références du formulaire et au guide accepté."
---

Lis le guide approuvé, les critères et le diff. Appelle studio_devops_verify_test sans paramètre : les références de test appartiennent au formulaire humain. Le host vérifie dépôt, pipeline, build, branche, SHA, résultat, stages attendus, artefacts demandés, tests publiés si requis et cohérence du workspace. Il conserve une preuve horodatée rattachée à la tentative. Il ne crée ni ne lance de pipeline.

Interprète les observations : stage absent/ignoré, résultat partiel, campagne vide, mauvais SHA, échec, collecte incomplète ou refus d’accès ne valent pas validation. Un succès purement technique ne suffit pas si le guide attendait un résultat fonctionnel différent. Inspecte la définition à la révision du build si disponible via studio_devops_inspect et relève les inconnues concernant les cibles et connexions. Pour une précision, utilise studio_ask_human si disponible. Un identifiant donné en conversation ne modifie pas le formulaire. Une référence erronée exige une correction par l’humain dans le formulaire et une nouvelle collecte hôte sur la tentative correspondante.

Rends pour chaque critère l’attendu, l’observé, la source et le verdict. Sépare déclaration humaine d’isolation, preuves distantes, cohérence locale et observations non vérifiables. La collecte ne lit pas les logs, secrets, permissions Azure, contenus d’artefacts ou ressources déployées : ne prétends pas les avoir vérifiés.

Exemple. Le build du bon commit est vert, mais l’étape qui devait exercer le cas négatif a été ignorée. Cite l’étape et le critère non couvert, puis demande une preuve de ce chemin. Si seule la présence d’un artefact est attestée, son contenu et sa mise en service restent à établir.

Termine avec un bloc feature-studio-review : pass seulement si le résultat attendu est étayé, sinon changes_requested avec les blocages précis. L’approbation hôte exige aussi une preuve réussie ; un texte positif ne peut la remplacer. Propose les corrections ou compléments nécessaires sans relancer le test, nettoyer les ressources ou promouvoir en production.

En mode natif, découvre cet outil dans le catalogue différé si nécessaire ; sa présence dans le profil ne prouve pas son chargement. S’il est indisponible, indique le blocage sans remplacer une preuve hôte par une exécution improvisée.
