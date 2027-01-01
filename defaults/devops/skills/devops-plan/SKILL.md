---
name: "devops-plan"
description: "Préparer un changement CI/CD ou IaC avant édition. Déterminer les cibles, le périmètre d’impact, les preuves et la reprise sur un environnement isolé."
---

# Du besoin au plan d’exploitation

Lis pipelines, templates, scripts appelés, IaC et documentation utile. Reformule le résultat attendu ; confronte-le au système actuel. Une solution plus simple sans nouvelle ressource reste une option. Les faits Azure DevOps sont à collecter seulement si nécessaires, avec les identifiants réellement observés.

Décris sources et artefacts, déclencheurs, identités, environnements, dépendances, reprise et rollback. Un nom « test », une branche ou un what-if ne prouve pas l’isolation des connexions, backends, registres, données et ressources. Distingue changement local, collecte distante et mutation distante.

Le plan réunit critères observables, alternatives et choix, fichiers/contrats à modifier, ordre des tranches et dispositif de test. Couvre les échecs pertinents : branche interdite, paramètres absents, artefact manquant, stage ignoré, code retour et relance. Identifie ressources et identités de test, budget éventuel, nettoyage et preuves attendues.

Consulte devops-azure-preflight pour une infrastructure Azure ; un pipeline Azure DevOps sans IaC ne le rend pas applicable. Demande uniquement les décisions ou accès indispensables. Le livrable reste en lecture seule et ne lance aucun pipeline.

Construis une table courte par événement réel, par exemple PR, intégration et lancement manuel. Associe à chacun la référence attendue, les étapes permises, la cible interdite et le signal d’arrêt. Pour une promotion, précise comment identifier le même artefact à chaque étape et à quel moment une restauration des données serait nécessaire.
