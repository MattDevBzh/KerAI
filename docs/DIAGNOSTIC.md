# Diagnostic des logs

Le groupe **Diagnostic** réunit **Explorer les logs**, **Sources de logs**, **Incidents** et **Analyses**. Il fonctionne dans KerAI Desktop et l’extension VS Code, avec le même menu réglable et les douze thèmes du cockpit. Le thème Azure clair lui donne une couleur rouge franche, sur des surfaces neutres.

## Importer plusieurs journées et serveurs

1. Clique sur **Ajouter des logs**. Donne un nom à l’ensemble, par exemple « Production · API et workers · 3–9 décembre ».
2. Sélectionne plusieurs fichiers en une fois, plusieurs dossiers, ou saisis leurs chemins absolus. Coche **Inclure les sous-dossiers** pour parcourir les dossiers de chaque machine ou journée.
3. Le serveur est lu dans les événements. Si un fichier ne le précise pas, renseigne **Serveur** à côté de son chemin. Cette valeur remplace le serveur détecté pour tous les fichiers de ce chemin : utilise un chemin distinct par serveur si nécessaire.
4. Choisis **Importer** pour garder une lecture figée, ou **Lier un chemin** pour retrouver les fichiers et actualiser l’index à la demande depuis **Sources**.
5. Si nécessaire, ouvre **Reconnaissance des champs et fuseau horaire**. Tu peux indiquer les propriétés du format utilisé : `Properties.MachineName`, `timestamp`, `log.level`, etc. Les dates avec fuseau explicite sont prioritaires. Le décalage UTC choisi s’applique seulement aux dates sans fuseau ; c’est un décalage fixe. Pour une période traversant un changement d’heure, utilise des dates avec fuseau ou des sources distinctes.

Une source peut donc regrouper sept jours pour plusieurs machines. Tu peux aussi garder une source par environnement ou serveur et les interroger ensemble. La sélection des sources est indépendante de la sélection des serveurs. Aucun nom de machine n’est deviné à partir d’un nom de dossier : renseigne-le si les logs ne le contiennent pas.

L’import conserve les événements dans un index local, indépendant du fichier initial. Retirer un index efface ses événements et favoris de Diagnostic ; les fichiers d’origine restent intacts. Un chemin lié se rafraîchit **manuellement**, sans suivi continu. En cas d’échec ou d’annulation d’une actualisation, la lecture précédente reste disponible. Les favoris des événements inchangés sont conservés.

## Chercher et filtrer

- La recherche textuelle et l’exclusion portent sur **tout l’index sélectionné**, y compris les résultats des pages suivantes. La saisie est une expression littérale, sans langage KQL ni expression régulière. La casse est facultative.
- Combine sources, période, niveaux, serveurs, favoris et conditions sur les champs. Les conditions s’additionnent avec **ET** ; plusieurs niveaux ou serveurs sont des alternatives. Clique sur **Rechercher** pour appliquer une saisie ou les filtres précis. Les boutons de niveaux, favoris et chronologie s’appliquent directement.
- Les dates affichées et les champs **Du / Au** utilisent le fuseau de l’ordinateur. Les événements sans date reconnue sont comptés et signalés ; ils sont exclus lorsqu’une période est choisie.
- Les champs structurés acceptent égalité, différence, inclusion, exclusion, présence et comparaisons numériques. `true` et `false` se cherchent comme affichés. Les comparaisons numériques portent sur les valeurs JSON numériques, pas sur du texte qui ressemble à un nombre.
- La chronologie conserve les périodes sans événement. Clique sur une barre pour choisir son intervalle. Les compteurs et les groupes d’incidents portent sur tous les résultats filtrés ; la table affiche 100 événements par page.
- Enregistre une recherche pour retrouver sa sélection et ses filtres. Ajuste les colonnes pour voir les serveurs, applications, catégories, corrélations ou positions utiles.

La liste des serveurs propose les 100 plus présents, et la liste des champs les 100 premiers noms détectés. Un filtre précis sur le champ **Serveur** permet aussi de rechercher une machine absente de cette liste.

