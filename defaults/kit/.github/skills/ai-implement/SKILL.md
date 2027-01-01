---
name: "ai-implement"
description: "Implémenter par tranche un comportement applicatif accepté et vérifier son diff. Réserver les effets de pipeline au parcours CI/CD."
---

# Construire et vérifier

Repère le résultat attendu, les critères et les décisions déjà approuvées. Dans une étape de développement, implémente le plan validé. En session libre, propose un mini-plan et respecte le point d’accord demandé par KerAI. N’exige pas un second cadrage pour un choix déjà tranché.

Lis les fichiers, leurs appelants et un exemple voisin avant d’éditer. Préserve les changements préexistants. Livre une tranche complète et cohérente, sans nettoyage annexe ni infrastructure spéculative. Traite les erreurs et états transitoires du contrat, pas seulement le cas nominal.

Ajoute les tests de comportement qui apportent une preuve utile. Pour un défaut reproductible, observe le test échouer pour la bonne raison puis passer après correction, si l’exécution est permise. Ne restaure pas le travail humain pour fabriquer un rouge historique. Si la tâche ne justifie pas de test nouveau, utilise les contrôles existants pertinents.

Dans une session native, utilise les outils réellement proposés et les commandes locales autorisées. Dans un mode Studio restreint, utilise le runner configuré ; ne contourne pas son absence par un shell. Une commande de vérification ne donne aucun droit de publier, installer ou déployer. Ne répète pas un contrôle actuel sur les mêmes fichiers sans raison.

Relis le diff final. Rends résultat, fichiers, critères couverts, commandes et résultats réellement vus, limites et prochaine décision. Si les preuves manquent, écris « non exécuté » ou « non établi ». En cas d’échec inexpliqué, applique le diagnostic au lieu d’affaiblir une assertion.

Avant de conclure, parcours une opération interrompue puis reprise. Si une écriture peut être rejouée, vérifie par exemple qu’une réponse tardive ne remplace pas l’état plus récent. Si une nouvelle migration, un droit supplémentaire ou une modification de pipeline devient nécessaire, isole l’impact et le point à décider avant de l’engager.
