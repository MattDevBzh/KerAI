# KerAI Desktop 3.2 — Superviseur et Supervision

La barre du cockpit donne accès à **Superviseur** et **Supervision**. Une session ouverte propose aussi **Mon atelier**. [Installer KerAI Desktop](DESKTOP.md#installation) ou [choisir un parcours de l’Atelier](../defaults/kit/GUIDE-QUOTIDIEN.md).

## Essayer un lot

1. Ouvrir KerAI Desktop. Depuis les sources, lancer `npm run dev:desktop` après installation des dépendances du projet. Utiliser un dépôt Git de test avec une branche et un premier commit. Dans **Accès**, vérifier quels projets peuvent apparaître dans Supervision. La conversation locale fonctionne sans Copilot.
2. Ouvrir **Superviseur**. « Ce qui bloque », « Depuis mon dernier point », « À suivre » et « Ouvre le bureau de #42 » interrogent les faits locaux. Pour une synthèse par Copilot, autoriser les résumés puis choisir explicitement un projet dans la conversation. Le modèle reçoit la question, au plus 40 résumés du projet choisi et les quatre derniers échanges de ce projet. Il ne dispose d’aucun outil d’exécution. Les réponses disparaissent après 24 h et sont purgées à la prochaine écriture. La révocation supprime les réponses enregistrées pour le projet.
3. Depuis **Tickets**, **Superviseur** ou le tableau, ouvrir **Préparer un lot**. Pour « Prends #42 et #43 », choisir les fiches dans les résultats du projet actif. Compléter le résultat attendu, les critères, les exclusions, la branche affichée, l’équipe et le prérequis éventuel. Un besoin libre fonctionne sans forge. Le lot accepte jusqu’à 12 volets.
4. Vérifier l’aperçu. **Confirmer les sessions sans démarrer** crée ou rattache les sessions sur les copies ouvertes. Le tableau sélectionne le lot. Un volet en erreur reste visible. Corriger la cause et réessayer les lignes en attente, ou retirer un aperçu devenu caduc et le préparer de nouveau.
5. Le haut de la carte ouvre **Mon atelier**. Son pied ouvre le dossier. Pour lancer le pilote, choisir une durée et un nombre d’appels, puis autoriser la mise en file. L’écriture est désactivée par défaut. Les permissions natives restent manuelles. Utiliser le Fil pour les questions, décisions et validations. À un point d’arrêt, renouveler le mandat depuis le dossier ou le retirer pour reprendre la main.
6. Dans **Mon atelier**, choisir une étape du carnet pour l’épingler. Le suivi automatique retrouve l’intervention courante. Échap revient à la vue d’origine. **Aujourd’hui** regroupe les décisions et échéances. **À suivre** simule l’ordre sans réserver de ressource.
7. Dans le dossier, revérifier les preuves et consulter les écarts, la consommation connue et les reçus de livraison. Une validation locale ne garantit ni la compatibilité avec la cible, ni le déploiement, ni l’effet en usage.

## Versions et critères de passage

Les identifiants reprennent les 35 fiches des étapes 0 à 5. Les fonctions de 3.3 sont hors périmètre.

| Palier | Fiches | Fonction disponible et limite de vérification |
| --- | --- | --- |
| Préparation | S-01 | Six scénarios de stabilisation, BUG-58, US-43 et reprise après coupure. Le journal humain reste à renseigner sur 2.14 et V3 dans les mêmes conditions. |
| 3.0 | K-01 à K-03, S-02 | Identité du dépôt, révision, rattachement explicite et suivi par session. Les configurations non couvertes, dont les worktrees et les sessions multi-dépôts, restent dans le Fil. Utiliser un volet par dépôt. |
| 3.0 | K-04, S-03, S-04 | Vue Aujourd’hui, résumé local, consultation Copilot sur accord, marque de lecture et journal. La Tour de contrôle conserve ses fonctions de consultation. Le chat permet de préparer une action. Les boutons portent les accords. |
| 3.0 | S-05 à S-07, K-05, K-06 | Sélection de tickets, lecture de la source, critères par ligne, dépendances vers les lignes précédentes et reçus par volet. Les choix métier et les conflits de contrat entre dépôts demandent une décision humaine. |
| 3.0 | K-07, K-08, S-08 | Réservation, vérification avant l’appel, durée de 1 à 240 minutes, 1 à 20 appels et budget de session. Le Fil reste la source des décisions. Un gel bloque les nouveaux départs. Une tentative déjà envoyée peut finir. |
| 3.0 | K-09 à K-12 | Conservation des résultats hôte et de leur empreinte, distinction reproduction et recette, comparaison avec le contenu courant et un commit propre. Une sortie ambiguë est non concluante. Confirmer humainement que l’assertion en échec est celle du défaut initial. Le pilote conserve les compteurs et borne à deux les corrections configurées. |
| 3.0 | V-01 à V-07 | Cinq bureaux, relais animés sur changement observé, pile des décisions, filtre de lot et carnet épinglé. Les tests de projection couvrent R1, R2 et R4. Le parcours Electron couvre notamment la cible du bureau, R3, le clavier, une largeur de 835 pixels, la réduction des mouvements et la relance. La recette humaine chronométrée sur les deux OS reste ouverte. |
| 3.1 | S-09, S-10, V-08 | Un départ à la fois par défaut. Le réglage à deux autorise un mandat de lecture et un mandat avec écriture sur deux projets distincts. La file tient compte des prérequis, de la priorité et de l’ancienneté. Au retour d’une interruption prolongée, revérifier les mandats. La concurrence réelle sur deux fenêtres et deux OS reste à qualifier. |
| 3.2 | K-13 | Préparation et confirmations séparées. Intention durable avant commit, push, création et administration de PR. Un push incertain impose de relire la référence. Une destination ambiguë demande une vérification manuelle. |
| 3.2 | K-14, K-15 | Dans le bureau des PR, les votes sont distincts du verdict technique. Azure relie itération, politiques et builds au candidat de fusion. GitHub confronte protections, règles, producteur et candidat, avec double lecture de l’entrée de file si nécessaire. Droits insuffisants et pages incomplètes peuvent laisser le verdict inconnu. |
| 3.2 | S-11 | Sur une PR liée, actualisation ponctuelle ou suivi d’une heure maximum, six abonnements au plus. Les délais augmentent sur erreur. Une CI en échec ou une demande de changement qualifiée peut produire un nouveau volet de correction. La PR et la copie sont relues avant création et départ. Les discussions libres et la publication d’une réponse restent manuelles. |
| 3.2 | K-16 | Le composant hôte sépare qualification du fournisseur et autorisation d’un effet précis. **Aucun fournisseur activé**. Les confirmations natives restent en place. L’essai réel sur un dépôt pilote Azure Repos, puis l’essai séparé GitHub, conditionnent l’activation. Aucune fusion, approbation au nom de l’utilisateur ou mise en production déléguée. |

Références des collecteurs de lecture — [évaluations Azure Repos](https://learn.microsoft.com/en-us/rest/api/azure/devops/policy/evaluations/list?view=azure-devops-rest-7.1), [PR GitHub](https://docs.github.com/en/rest/pulls/pulls), [règles de branche](https://docs.github.com/en/rest/repos/rules) et [entrée de file GitHub](https://docs.github.com/en/graphql/reference/pulls#mergequeueentry).

## Reprise et preuves

Le journal local `missions-v1.json` est écrit par l’hôte sous le verrou du cockpit. Les sessions conservent leur identifiant de création et leur liaison de mission. Après interruption, les départs restent gelés. Vérifier la copie et le reçu, lever le gel, puis donner un nouvel accord. Une session ambiguë ne doit pas être dupliquée. Un journal inconnu reste intact en lecture seule. La révocation conserve le travail et son historique. Les preuves sont stockées dans `mission-proofs` sous le stockage du projet, en dehors de la copie Git.

Pour les essais de livraison, choisir une branche jetable et des comptes dédiés. Vérifier le refus après révocation entre commit et push, le déplacement de cible entre aperçu et envoi, la perte de réponse suivie d’une relecture et la présence d’un seul effet distant. Conserver les références observées pour chaque fournisseur. Les tests locaux sur doubles ne constituent pas une qualification.

## Contrôles reproductibles

```sh
npm run typecheck
npm run format:check
npm test
npm run build:desktop
node scripts/verify-desktop.mjs
npm run test:desktop
npm run test:supervision
KERAI_BENCHMARK_MISSIONS=1 node scripts/benchmark-stabilisation.mjs
KERAI_BENCHMARK_MISSIONS=1 node scripts/benchmark-stabilisation.mjs --template
```

Sous PowerShell, définir `$env:KERAI_BENCHMARK_MISSIONS='1'` avant le banc de comparaison. Pour enregistrer une session humaine, compléter le modèle et passer `--record chemin.json`. Les rapports locaux sous `artifacts/stabilisation` distinguent mesures techniques, temps actif et interventions humaines. Les durées de tests ne mesurent pas le temps gagné.
