# Choisir le bon parcours

| Situation | Parcours | Résultat à examiner |
| --- | --- | --- |
| Comprendre le projet ou apporter une retouche simple | Session libre | Réponse directe ou mini-plan suivi du résultat et des contrôles |
| Faire un changement précis avec un second regard | Petite évolution relue | Diff ciblé et relecture indépendante |
| Corriger un bug intermittent ou une lenteur | Correction de bug | Même cas avant et après, témoin sain, limites de mesure |
| Concevoir une nouvelle fonctionnalité | Nouvelle feature | Critères ACxx reliés au diff, aux tests et à la revue |
| Traiter un parcours web à fort impact | Feature avec recette et contre-exemples | Tests, rapport visuel et rapport des contre-exemples sur la version concernée |
| Examiner une modification existante | Code Review | Scénarios de régression localisés et portée de la lecture |
| Reproduire une référence ou revoir une interaction | Interface et expérience | Référence, états réalisés et recette réelle à dimensions comparables |
| Modifier un pipeline ou son infrastructure | DevOps | Plan, diff local, guide puis preuves du test manuel sur le bon commit |
| Apprendre à accomplir une tâche | Documentation technique | Plan sourcé, document corrigé et annexe des vérifications |
| Faire comprendre ou décider en temps limité | Présentation et préparation | Trame, diapositives, guide personnel et contrôle croisé |
| Comprendre un projet et prioriser les changements | Audit de code et restitution | Dossier brut, deux lectures adaptées et revue de fidélité |

## Donner un bon point de départ

Par exemple, « Quand je rouvre un devis après une coupure, je veux retrouver la dernière saisie, même si la reconnexion est lente. Voici les étapes et la capture. Le devis déjà envoyé doit rester intact. » L’agent cherche les détails accessibles et demande uniquement les décisions qui changent le résultat.

## Suivre et reprendre

- Le superviseur pilote les missions. Le coordinateur prépare une carte Sous-plan si plusieurs tâches le justifient. L’observateur analyse après coup une session à partir de sa trace.
- Le Navigateur apprend une recette seulement si l’accès manque ou a changé. La qualité vérifie ensuite l’effet métier. Les campagnes visual et counterexample demandent une commande KerAI configurée et le reporter Playwright.
- En cas d’échec, conserve le cas, la version, les preuves et la prochaine observation utile. Après correction, vérifie les contrôles affectés.
- Pour livrer, sélectionne les fichiers entiers et vérifie l’aperçu. Le titre de commit, la rédaction d’une nouvelle PR et les interventions sur une PR existante sont trois opérations distinctes.

Un Canvas sert à comparer ou à préparer. Une interaction dans un prototype HTML reste temporaire. Une carte cochée ne valide aucune exécution.
