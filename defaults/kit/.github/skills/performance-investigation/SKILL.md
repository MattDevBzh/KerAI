---
name: "performance-investigation"
description: "Départager une régression de latence, de débit ou de rendu et le bruit de mesure. À déclencher sur un symptôme mesurable ou une comparaison demandée."
---

# Mesurer le problème qui compte

Définis le symptôme utilisateur et la mesure qui le représente : interaction, latence, mémoire, taille transférée ou durée d’une opération. Fixe données, version, matériel, concurrence, cache froid/chaud et budget d’expérience.

Établis une référence avec les outils déjà disponibles et autorisés. Profile le chemin critique : requêtes en cascade, attente de connexion, travail du thread principal, rendu, sérialisation, collecte mémoire ou I/O. Inspecte ensuite la zone mesurée. Une intuition dans le code ne démontre pas un goulot.

Teste une hypothèse à la fois et garde les garanties fonctionnelles. Justifie cache et invalidation, parallélisme et dépendances, pagination et ordre stable. En React, mesure avant de multiplier memo et useMemo ; une règle Next.js ne s’applique pas automatiquement à une webview Electron.

Reprends la même commande et les mêmes conditions après modification. Compare plusieurs observations et leur dispersion ; un petit écart dans le bruit reste non concluant. Sépare mesure de laboratoire et données d’usage réel. Consigne aussi les essais sans gain pour éviter de les répéter.

Rends protocole, référence, résultat, incertitude, coût de maintenance et décision proposée. N’annonce aucun pourcentage d’amélioration non mesuré. Une expérimentation sans bénéfice peut être retirée si elle t’appartient ; ne rétablis pas d’autres changements de l’utilisateur.

Pour une attente après clic, distingue le délai avant départ de la requête, la réponse puis la première image utile. Si la réponse arrive tôt et que l’écran reste figé, mesure le travail côté client avant de proposer un cache serveur. Ne mélange pas ouverture à froid, navigations suivantes et données de terrain dans une moyenne.