## Comprendre un événement

Clique sur son message pour ouvrir le détail : contenu brut, champs reconnus, date d’origine, date UTC, fichier et position. Le contexte montre jusqu’à dix événements avant et après dans le même fichier, indépendamment des filtres. Pour un tableau JSON, la position désigne un numéro d’objet ; les objets sont conservés sous une forme JSON normalisée.

**Suivre la corrélation** retrouve le même identifiant entre serveurs dans les sources et la période choisies. Cette action enlève les autres restrictions pour retrouver toutes les étapes de cette corrélation. Les longs identifiants numériques JSON sont conservés exactement.

**Incidents** regroupe les erreurs et critiques par niveau, catégorie et message normalisé. Les nombres et identifiants variables sont neutralisés : ce regroupement indicatif peut rassembler plusieurs causes. Ouvre un groupe et vérifie les événements avant de conclure. Les 50 groupes les plus fréquents sont présentés.

## Exporter ou préparer une analyse

Avant l’export **CSV / JSONL**, vérifie le nombre de lignes et le périmètre choisi. Tu peux exporter la sélection ou tous les résultats du filtre. Par défaut, KerAI masque les secrets reconnus et omet les champs libres et les données brutes. L’aperçu montre le premier message de la page. Relis le fichier avant de le partager, le masquage peut laisser des données personnelles ou des secrets spécifiques au projet. La case **Exporter les originaux sans masquage** demande explicitement la version non expurgée. Le CSV protège les cellules susceptibles d’être interprétées comme des formules.

Sélectionne jusqu’à 20 événements, ou utilise **Préparer une analyse** dans le détail. KerAI prépare une demande qui conserve les références, distingue faits et hypothèses et masque les formes courantes de secrets. Relis et modifie les extraits : ce masquage n’est pas exhaustif. La demande contient au maximum 48 000 caractères d’extraits, avec 8 000 par événement.

**Créer la session d’analyse** prépare une session dans le projet destinataire affiché, sans lancer l’agent. Les permissions et validations habituelles s’appliquent ensuite. La lecture, les recherches et les exports restent locaux ; une transmission au fournisseur de modèle a lieu uniquement lors du lancement explicite de la session.

## Formats, stockage et limites

Texte UTF-8, JSON, JSONL/NDJSON, Serilog, logfmt et en-têtes .NET sont reconnus. Les lignes indentées d’une exception sont rattachées au précédent événement. Les niveaux numériques restent « Non reconnu », car les bibliothèques leur donnent des sens différents.

- Jusqu’à **100 sources**, chacune avec **100 chemins**, **1 000 fichiers**, **512 Mo décompressés** et **1 million d’événements**. Ces plafonds sont des protections, pas une garantie de temps de traitement. Répartis une période volumineuse entre plusieurs sources.
- Un événement est limité à 256 Ko. Les documents et tableaux JSON multilignes utilisent un fichier `.json` de 32 Mo maximum ; au-delà, convertis en NDJSON. Gzip prend en charge les flux texte/NDJSON.
- Les dossiers reconnaissent `.log`, `.log.1`, `.txt`, `.json`, `.jsonl`, `.ndjson` et leurs variantes `.gz`. Les fichiers cachés et liens symboliques rencontrés lors du parcours sont ignorés. Un fichier choisi explicitement peut porter une autre extension.
- Les champs structurés sont bornés aux 100 premiers, avec six niveaux de profondeur et 2 000 caractères par valeur texte. Les autres informations restent dans le log brut, recherchable comme texte. Les exports incluent ce brut.
- L’index, les favoris et les recherches sont stockés sous `diagnostic` dans les données locales de KerAI ou le stockage global de l’extension. Ils restent disponibles après fermeture de l’application et sont communs aux projets de ce profil. Les brouillons et colonnes suivent les préférences de la vue.
- Un fichier qui change pendant la lecture interrompt l’import sans remplacer l’ancien index. Pour les fichiers très actifs, travaille sur une copie stable.

Grafana, les connexions SSO distantes, le suivi continu et le moteur KQL ne font pas partie de cette version.
