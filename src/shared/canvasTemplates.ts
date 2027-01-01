import type { CanvasTemplate } from './canvas';

/** Work surfaces, not execution or approval records. */
export const bundledCanvasTemplates: CanvasTemplate[] = [
  {
    id: 'plan',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Plan de travail',
    description: 'Du résultat attendu aux tranches vérifiables, avec les décisions à valider.',
    kind: 'document',
    content:
      '# Le résultat à obtenir\n\nDécrire le changement visible pour l’utilisateur et son contexte.\n\n## Périmètre et décisions\n\n| Élément | Décision ou hypothèse | Source / responsable |\n| --- | --- | --- |\n| Inclus | À préciser | |\n| Hors périmètre | À préciser | |\n| Décision bloquante | Aucune identifiée à ce stade | |\n\n## Critères observables\n\n| Critère | Scénario | Résultat attendu | Preuve prévue |\n| --- | --- | --- | --- |\n| AC01 | À définir | À définir | À définir |\n\n## Test du besoin\n\nQuel résultat aurait l’air correct tout en laissant l’utilisateur bloqué ? Quel critère permet de le détecter ?\n\n## Tranches de réalisation\n\n- [ ] Première tranche utile — résultat, fichiers, dépendance et vérification.\n- [ ] Relecture du résultat et des preuves.\n\n## Accord et reprise\n\nAccord humain : non renseigné. Une case cochée indique l’avancement déclaré.\n\nDernière décision :\nProchaine action :\n',
    cards: [],
  },
  {
    id: 'decision',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Décision d’architecture',
    description:
      'Comparer des solutions concrètes et conserver le choix, ses raisons et ses conséquences.',
    kind: 'document',
    content:
      '# La décision à prendre\n\nQuel problème concret impose un choix maintenant ?\n\n## Ce que l’on sait\n\nFaits et sources :\nContraintes :\nInconnues qui changeraient la décision :\n\n## Options\n\n| Option | Résultat obtenu | Complexité / maintenance | Risques | Réversibilité |\n| --- | --- | --- | --- | --- |\n| Conserver l’existant | À examiner | | | |\n| Évolution ciblée | À examiner | | | |\n| Alternative justifiée | À examiner | | | |\n\n## Réversibilité\n\nQuelle observation ferait changer de choix ? Quel serait le coût de revenir à l’état initial ?\n\n## Recommandation\n\nChoix proposé et raisons :\nCe que cette option ne résout pas :\nPreuve ou expérience encore nécessaire :\n\n## Décision humaine\n\nStatut : proposition.\nDécision, date et auteur :\nConséquences et condition de réexamen :\n',
    cards: [],
  },
  {
    id: 'diagnostic',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Journal de diagnostic',
    description:
      'Suivre les hypothèses, les expériences et les preuves sans empiler les correctifs.',
    kind: 'document',
    content:
      '# Le défaut observé\n\nAttendu :\nObservé :\nEnvironnement / version :\nReproduction et fréquence :\n\n## Témoin sain\n\nDernier succès comparable, première divergence et variable à isoler.\n\n## Hypothèses réfutables\n\n| Hypothèse | Si elle est vraie | Ce qui la réfuterait | Expérience minimale | Résultat |\n| --- | --- | --- | --- | --- |\n| H01 — à formuler | | | | Non exécutée |\n\n## Journal des essais\n\n| Essai | Conditions / commande | Observation et preuve | Conclusion limitée |\n| --- | --- | --- | --- |\n| Aucun essai enregistré | | | |\n\n## Cause et correction\n\nCause : non établie.\nPreuves favorables et contraires :\nCorrection proposée :\nTest de régression :\nProchaine expérience :\n',
    cards: [],
  },
  {
    id: 'board',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Tableau de travail',
    description: 'Organiser des résultats attendus, leurs dépendances et leurs preuves.',
    kind: 'board',
    content: '',
    cards: [
      {
        id: 'resultat',
        title: 'Fixer le résultat et les critères',
        description: 'Décrire le comportement attendu et les décisions qui bloquent réellement.',
        status: 'todo',
      },
      {
        id: 'tranche',
        title: 'Réaliser une tranche utile',
        description:
          'Nommer le responsable, les entrées, les fichiers partagés et le résultat à intégrer.',
        status: 'todo',
      },
      {
        id: 'preuve',
        title: 'Recueillir les preuves',
        description: 'Relier critères et contrôles réellement observés sur la version concernée.',
        status: 'todo',
      },
      {
        id: 'regard',
        title: 'Obtenir un regard indépendant',
        description:
          'Conserver les constats et les limites, puis présenter la décision humaine attendue.',
        status: 'todo',
      },
    ],
  },
  {
    id: 'quality',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Matrice de recette',
    description: 'Relier chaque critère à un scénario, un résultat réel et une preuve actuelle.',
    kind: 'document',
    content:
      '# Ce que l’on vérifie\n\nCandidat / état de travail :\nEnvironnement et données :\nConditions de la campagne :\n\n| Critère | Préconditions et action | Attendu | Observé | Preuve / date | Statut |\n| --- | --- | --- | --- | --- | --- |\n| AC01 | À définir | À définir | Non observé | Aucune | Non exécuté |\n\n## Portée de la campagne\n\nRapport et tentative, version servie, cas réellement joués ou ignorés, modifications depuis le contrôle.\n\n## Cas à ne pas oublier\n\n- Limites ou entrées invalides pertinentes.\n- Erreur, interruption ou reprise.\n- Clavier, largeur étroite et états vides si interface.\n- Régression du comportement corrigé.\n\n## Conclusion\n\nRéussi sur ce périmètre :\nÉchecs :\nNon couvert :\nPreuves devenues obsolètes :\nAcceptation humaine : non renseignée.\n\nUn scénario écrit, un test vert, une capture et une acceptation sont des éléments distincts.\n',
    cards: [],
  },
  {
    id: 'audit',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Dossier d’audit',
    description:
      'Conserver le périmètre, la couverture réelle et les constats avant la restitution.',
    kind: 'document',
    content:
      '# Contrat d’audit\n\nObjectif et critères Cxx :\nProjet / révision / changements locaux :\nPérimètre inclus et exclusions justifiées :\nMéthode : lecture statique, sans exécution.\n\n## Couverture effective\n\n| Fichier | Révision | Critère | Portions lues | Reste | Statut |\n| --- | --- | --- | --- | --- | --- |\n| À inventorier | | | | | Non lu |\n\n## Contrôles contraires\n\nQuel appelant ou quelle garde pourrait réfuter le constat ? Indiquer les sources effectivement lues.\n\n## Constats étayés\n\n| ID | Critère et scénario | Source exacte | Impact | Priorité | Confiance | Correction proposée |\n| --- | --- | --- | --- | --- | --- | --- |\n| Aucun constat enregistré | | | | | | |\n\n## Hypothèses et reprise\n\nHypothèses non confirmées :\nAccès manquants :\nProchaine lecture :\n\nLa couverture déclarée ne vaut pas lecture indépendante. Aucun constat n’est pas une certification du logiciel.\n',
    cards: [],
  },
  {
    id: 'presentation',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Trame de présentation',
    description:
      'Relier le message, les sources et le temps de parole, avec deux publics distincts.',
    kind: 'document',
    content:
      '# L’effet attendu dans la salle\n\nObjectif :\nAuditoire — connaissances, attentes et décision :\nPrésentateur — notions maîtrisées et préparation nécessaire :\nDurée totale / questions :\nFormat et contraintes visuelles :\n\n## Sources et faits\n\n| Source Sxxx | Version / section lue | Fait Fxxx | Conditions / réserves |\n| --- | --- | --- | --- |\n| À renseigner | | | |\n\n## Trame\n\n| Diapositive | Message | Faits | Exemple / visuel disponible | Temps | Transition |\n| --- | --- | --- | --- | --- | --- |\n| D01 | À définir | | | | |\n\n## Répétition\n\nDurée cumulée, marge pour les questions, objection majeure et passage à raccourcir si nécessaire.\n\n## Deux livrables\n\n- [ ] Support projeté concis.\n- [ ] Guide personnel avec fond, formulation orale et questions probables.\n- [ ] Contrôle croisé des sources, chiffres et durées.\n- [ ] Inspection du rendu exporté — à effectuer.\n\nSomme des temps :\nQuestions réservées :\n',
    cards: [],
  },
  {
    id: 'delivery',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Dossier de livraison',
    description:
      'Séparer candidat, contrôles, paquet, publication et résultat réellement disponible.',
    kind: 'document',
    content:
      '# Le changement livré\n\nProblème et comportement obtenu :\nPérimètre autorisé :\nCandidat — branche / SHA / modifications locales :\n\n## Preuves par état\n\n| État | Référence exacte | Résultat observé | Date / source | Limites |\n| --- | --- | --- | --- | --- |\n| Contrôles locaux | | Non exécutés | | |\n| CI du candidat | | Non consultée | | |\n| Paquet construit | | Non produit | | |\n| Empreinte du fichier | | Non calculée | | |\n| Publication | | Non réalisée | | |\n| Fichier téléchargé | | Non vérifié | | |\n| Version réellement servie | | Non vérifiée | | |\n| Acceptation métier | | Non renseignée | | |\n\n## Publication et reprise\n\nActions autorisées :\nDécision encore nécessaire :\nRetour arrière applicable :\nRisques et opérations restantes :\n\nRemplir ce dossier ne déclenche aucune action.\n',
    cards: [],
  },
  {
    id: 'retrospective',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Rétrospective de session',
    description: 'Améliorer la méthode à partir d’événements et de coûts réellement observés.',
    kind: 'document',
    content:
      '# La session observée\n\nObjectif et résultat :\nPérimètre des traces disponibles :\n\n## Ce que les faits montrent\n\n| Observation | Source / phase | Effet concret | Amélioration proposée |\n| --- | --- | --- | --- |\n| À examiner | | | |\n\n## Passages de relais et contexte\n\nDécisions redemandées :\nLectures ou contrôles répétés sur le même état :\nCompétences disponibles / chargées / réellement invoquées :\nAttentes humaines et blocages techniques :\n\n## Premier écart\n\nQuelle donnée s’est perdue, à quel passage de relais et avec quelle conséquence vérifiable ?\n\n## Trois essais pour la prochaine session\n\n1. Changement de méthode et résultat à observer.\n2. Changement de contexte et résultat à observer.\n3. Changement de parcours et résultat à observer.\n\nUne session ne suffit pas à classer les modèles ou à chiffrer des économies futures.\n',
    cards: [],
  },
  {
    id: 'preview',
    revision: 3,
    updatedAt: '2027-01-01',
    bundled: true,
    title: 'Prototype interactif',
    description:
      'Explorer une interface et ses états dans une maquette autonome, sans enregistrer les interactions.',
    kind: 'html',
    content:
      '<!doctype html>\n<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prototype d’interface</title>\n<style>\n:root{color-scheme:light;--ink:#17243c;--paper:#f3f6fb;--accent:#2655b8;--line:#cbd5e6}\n*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 system-ui,sans-serif}\nmain{max-width:980px;margin:auto;padding:clamp(20px,5vw,64px)}header{display:grid;grid-template-columns:1.6fr 1fr;gap:32px;align-items:end;border-bottom:1px solid var(--line);padding-bottom:32px}\nh1{font-size:clamp(30px,5vw,52px);line-height:1.12;letter-spacing:-.04em;margin:0 0 18px}h2{font-size:21px;margin:0 0 12px}p{margin:0 0 16px;max-width:65ch}\n.note{font-size:14px;color:#42526d}.controls{margin:28px 0;display:flex;gap:12px;flex-wrap:wrap;align-items:center}\nselect,input,button{font:inherit;border:1px solid #8092b0;border-radius:8px;padding:10px 14px;max-width:100%}button{background:var(--accent);color:white;border-color:var(--accent);cursor:pointer}button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #b76712;outline-offset:3px}\n.workspace{padding:clamp(20px,4vw,36px);background:white;border:1px solid var(--line);border-radius:16px;min-height:230px}\nlabel{font-weight:600}.form{display:flex;align-items:end;gap:14px;flex-wrap:wrap}.form label{display:grid;gap:6px;flex:1;min-width:0}input{min-width:0}li{overflow-wrap:anywhere}\n#feedback{margin-top:20px;font-weight:600}ul{padding-left:22px}footer{margin-top:28px;font-size:14px;color:#42526d}\n[hidden]{display:none!important}@media(max-width:600px){header{grid-template-columns:1fr;gap:12px}.form button{width:100%}}\n@media print{.controls,button{display:none}main{padding:10px}.workspace{border-color:#777}}\n</style></head><body><main>\n<header><div><h1>Une idée, mise à l’épreuve.</h1><p>Ce prototype sert à discuter du parcours, des libellés et des états avant de réaliser l’interface.</p></div><p class="note">Exemple fictif. Les interactions restent dans cet aperçu et ne sont pas enregistrées.</p></header>\n<div class="controls"><label for="state">État à explorer</label><select id="state"><option value="ready">Prêt à utiliser</option><option value="empty">Liste vide</option><option value="loading">Chargement</option><option value="error">Erreur récupérable</option></select></div>\n<section class="workspace" aria-labelledby="title"><h2 id="title">Préparer une tâche</h2>\n<div id="ready"><p>Essayez un libellé et observez le retour après l’action.</p><div class="form" role="group" aria-label="Ajouter une tâche fictive"><label for="task">Nom de la tâche<input id="task" aria-describedby="feedback" required maxlength="80" placeholder="Par exemple : relire le parcours"></label><button type="button" id="add">Ajouter à l’aperçu</button></div><ul id="tasks"></ul></div>\n<div id="empty" hidden><p>Votre liste est vide. Commencez par une tâche utile au résultat attendu.</p><button id="begin">Préparer une tâche</button></div>\n<div id="loading" hidden><p role="status">Exemple d’état de chargement. Aucune requête n’est envoyée.</p></div>\n<div id="error" hidden><p>Exemple d’erreur : le service ne répond pas. La saisie reste conservée.</p><button id="retry">Réessayer dans l’aperçu</button></div>\n<p id="feedback" aria-live="polite"></p></section>\n<footer>À remplacer avec le contenu du projet : décision attendue, données, contraintes et références. Un prototype ne prouve pas le fonctionnement de l’application.</footer>\n</main><script>\nconst select=document.getElementById(\'state\'), feedback=document.getElementById(\'feedback\');\nfunction show(value){select.value=value;for(const id of [\'ready\',\'empty\',\'loading\',\'error\'])document.getElementById(id).hidden=id!==value;feedback.textContent=\'\';}\nselect.addEventListener(\'change\',()=>show(select.value));\nfor(const id of [\'begin\',\'retry\'])document.getElementById(id).addEventListener(\'click\',()=>{show(\'ready\');document.getElementById(\'task\').focus();});\nfunction addTask(){const input=document.getElementById(\'task\'),value=input.value.trim();input.setAttribute(\'aria-invalid\',String(!value));if(!value){feedback.textContent=\'Saisissez un nom de tâche.\';input.focus();return;}const item=document.createElement(\'li\');item.textContent=value;document.getElementById(\'tasks\').appendChild(item);feedback.textContent=\'Tâche ajoutée dans cet aperçu uniquement.\';input.value=\'\';input.focus();}\ndocument.getElementById(\'add\').addEventListener(\'click\',addTask);\ndocument.getElementById(\'task\').addEventListener(\'keydown\',event=>{if(event.key===\'Enter\'){event.preventDefault();addTask();}});\n</script></body></html>\n',
    cards: [],
  },
];
