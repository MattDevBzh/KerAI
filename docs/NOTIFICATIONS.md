# Notifications et tâches

La cloche compte les demandes qui restent **à traiter**. Un point signale celles que tu n’as pas encore ouvertes. Lire le détail enlève le point et conserve la demande dans le compteur.

## Traiter une demande

Ouvre la cloche ou clique sur une alerte du bureau. Une alerte unique ouvre directement le détail. Plusieurs arrivées au même relevé donnent une alerte groupée. Le tableau permet de chercher par numéro, titre, auteur, projet ou groupe et de filtrer par origine.

Clique sur une ligne pour lire l’extrait, retrouver le destinataire et ouvrir le ticket, la discussion de PR ou la session.

- **Ignorer** range la demande dans **Historique → Ignorées**.
- **Valider** la range dans **Historique → Validées**. Cette action est locale. Elle laisse le ticket, la PR et les décisions de session inchangés.
- **Créer une tâche** reprend le titre et le lien. Tu peux modifier l’intitulé, ajouter une note et choisir ou créer une rubrique.

Les notifications classées peuvent revenir dans **À traiter**. Un nouveau commentaire sur le même ticket reste une demande distincte.

## Suivre tes tâches

**Mes tâches** distingue les tickets, les PR, KerAI et les tâches personnelles par leur icône et leur couleur. Le regroupement par provenance affiche les rubriques sur les lignes. Le regroupement par rubrique rassemble par exemple une PR et deux tickets sous « Sprint 24 ». **Nouvelle tâche** fonctionne aussi sans connexion Azure.

Coche une tâche pour enregistrer sa date de fin dans **Historique → Tâches terminées**. Tu peux la rouvrir depuis son détail. Une tâche issue de KerAI reste dans ta liste même si la session est archivée.

## Alertes KerAI

Une session terminée est classée automatiquement quand tu la consultes au premier plan. Si tu es déjà dessus, la fin de session passe directement dans l’historique. Une demande de réponse ou de validation reste à traiter tant que la décision est attendue, sauf si tu la classes toi-même. Ouvrir la session ne répond à aucune question.

## Configurer Azure DevOps

Connecte Azure DevOps dans un projet approuvé et visible, puis ouvre **Cloche → Abonnements**. KerAI réutilise la connexion du projet. Les droits de lecture utiles sont **Work Items** pour les tickets, **Code** pour les PR, **Identity** pour les groupes et **Notifications** pour les abonnements. Le détail du relevé indique les accès manquants et les groupes suivis. Une erreur sur les abonnements laisse les mentions directes accessibles si les droits sur les tickets ou les PR le permettent.

Trois choix sont proposés.

- Les mentions directes et tous tes groupes connus sont suivis par défaut.
- Le mode avec abonnement actif garde les mentions directes et les groupes associés à une règle active visible, en tenant compte des désabonnements signalés par Azure.
- Le mode individuel limite le suivi à ton identité.

Les [abonnements personnels](https://learn.microsoft.com/en-us/rest/api/azure/devops/notification/subscriptions/list?view=azure-devops-rest-7.1) et les [abonnements de groupe](https://learn.microsoft.com/en-us/rest/api/azure/devops/notification/subscriptions/query?view=azure-devops-rest-7.1) servent à identifier les destinataires. KerAI laisse les règles Azure intactes. Il ne reproduit ni leurs filtres d’événements ni leur distribution par e-mail. Une règle de groupe active suffit à inclure ce groupe dans le deuxième mode.

## Fréquence et couverture

Le suivi fonctionne pendant que KerAI est ouvert. L’intervalle par défaut est de trois minutes. Choisis une, trois, cinq ou quinze minutes, suspends Azure ou coupe les alertes du bureau indépendamment. Le système d’exploitation doit autoriser les notifications de KerAI. L’actualisation manuelle renouvelle aussi la liste des groupes et des abonnements.

- Le premier relevé importe silencieusement les mentions de la dernière heure et les demandes de relecture en attente. Les anciens messages ne déclenchent pas une rafale d’alertes.
- KerAI lit les commentaires des tickets modifiés, par lots de 30 tickets, et parcourt les PR actives du dépôt par lots de 12. Sur un projet chargé, plusieurs passages peuvent être nécessaires. Une PR fermée entre deux passages peut échapper au relevé.
- Les mentions reposent sur les identifiants Azure. Un prénom tapé en texte libre ne suffit pas. Le relevé se limite à 150 commentaires récents par ticket, aux dix dernières révisions pour confirmer une affectation et aux discussions de PR renvoyées par Azure.
- Les demandes de relecture sont déduites des relecteurs en attente sur les PR actives hors brouillon. Sur une PR déjà suivie, la date indique quand KerAI a constaté la demande. Lors du premier passage sur une PR, KerAI affiche sa date de création.
- En cas d’échec de connexion ou de limitation par Azure, les relevés automatiques s’espacent. Consulte **Détails du relevé** pour les erreurs et les lectures partielles.

Les intitulés, extraits, liens, dates, tâches et préférences restent dans `cockpit/notifications.json` sous le dossier de données KerAI de ce poste. Les onglets partagent ce fichier. Il reste sur le poste quand tu déconnectes un projet. Les jetons et les adresses de livraison des abonnements n’y sont pas enregistrés. Aucun serveur de réception supplémentaire n’est requis.
