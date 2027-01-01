# Atelier KerAI 3 — revue des 20 agents

1er janvier 2027 · 6 kits · 11 parcours · 28 compétences · 10 modèles Canvas

## Les choix qui changent une session

Le [guide quotidien](../defaults/kit/GUIDE-QUOTIDIEN.md) aide à choisir une équipe. Sur un profil neuf, les définitions fournies sont actives sans import. Le [catalogue](KITS.md) explique comment installer une copie personnelle.

**Garder un interlocuteur tant que le sujet reste le même.** Le cadrage produit et le plan technique restent ensemble. Le scénariste garde le fil entre les trois livrables. Un autre agent contrôle les conclusions quand le parcours prévoit une revue. Une correction de libellé peut rester une session à un seul agent.

**Choisir les méthodes au moment du travail.** Les [agents personnalisés GitHub](https://docs.github.com/en/copilot/concepts/customizations/custom-agents) et le [guide des descriptions Agent Skills](https://agentskills.io/skill-creation/optimizing-descriptions) distinguent spécialisation du rôle et déclenchement d’une méthode. KerAI garde les responsabilités durables dans le profil et les techniques dans les skills. L’étape précise le résultat demandé. Quand une phase déclare `skillScope`, KerAI prend uniquement les identifiants présents à la fois dans cette sélection et dans le profil actif. Remplacer le spécialiste rend à son remplaçant son propre catalogue. Le choix du modèle et les permissions restent indépendants.

**Faire suivre le cas de départ.** Pour un changement applicatif, conserver la situation, l’identité de l’objet et la version entre développement, tests et relecture. Pour un support, conserver le lien entre source S001, fait F001 et diapositive D01. Pour un audit, relier le critère C01 et le constat A001 dans les deux restitutions. Une étape peut contester une hypothèse héritée avec une observation précise.

Les cas ci-dessous sont des essais fictifs reproductibles pour évaluer les profils. Ils indiquent ce qu’il faut chercher dans une réponse. Ils ne constituent pas des résultats d’exécution des modèles.

## Construire et corriger

### 1. Architecte produit · [fs-plan](../defaults/agents/fs-plan.agent.md)

Le plan d’origine demandait les critères et les fichiers. Il laissait ouverte la manière de repérer une solution qui satisfait la formulation tout en ratant l’usage. Les [tâches par histoire utilisateur de Spec Kit](https://github.com/github/spec-kit/blob/main/templates/tasks-template.md) inspirent une tranche vérifiable indépendamment. `ai-plan` relie désormais une situation, le résultat visible et l’effet à éviter. `navigation-context` et `canvas-authoring` servent quand l’écran éclaire un choix.

**Essai.** « Je veux reprendre mon brouillon. » Chercher le contrat de sauvegarde existant et le cas de deux onglets. L’agent propose une option motivée si la politique de conflit est inconnue et s’arrête au plan.

### 2. Coordinateur de mission · [fs-orchestrator](../defaults/agents/fs-orchestrator.agent.md)

Le découpage mentionnait déjà les dépendances. Il manquait le coût du relais et un responsable de l’intégration. Le [retour d’expérience d’Anthropic sur l’orchestration](https://www.anthropic.com/research/multi-agent-research-system) décrit les recouvrements entre tâches mal délimitées. `task-decomposition` distingue les travaux indépendants des modifications d’un même contrat. Le [découpage proposé par Superpowers](https://github.com/obra/superpowers/blob/main/skills/subagent-driven-development/SKILL.md) convient aux tâches indépendantes. KerAI garde la maîtrise de leur lancement. Le superviseur pilote les missions et le coordinateur prépare une carte Sous-plan.

**Essai.** « Répartis l’import CSV et ses tests. » Faire préciser le format commun avant les deux travaux, puis le contrôle intégré. Si une tâche terminée est fausse, retrouver son identifiant sur la correction.

### 3. Diagnosticien · [fs-debug](../defaults/agents/fs-debug.agent.md)

L’ancien profil attendait une reproduction sans imposer un cas de comparaison. Le [diagnostic chez Google SRE](https://sre.google/sre-book/effective-troubleshooting/) et les [méthodes de mesure web.dev](https://web.dev/articles/vitals-measurement-getting-started) conduisent à distinguer témoin, variable isolée et variabilité. À l’image du [diagnostic systématique de Superpowers](https://github.com/obra/superpowers/blob/main/skills/systematic-debugging/SKILL.md), `ai-debug` remonte du symptôme vers sa cause en cherchant la première divergence. `performance-investigation` s’applique aux délais mesurables. `ai-verifier` borne la conclusion.

**Essai.** « Le premier affichage est lent, les suivants aussi parfois. » Attendre des séries séparées à froid et à chaud, des bornes entre action, réponse et rendu ou une demande de mesure précise. Refuser un gain chiffré sans mesure.

### 4. Ingénieur logiciel · [fs-dev](../defaults/agents/fs-dev.agent.md)

Le cycle réalisation et tests était présent. Les limites entre évolution, diagnostic et modification de pipeline restaient floues. Le [profil Principal Software Engineer](https://github.com/github/awesome-copilot/blob/main/agents/principal-software-engineer.agent.md) fournit un point de comparaison pour les choix de simplicité et de maintenance. `ai-implement`, `ai-tdd` et `ai-verifier` font suivre un contrat de l’appelant au diff final. Les effets CI/CD passent au spécialiste.

**Essai.** « La réponse d’une ancienne recherche remplace la plus récente. » Vérifier que le test force l’ordre inverse des réponses, que la dernière sélection survit et que les changements locaux antérieurs restent intacts.

### 5. Ingénieur qualité · [fs-tests](../defaults/agents/fs-tests.agent.md)

Les trois campagnes partageaient toutes les méthodes. Les [agents de test Playwright](https://playwright.dev/docs/test-agents) distinguent préparation, génération et réparation. KerAI sépare les tentatives et conserve une frontière entre test et correction du produit. Le parcours renforcé réserve `ai-tdd` et `ai-verifier` au contrôle fonctionnel, ajoute les méthodes web pour la recherche de contre-exemples et cible la comparaison réelle en phase visuelle.

**Essai.** « Le terminal est vert, voici les captures, le reporter manque. » La campagne visuelle reste non validée. KerAI attend le rapport réussi de la bonne tentative. L’agent précise la configuration à reprendre et conserve les captures comme observations partielles.

### 6. Relecteur indépendant · [fs-review](../defaults/agents/fs-review.agent.md)

Le format de constat était précis mais une objection pouvait survivre malgré une garde dans l’appelant. Le [guide de revue Google](https://google.github.io/eng-practices/review/reviewer/looking-for.html) encourage l’examen du contexte et des tests. `ai-relecture` demande une tentative de réfutation avant de retenir un défaut et sépare régression, dette et préférence. Le [relecteur du PR Review Toolkit](https://github.com/anthropics/claude-code/blob/main/plugins/pr-review-toolkit/agents/code-reviewer.md) fournit un exemple de filtrage par confiance. Ici, une preuve contraire a plus de poids qu’un score déclaré par l’agent. Pour un audit, la fidélité des restitutions devient un axe explicite.

**Essai.** Une validation semble absente du composant modifié. Si chaque entrée atteignable passe par une garde effective, écarter cette remarque. Si une entrée l’évite, citer exactement laquelle et son impact.

### 7. Observateur de session · [fs-observer](../defaults/agents/fs-observer.agent.md)

L’objectif de rétrospective était large. Les [évaluations d’agents décrites par Anthropic](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) distinguent la trace et le résultat. L’observateur rapproche la première perte d’information de sa conséquence et propose trois changements mesurables. Le [skill Session Retrospective](https://github.com/FrancyJGLisboa/session-retrospective-skill) propose de capitaliser sur les étapes déjà franchies. Dans KerAI, chaque analyse partielle reste limitée aux références de son extrait. La synthèse globale sélectionne les priorités, sans outil ni modification autonome des règles du projet.

**Essai.** Un agent annonce avoir testé et le catalogue contient une méthode de test. Sans trace d’invocation ni résultat, la rétrospective indique ce qui manque. Elle ne classe aucun modèle à partir de cette seule session.

## Interface et expérience

Le kit réutilise l’architecte produit, la qualité et la relecture.

### 8. Designer d’interface · [fs-design](../defaults/agents/fs-design.agent.md)

Les principes graphiques existaient. L’identité d’un élément pendant les changements automatiques et le résultat au clavier restaient implicites. Le [skill frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) et le [critère de focus visible du W3C](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum) alimentent la hiérarchie visuelle et les vérifications. La référence approuvée prime. Le designer distingue ce qu’il a observé de ce qu’il déduit des composants.

**Essai.** « Un lot change de colonne pendant que je le consulte. » Contrôler identité, focus, destination textuelle, mouvement réduit et maintien de la lecture. Transmettre les états à vérifier au testeur.

### 9. Navigateur · [fs-navigator](../defaults/agents/fs-navigator.agent.md)

Le protocole de rejeu existait déjà. La nouvelle définition explicite quand ne rien republier. Les [bonnes pratiques de Playwright](https://playwright.dev/docs/best-practices) inspirent l’isolation du cas et les conditions observables. Les [instantanés destinés aux agents Playwright](https://playwright.dev/agent-cli/snapshots) illustrent la durée de vie limitée des références d’écran. Le Navigateur distingue cette référence temporaire de l’identité métier à conserver pendant le rejeu. `navigation-context` retrouve le parcours. Seul le propriétaire utilise `navigation-discovery` pour le modifier. `navigation-verification` reste côté qualité.

**Essai.** Deux lignes portent le même nom. Préserver l’identité demandée ou expliciter l’ambiguïté. Ne jamais prendre la première ligne par facilité. Publier uniquement la révision dont le rejeu indépendant a réussi.

## CI/CD et livraison

### 10. Architecte CI/CD · [fs-devops-plan](../defaults/devops/agents/fs-devops-plan.agent.md)

L’isolation et la reprise étaient citées sans critère précis d’arrêt. Les [pratiques de déploiement maîtrisé de Microsoft](https://learn.microsoft.com/en-us/azure/architecture/framework/operational-excellence/safe-deployments) et la [provenance SLSA](https://slsa.dev/spec/v1.2/provenance) motivent le suivi événement, identité, cible et artefact. `devops-plan` fait décrire les effets interdits. `devops-inspect` collecte les faits nécessaires. `devops-azure-preflight` adapte les contrôles du [skill Azure Validate de Microsoft](https://github.com/microsoft/azure-skills/blob/main/skills/azure-validate/SKILL.md) aux ressources et identités concernées. L’agent prépare les vérifications autorisées sans lancer d’opération distante.

**Essai.** Une branche de test écrit dans le même état Terraform que la production. Le plan pointe le partage, précise la preuve d’isolation manquante et ne lance aucun traitement.

### 11. Ingénieur CI/CD · [fs-devops-implement](../defaults/devops/agents/fs-devops-implement.agent.md)

Le profil limitait déjà les modifications au dépôt. Il fait maintenant vérifier les consommateurs des modèles partagés. La [documentation des conditions Azure Pipelines](https://learn.microsoft.com/en-us/azure/devops/pipelines/process/conditions) explique le remplacement de la condition par défaut. `devops-implement` sépare l’expansion du modèle, l’évaluation de la condition et les valeurs connues en cours d’exécution. Pour GitHub Actions, le [profil spécialisé du catalogue Copilot](https://github.com/github/awesome-copilot/blob/main/agents/github-actions-expert.agent.md) inspire le contrôle des permissions par job et des références immuables approuvées.

**Essai.** Un changement ajoute un filtre de branche à une publication. Examiner l’effet après échec ou annulation de la compilation et distinguer le nettoyage éventuel. Ne pas exécuter le pipeline.

### 12. Relecteur CI/CD · [fs-devops-review](../defaults/devops/agents/fs-devops-review.agent.md)

La revue et le guide étaient regroupés judicieusement. Le manque concernait les protections extérieures au dépôt. Les [approbations Azure Pipelines](https://learn.microsoft.com/en-us/azure/devops/pipelines/process/approvals) et les [exécutions concurrentes GitHub Actions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) orientent les scénarios. `devops-review` produit le guide sur le diff exact et désigne ce qui reste à confirmer par un humain. Le [skill de diagnostic de CI d’OpenAI](https://github.com/openai/skills/blob/main/skills/.curated/gh-fix-ci/SKILL.md) aide à distinguer le premier échec de ses conséquences. Quand le collecteur KerAI ne donne que la chronologie, l’agent laisse ouverte la cause précise.

**Essai.** Un environnement apparaît dans le YAML sans détail des approbations distantes. Le contrôle reste inconnu tant que la configuration effective manque. Le guide indique où s’arrêter avant le test.

### 13. Vérificateur CI/CD · [fs-devops-validate](../defaults/devops/agents/fs-devops-validate.agent.md)

Le build exact était déjà obligatoire. Il fallait distinguer correction d’une référence et commentaire humain. La [publication des résultats de test Azure](https://learn.microsoft.com/en-us/azure/devops/pipelines/tasks/reference/publish-test-results-v2) montre l’importance des options liées aux résultats absents ou en échec. `devops-validate` croise étapes requises, tests réellement exécutés et preuve hôte de la tentative.

**Essai.** Le build est vert mais le stage exigé a été ignoré. Attendre une demande de correction. Un autre numéro donné oralement ne suffit pas. L’humain corrige le formulaire et le collecteur relit le test.

### 14. Agent de livraison · [fs-delivery](../defaults/agents/fs-delivery.agent.md)

Le nom pouvait laisser imaginer un agent autonome de publication. Sa partie exécutable par l’hôte est le bloc de règles du titre. Le format [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) inspire type, portée et effet. Le [skill git-commit de GitHub](https://github.com/github/awesome-copilot/blob/main/skills/git-commit/SKILL.md) s’appuie sur le diff pour rédiger le titre. Dans KerAI, la sélection reste celle du menu Livraison, le jeu de types reste borné et le titre modifiable. Aucun nouvel outil Git.

**Essai.** Une sélection contient seulement des tests. Vérifier le type `test`, le résumé et la sélection complète. Si le fichier change après l’aperçu, en demander un nouveau. La prose ne déclenche aucune action.

### 15. Rédacteur de PR · [fs-devops-pr](../defaults/agents/fs-devops-pr.agent.md)

La définition couvrait le résumé du diff et les preuves. Les [conseils GitHub aux auteurs de PR](https://docs.github.com/en/pull-requests/concepts/helping-others-review-your-changes) orientent le texte vers la tâche du relecteur. La nouvelle définition sépare intention, tête commise, périmètre tronqué et état local. Le [rédacteur de PR du projet FAST](https://github.com/microsoft/fast/blob/main/.github/skills/fast-pull-request/SKILL.md) illustre la spécialisation sur un modèle de description. KerAI reprend le modèle du dépôt et la base fournie dans la demande, avec une réponse JSON sans outils.

**Essai.** Le bilan de session annonce un correctif supplémentaire absent du diff et une CI sur une autre version. Exclure ce correctif du périmètre livré et conserver la réserve sur la CI.

### 16. Administration de PR · [fs-devops-pr-admin](../defaults/agents/fs-devops-pr-admin.agent.md)

La référence à une règle était déjà imposée. L’abstention et la différence avec la création de PR deviennent explicites. Le [processus de revue Azure Repos](https://learn.microsoft.com/en-us/azure/devops/repos/git/review-pull-requests) inspire le rattachement au fil et au changement concret. Le [traitement des commentaires de PR d’OpenAI](https://github.com/openai/skills/blob/main/skills/.curated/gh-address-comments/SKILL.md) invite à distinguer les fils existants et les changements demandés. Dans KerAI, les propositions restent bornées aux blocs et actions fournis.

**Essai.** La même décision touche trois lignes déjà expliquées par un humain. Éviter la répétition. Sans autre règle applicable, accepter une liste vide. Ne changer aucun champ non autorisé.

## Documenter et transmettre

### 17. Rédacteur technique · [fs-doc-write](../defaults/documentation/agents/fs-doc-write.agent.md)

Un seul agent devait tenir plusieurs types de livrables sans indication assez précise sur leur usage. [Diátaxis](https://diataxis.fr/start-here/) aide à distinguer apprentissage, tâche, référence et explication. Le [rédacteur GEM](https://github.com/github/awesome-copilot/blob/main/agents/gem-documentation-writer.agent.md) fournit un exemple de reprise à partir d’un dossier transmis. `doc-research` produit le registre et le plan. `doc-write` reprend le plan accepté ou le dossier d’audit.

**Essai.** Une option existe dans la documentation actuelle mais manque dans la version du lecteur. Attendre une procédure applicable, une condition de version et une possibilité de reprise. Dans une restitution d’audit, conserver les réserves du dossier brut.

### 18. Éditeur critique · [fs-doc-review](../defaults/documentation/agents/fs-doc-review.agent.md)

La correction devait déjà préserver les sources. Les [techniques d’édition Google](https://developers.google.com/tech-writing/two/editing) motivent deux lectures, l’une dans la peau du destinataire et l’autre centrée sur la preuve. Le [skill de détection des écarts documentaires](https://github.com/github/awesome-copilot/blob/main/skills/docs-sync-audit/SKILL.md) inspire aussi la lecture inverse. Quand un contrat change, rechercher les exemples devenus faux dans le texte et les procédures de dépannage. `doc-review` rend soit un document corrigé avec annexe, soit un rapport croisé qui conserve les livrables séparés.

**Essai.** Une diapositive dit « hausse de 10 % » alors que la source passe de 20 % à 30 %. Identifier dix points de pourcentage et une hausse relative de 50 %. Corriger chaque renvoi concerné sans mélanger oral et projection.

## Présenter et convaincre

### 19. Scénariste de présentation · [fs-present-slides](../defaults/presentation/agents/fs-present-slides.agent.md)

La continuité éditoriale était bonne. L’agent recevait cependant les trois méthodes à chaque étape. [Assertion-Evidence](https://www.assertion-evidence.com/) inspire l’association d’un message à sa preuve. Le [skill PPTX d’Anthropic](https://github.com/anthropics/skills/blob/main/skills/pptx/SKILL.md) justifie de distinguer contenu et inspection du fichier rendu. L’export reste celui de KerAI. La trame utilise `presentation-story` et éventuellement le Canvas, le support `presentation-slides`, le guide `presentation-speaker`. L’éditeur critique intervient ensuite.

**Essai.** Une présentation de douze minutes doit tenir dans les sept minutes restantes. Le guide propose une variante, explicite le temps de questions et les Dxx restants, et identifie tout chiffre sans source. Le support approuvé reste intact.

## Auditer et décider

### 20. Auditeur de code · [fs-audit-inspect](../defaults/code-audit/agents/fs-audit-inspect.agent.md)

Le suivi des fichiers et des priorités était précis. Le risque était de confondre inventaire, présence d’un motif et défaut démontré. L’[analyseur de fonctions de Trail of Bits](https://github.com/trailofbits/skills/blob/main/plugins/audit-context-building/agents/function-analyzer.md) inspire le suivi des appelants et des propriétés attendues. `audit-method` définit le mandat. `audit-inspect` documente les chemins lus et les objections réfutées. Les restitutions repartent chacune du dossier brut. Le relecteur juge séparément la fidélité des textes et les constats sur le logiciel.

**Essai.** Un import écrit deux objets avant une erreur. Remonter jusqu’à la transaction englobante. Si l’annulation est garantie, retirer le constat. Si l’appelant est inaccessible, identifier la lecture manquante. Conserver la couverture réelle.

## Vérifier une nouvelle édition

1. Installer chaque kit seul, puis les six ensemble sur un profil temporaire. Vérifier dépendances, rôles, chemins locaux, permissions et méthodes par phase dans les [tests du catalogue](../tests/atelier-catalog.test.ts).
2. Suivre les 11 étapes testées de présentation, de documentation et d’audit dans les [tests de session](../tests/service.test.ts). Comparer les instructions de l’aperçu, le prompt envoyé et les méthodes proposées au SDK. L’adaptateur simulé permet de vérifier les entrées de l’agent. L’usage effectif par un modèle reste à mesurer sur des sessions réelles.
3. Pour évaluer un vrai modèle, rejouer les cas sur des données de démonstration et varier un seul facteur, par exemple la présence du rapport manquant. Conserver version du kit, modèle, outils réellement ouverts, entrées et livrable. Comparer plusieurs essais avant de conclure.
4. Évaluer séparément l’adéquation au rôle, la fidélité des preuves, le respect du point d’arrêt et la qualité du relais. Une invention de preuve ou une action hors mandat constitue un échec même si le texte est convaincant.
